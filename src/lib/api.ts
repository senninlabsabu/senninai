/* ==========================================================
   Groq API との通信・添付ファイルの読み込み
   ========================================================== */
import type { Att, Msg } from "./store";

const BASE = "https://api.groq.com/openai/v1";

/*
 * 使うモデル。Groq のモデル一覧は変わることがあるので、
 * 2026年8月16日に llama-3.1-8b-instant / llama-3.3-70b-versatile は廃止された。
 * 「モデルが見つからない」と出たら https://console.groq.com/docs/models で
 * 現在使えるモデル名に書き換えてください。
 */
export const MODES = [
  { label: "ファスト", desc: "すばやく答えます", model: "openai/gpt-oss-20b", reasoning: false },
  { label: "思考", desc: "じっくり考えて答えます", model: "qwen/qwen3.6-27b", reasoning: true },
  { label: "Pro", desc: "高度な推論を行います", model: "openai/gpt-oss-120b", reasoning: false },
] as const;

/** 画像を含むときに使うモデル（画像を読めるモデル） */
export const VISION_MODEL = "meta-llama/llama-4-scout-17b-16e-instruct";

export const DEFAULT_SYSTEM =
  "あなたは親切なアシスタントです。日本語で、分かりやすく簡潔に答えてください。コードは Markdown のコードブロックで書いてください。";

export type ApiPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };
export type ApiMsg = { role: "system" | "user" | "assistant"; content: string | ApiPart[] };

async function errorOf(res: Response): Promise<string> {
  let msg = "";
  try {
    const j = await res.json();
    msg = j?.error?.message ?? "";
  } catch {
    /* 本文が読めないときは下で対応する */
  }
  if (res.status === 401) return "APIキーが正しくありません。設定から確認してください";
  if (res.status === 429) return "利用の上限に達しました。少し待ってから、もう一度お試しください";
  return `エラー（${res.status}）${msg ? `: ${msg}` : ""}`;
}

/** APIキーが使えるかを確かめる */
export async function checkKey(apiKey: string): Promise<true> {
  const res = await fetch(`${BASE}/models`, { headers: { Authorization: `Bearer ${apiKey}` } });
  if (!res.ok) throw new Error(await errorOf(res));
  return true;
}

/** 返答を少しずつ受け取る（ストリーミング） */
export async function streamChat(opts: {
  apiKey: string;
  model: string;
  messages: ApiMsg[];
  reasoning?: boolean;
  signal?: AbortSignal;
  onText: (t: string) => void;
  onReasoning: (t: string) => void;
}): Promise<void> {
  const body: Record<string, unknown> = { model: opts.model, messages: opts.messages, stream: true, temperature: 0.7 };
  if (opts.reasoning) body.reasoning_format = "parsed";

  const res = await fetch(`${BASE}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${opts.apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: opts.signal,
  });
  if (!res.ok) throw new Error(await errorOf(res));
  if (!res.body) throw new Error("返答を受け取れませんでした");

  const reader = res.body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let nl: number;
    while ((nl = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, nl).trim();
      buf = buf.slice(nl + 1);
      if (!line.startsWith("data:")) continue;
      const data = line.slice(5).trim();
      if (data === "[DONE]") return;
      try {
        const delta = JSON.parse(data).choices?.[0]?.delta ?? {};
        const r = delta.reasoning ?? delta.reasoning_content;
        if (r) opts.onReasoning(r);
        if (delta.content) opts.onText(delta.content);
      } catch {
        /* 途中の不完全な行は次の読み取りで補われる */
      }
    }
  }
}

/** 一度だけ、まとめて答えをもらう（タイトル作成など） */
export async function completeOnce(apiKey: string, model: string, messages: ApiMsg[], maxTokens = 60): Promise<string> {
  const res = await fetch(`${BASE}/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, messages, max_tokens: maxTokens, temperature: 0.3 }),
  });
  if (!res.ok) throw new Error(await errorOf(res));
  const j = await res.json();
  return (j.choices?.[0]?.message?.content ?? "").trim();
}

/** 会話の内容から、AI に短いタイトルを付けてもらう */
export async function makeTitle(apiKey: string, model: string, userText: string, replyText: string): Promise<string> {
  const prompt: ApiMsg[] = [
    {
      role: "system",
      content:
        "次の会話に、内容が分かる日本語の短いタイトルを付けてください。15文字以内で、タイトルの文字だけを出力してください。記号や引用符、句読点は使わないでください。",
    },
    {
      role: "user",
      content: `ユーザー: ${userText.slice(0, 300)}\nアシスタント: ${replyText.slice(0, 300)}`,
    },
  ];
  const raw = await completeOnce(apiKey, model, prompt, 40);
  const clean = raw
    .split("\n")[0]
    .replace(/^["'「『【]+|["'」』】]+$/g, "")
    .replace(/[。．.!！?？]+$/g, "")
    .trim()
    .slice(0, 20);
  return clean;
}

/* ---------- 添付ファイル ---------- */

const TEXT_FILE = /\.(txt|md|csv|tsv|json|js|jsx|ts|tsx|html|css|py|java|c|cpp|go|rs|xml|yml|yaml|log|sql|sh)$/i;
const MAX_TEXT = 60000;

function readImage(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  return new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      // 送信・保存を軽くするため、長い辺を1280pxまでに縮める
      const scale = Math.min(1, 1280 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("画像を読み込めませんでした"));
    };
    img.src = url;
  });
}

/** 選んだファイルを、送れる形（画像は縮小したデータ、テキストは中身）にする */
export async function readAttachment(file: File, id: number): Promise<Att> {
  if (file.type.startsWith("image/")) {
    return { id, name: file.name, kind: "image", url: await readImage(file) };
  }
  if (file.type.startsWith("text/") || TEXT_FILE.test(file.name)) {
    const text = (await file.text()).slice(0, MAX_TEXT);
    return { id, name: file.name, kind: "file", text };
  }
  // PDF などは中身を読めないので、ファイル名だけ伝える
  return { id, name: file.name, kind: "file" };
}

/* ---------- 会話をAPIの形に変換 ---------- */

function textOf(m: Msg): string {
  let t = m.text;
  if (m.reply) t = `（「${m.reply.text}」への返信）\n${t}`;
  (m.atts ?? []).forEach((a) => {
    if (a.kind === "file") {
      t += a.text ? `\n\n--- ${a.name} ---\n${a.text}` : `\n\n[添付ファイル: ${a.name}（中身は読み取れません）]`;
    }
  });
  return t;
}

/**
 * 会話履歴を API 用に変換する。
 * 画像は「最後のユーザー発言」だけ送る（古い画像を毎回送ると重くなるため）。
 */
export function toApiMessages(system: string, history: Msg[]): { messages: ApiMsg[]; hasImage: boolean } {
  const recent = history.filter((m) => !m.error && (m.text || (m.atts && m.atts.length)));
  let hasImage = false;
  const messages: ApiMsg[] = [{ role: "system", content: system }];
  recent.slice(-30).forEach((m, i, arr) => {
    const isLast = i === arr.length - 1;
    const images = m.role === "user" && isLast ? (m.atts ?? []).filter((a) => a.kind === "image" && a.url) : [];
    if (images.length > 0) {
      hasImage = true;
      messages.push({
        role: "user",
        content: [
          { type: "text", text: textOf(m) || "この画像について教えてください" },
          ...images.map((a) => ({ type: "image_url" as const, image_url: { url: a.url! } })),
        ],
      });
    } else {
      const extra = m.role === "user" ? (m.atts ?? []).filter((a) => a.kind === "image").map((a) => `[画像: ${a.name}]`).join("\n") : "";
      messages.push({ role: m.role, content: [textOf(m), extra].filter(Boolean).join("\n") });
    }
  });
  return { messages, hasImage };
}
