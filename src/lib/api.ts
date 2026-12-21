/* ==========================================================
   AI との通信・添付ファイルの読み込み
   利用先は2つ：
   - own：自分の Groq APIキー（端末に保存したキーで直接送る）
   - server：仙人アカウント経由（運営のキー・1日の無料回数）
   ========================================================== */
import type { Att, Msg } from "./store";

const GROQ_BASE = "https://api.groq.com/openai/v1";
const PROXY = "/api/chat";

/*
 * 使うモデル。Groq のモデルは廃止されることがあるので、
 * 「モデルが見つからない（404）」と出たら https://console.groq.com/docs/models で
 * 現在使えるモデル名に書き換えてください。
 */
export const MODES = [
  { label: "ファスト", desc: "すばやく答えます", model: "openai/gpt-oss-20b", reasoning: false },
  { label: "思考", desc: "じっくり考えて答えます", model: "openai/gpt-oss-120b", reasoning: true },
  { label: "Pro", desc: "高度な推論を行います", model: "openai/gpt-oss-120b", reasoning: false },
] as const;

/** 画像を読めるモデル（画像を添付したときだけ使う） */
export const VISION_MODEL = "qwen/qwen3.8-27b";
const MAX_IMAGES = 5;
/*
 * 1回の返答の上限（トークン）。Groq は「出力の上限（OTPM）」を超えると 400 で断るため、
 * 上限を指定せず既定値のまま送らないようにする。無料枠（1000 OTPM）に収まる値にしている。
 */
export const MAX_OUTPUT_TOKENS = 800;

export const DEFAULT_SYSTEM =
  "あなたは親切なアシスタントです。日本語で、分かりやすく簡潔に答えてください。コードは Markdown のコードブロックで書いてください。数式は LaTeX で書いてください（文中の式は $…$、独立した式は $$…$$）。";

type ImagePart = { type: "image_url"; image_url: { url: string } };
type TextPart = { type: "text"; text: string };
export type ApiMsg = { role: "system" | "user" | "assistant"; content: string | Array<TextPart | ImagePart> };

/** 送り先。apiKey があれば Groq へ直接、なければ仙人アカウント経由（source で運営キーか保存キーかを決める） */
export type Route = { apiKey: string; source: "own" | "server" };

export const routeOf = (s: { apiKey: string; source: "own" | "server" }): Route =>
  s.source === "own" && s.apiKey ? { apiKey: s.apiKey, source: "own" } : { apiKey: "", source: s.source };

const endpoint = (r: Route) => (r.apiKey ? `${GROQ_BASE}/chat/completions` : PROXY);
const headers = (r: Route): Record<string, string> =>
  r.apiKey ? { Authorization: `Bearer ${r.apiKey}`, "Content-Type": "application/json" } : { "Content-Type": "application/json" };

async function errorOf(res: Response): Promise<string> {
  let msg = "";
  try {
    const j = await res.json();
    msg = j?.error?.message ?? "";
  } catch {
    /* 本文が読めないときは下で対応する */
  }
  if (res.status === 401) return "APIキーが正しくありません。設定から確認してください";
  if (res.status === 429) return msg || "利用の上限に達しました。少し待ってから、もう一度お試しください";
  if (res.status === 404 && /model/i.test(msg)) return `モデルが見つかりません（${msg}）。モデル名を確認してください`;
  return `エラー（${res.status}）${msg ? `: ${msg}` : ""}`;
}

/** APIキーが使えるかを確かめる */
export async function checkKey(apiKey: string): Promise<true> {
  const res = await fetch(`${GROQ_BASE}/models`, { headers: { Authorization: `Bearer ${apiKey}` } });
  if (!res.ok) throw new Error(await errorOf(res));
  return true;
}

/** 返答を少しずつ受け取る（ストリーミング） */
export async function streamChat(opts: {
  route: Route;
  model: string;
  messages: ApiMsg[];
  reasoning?: boolean;
  /** 考える量（gpt-oss のみ）。省略時は既定 */
  reasoningEffort?: "low" | "medium" | "high";
  signal?: AbortSignal;
  onText: (t: string) => void;
  onReasoning: (t: string) => void;
}): Promise<void> {
  const body: Record<string, unknown> = {
    model: opts.model,
    messages: opts.messages,
    stream: true,
    temperature: 0.7,
    max_tokens: MAX_OUTPUT_TOKENS,
  };
  if (opts.reasoning) body.reasoning_format = "parsed";
  if (opts.reasoningEffort) body.reasoning_effort = opts.reasoningEffort;
  if (!opts.route.apiKey) body.source = opts.route.source;

  const res = await fetch(endpoint(opts.route), {
    method: "POST",
    headers: headers(opts.route),
    body: JSON.stringify(body),
    signal: opts.signal,
    credentials: "same-origin",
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

/** 一度だけ、まとめて答えをもらう（タイトル作成など。サーバーの回数には数えない） */
export async function completeOnce(route: Route, model: string, messages: ApiMsg[], maxTokens = 60): Promise<string> {
  const body: Record<string, unknown> = { model, messages, max_tokens: maxTokens, temperature: 0.3, stream: false };
  if (!route.apiKey) body.source = route.source;
  const res = await fetch(endpoint(route), {
    method: "POST",
    headers: headers(route),
    body: JSON.stringify(body),
    credentials: "same-origin",
  });
  if (!res.ok) throw new Error(await errorOf(res));
  const j = await res.json();
  return (j.choices?.[0]?.message?.content ?? "").trim();
}

/** 会話の内容から、AI に短いタイトルを付けてもらう */
export async function makeTitle(route: Route, model: string, userText: string, replyText: string): Promise<string> {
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
  const raw = await completeOnce(route, model, prompt, 40);
  return raw
    .split("\n")[0]
    .replace(/^["'「『【]+|["'」』】]+$/g, "")
    .replace(/[。．.!！?？]+$/g, "")
    .trim()
    .slice(0, 20);
}

/* ---------- 添付ファイル ---------- */

const TEXT_FILE = /\.(txt|md|csv|tsv|json|js|jsx|ts|tsx|html|css|py|java|c|cpp|go|rs|xml|yml|yaml|log|sql|sh)$/i;
const MAX_TEXT = 60000;

function readImage(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  return new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      // 画像の細部が読めるよう、長い辺は1536pxまで残す
      const scale = Math.min(1, 1536 / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * scale);
      c.height = Math.round(img.height * scale);
      c.getContext("2d")?.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL("image/jpeg", 0.9));
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("画像を読み込めませんでした"));
    };
    img.src = url;
  });
}

/** 選んだファイルを、送れる形（画像は縮小したデータ、テキストは中身）にする */
/* 画像は種類（MIME）が空のこともある（カメラで撮った写真など）ので、拡張子でも見る */
const IMAGE_FILE = /\.(jpe?g|png|gif|webp|heic|heif|bmp)$/i;

export async function readAttachment(file: File, id: number): Promise<Att> {
  if (file.type.startsWith("image/") || (!file.type && IMAGE_FILE.test(file.name))) {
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
 * 画像は「最後に画像を送った発言」の分だけを送る（最大5枚）。画像があれば hasImage を返す。
 */
export function toApiMessages(system: string, history: Msg[]): { messages: ApiMsg[]; hasImage: boolean } {
  const recent = history.filter((m) => !m.error && (m.text || (m.atts && m.atts.length))).slice(-30);
  const hasImgAtt = (m: Msg) => (m.atts ?? []).some((a) => a.kind === "image" && !!a.url);
  let lastImg = -1;
  for (let i = recent.length - 1; i >= 0; i--) {
    if (recent[i].role === "user" && hasImgAtt(recent[i])) {
      lastImg = i;
      break;
    }
  }
  let hasImage = false;
  const messages: ApiMsg[] = [{ role: "system", content: system }];
  recent.forEach((m, i) => {
    const text = textOf(m);
    if (i === lastImg) {
      const imgs = (m.atts ?? []).filter((a) => a.kind === "image" && a.url).slice(0, MAX_IMAGES);
      hasImage = true;
      messages.push({
        role: "user",
        content: [
          { type: "text", text: text || "この画像について教えてください" },
          ...imgs.map((a) => ({ type: "image_url" as const, image_url: { url: a.url! } })),
        ],
      });
      return;
    }
    const note = m.role === "user" && hasImgAtt(m) ? "\n[過去に添付した画像は省略されています]" : "";
    messages.push({ role: m.role, content: text + note });
  });
  return { messages, hasImage };
}
