import {
  createContext,
  Fragment,
  useContext,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type MouseEvent as RMouseEvent,
  type PointerEvent as RPointerEvent,
  type ReactNode,
  type TouchEvent,
  type WheelEvent as RWheelEvent,
} from "react";
import { createPortal } from "react-dom";
import { ThinkingOrb } from "thinking-orbs";
import { BorderBeam } from "border-beam";
import { VoiceBeam, useMicrophone } from "voice-glow";
import { VoiceRing, useMicrophone as useRingMic } from "voice-ring";
import * as I from "./icons";
import { Setup, Splash } from "./Setup";
import { startVoice, transcribe } from "./lib/voice";
import { applyEdits, buildContext, exportZip, loadZip, parseEdits, type Edit, type Files } from "./lib/codebase";
import {
  DEFAULT_SYSTEM,
  MODES,
  VISION_MODEL,
  checkKey,
  makeTitle,
  routeOf,
  type Route,
  readAttachment,
  streamChat,
  toApiMessages,
} from "./lib/api";
import {
  loadData,
  loadSettings,
  saveData,
  saveSettings,
  type Att,
  type Automation,
  type Chat,
  type Data,
  type LibraryItem,
  type Msg,
  type Plan,
  type Project,
  type ReplyRef,
  type Settings,
  type Usage,
  thisMonth,
} from "./lib/store";

/* ==========================================================
   型・定数
   ========================================================== */
type View = "chat" | "automation" | "library" | "projects" | "bots" | "plans" | "settings" | "usage" | "help" | "code";
type VoicePhase = "idle" | "listening" | "thinking" | "speaking";
type Anchor = { x: number; y: number; above: boolean };
type MenuItem = { label: string; Icon: typeof I.CopyIcon; fn: () => void; danger?: boolean };
type MenuState = { msg: Msg; x: number; y: number };
type Tip = { text: string; id: number; role: "user" | "assistant"; x: number; y: number };
type Account = { name: string; connected: boolean; plan: Plan };
type Handlers = {
  onSend: (t: string, atts?: Att[]) => void;
  onStop: () => void;
  onVoice: () => void;
  onMenu: (m: Msg, x: number, y: number) => void;
  onSaveEdit: (id: number, t: string) => void;
  onCancelEdit: () => void;
  onCopy: (t: string) => void;
  onShare: (t: string) => void;
  onRegen: (id: number) => void;
  onMode: (i: number) => void;
  onNotice: (t: string) => void;
  source: "own" | "server";
  onNeedKey: () => void;
  replyTo: ReplyRef | null;
  onClearReply: () => void;
};

const NEW_TITLE = "新しいチャット";

const NAV: { label: string; Icon: typeof I.AutomationIcon; view: View }[] = [
  { label: "自動化", Icon: I.AutomationIcon, view: "automation" },
  { label: "ライブラリ", Icon: I.LibraryIcon, view: "library" },
  { label: "プロジェクト", Icon: I.FolderIcon, view: "projects" },
  { label: "Bot", Icon: I.BotIcon, view: "bots" },
  { label: "コード", Icon: I.CodeIcon, view: "code" },
];

const VIEW_TITLE: Record<Exclude<View, "chat">, string> = {
  automation: "自動化",
  library: "ライブラリ",
  projects: "プロジェクト",
  bots: "Bot",
  plans: "プラン",
  settings: "設定",
  usage: "使用状況",
  help: "ヘルプ",
  code: "コード編集",
};

/* ThinkingOrb の状態名はここでまとめて管理する */
const ORB_STATE = { searching: "searching", breathing: "breathing" } as const;

const SUGGESTIONS = ["週末のおすすめの過ごし方", "この文章を要約して", "旅行の持ち物リスト"];

const ATTACH_ITEMS: { label: string; desc: string; Icon: typeof I.ImageIcon; tone: string; pick: "photo" | "file" | "camera" | "audio" }[] = [
  { label: "写真を追加", desc: "画像を選んで添付できます", Icon: I.ImageIcon, tone: "blue", pick: "photo" },
  { label: "ファイルを追加", desc: "テキストやコードのファイルを読み込みます", Icon: I.FileIcon, tone: "violet", pick: "file" },
  { label: "カメラで撮影", desc: "その場で撮った写真を添付します", Icon: I.CameraIcon, tone: "amber", pick: "camera" },
  { label: "音声を文字に起こす", desc: "録音ファイルを文字にして入力欄へ入れます", Icon: I.MicIcon, tone: "blue", pick: "audio" },
];

const BOTS: { id: number; name: string; desc: string; tag: string; prompt: string }[] = [
  {
    id: 1,
    name: "旅行アシスタント",
    desc: "旅程づくりや移動手段の相談に",
    tag: "旅行",
    prompt: "あなたは旅行プランナーです。目的地・予算・日数を確認しながら、現実的な旅程を日本語で提案してください。",
  },
  {
    id: 2,
    name: "文章校正",
    desc: "メールや文書の言い回しを整えます",
    tag: "仕事",
    prompt: "あなたは日本語の校正者です。入力された文章の誤字・脱字・不自然な言い回しを直し、修正後の文章と変更点を簡潔に示してください。",
  },
  {
    id: 3,
    name: "レシピ提案",
    desc: "冷蔵庫の材料から献立を考えます",
    tag: "料理",
    prompt: "あなたは料理アドバイザーです。手元の材料から作れる献立を、手順つきで分かりやすく提案してください。",
  },
];

const FAQ = [
  {
    q: "APIキーはどこで作りますか？",
    a: "Groq のサイトでキーを作成し、初期設定か「設定」の「Groq APIキー」に貼り付けてください。キーはこの端末にだけ保存されます。",
  },
  {
    q: "チャットの名前は？",
    a: "最初の回答のあとに、AI が会話の内容からタイトルを付けます。名前は「…」のメニューからいつでも変えられます。",
  },
  {
    q: "音声チャットの使い方は？",
    a: "入力欄の「話す」を押して話しかけると、AI が声で答えます。ブラウザの音声認識に対応している必要があります。",
  },
  {
    q: "画像やファイルは送れますか？",
    a: "画像は見て答えます。テキストやコードのファイルは中身を読みます。PDF は名前だけが伝わります。",
  },
  {
    q: "自動化はいつ動きますか？",
    a: "アプリを開いている間、設定した時刻に実行されます。結果はチャットに並び、通知をオンにすると知らせます。",
  },
  {
    q: "回答が止まったときは？",
    a: "送信ボタンが停止のマークに変わっているので、それで止められます。エラーが出たら、APIキーとネット接続を確認して再生成してください。",
  },
];

const PLAN_LABEL: Record<Plan, string> = {
  free: "無料プラン",
  plus: "Plus プラン",
  pro: "Pro プラン",
};

const PLANS: { id: Plan; name: string; price: string; note: string; items: string[] }[] = [
  { id: "free", name: "無料", price: "¥0", note: "まずはお試しに", items: ["Groq の無料枠で利用", "チャット・音声・画像"] },
  { id: "plus", name: "Plus", price: "¥2,900", note: "/月（表示のみ）", items: ["利用量の上限を広げる予定", "自動化の件数を増やす予定"] },
  { id: "pro", name: "Pro", price: "¥4,900", note: "/月（表示のみ）", items: ["すべてのモデルを使う予定", "優先サポート（予定）"] },
];

const FREQS = ["毎日", "平日", "毎週金曜"] as const;
const LIB_KINDS = ["すべて", "文書", "コード"];
const KIND_ICON: Record<string, typeof I.FileIcon> = { 文書: I.FileIcon, コード: I.CodeIcon };

const isDesktop = () => window.matchMedia("(min-width: 900px)").matches;

const copyText = async (t: string) => {
  try {
    await navigator.clipboard.writeText(t);
    return true;
  } catch {
    return false;
  }
};

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

const pad = (n: number) => String(n).padStart(2, "0");
const ymd = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const shortDate = () => {
  const d = new Date();
  return `${d.getMonth() + 1}/${d.getDate()}`;
};

/* ブラウザの通知（許可されているときだけ出す） */
const notify = (title: string, body: string) => {
  if (typeof Notification === "undefined" || Notification.permission !== "granted") return;
  try {
    new Notification(title, { body });
  } catch {
    /* 通知が出せなくても止まらない */
  }
};

const bump = (u: Usage, sent: number, images: number, voiceSec = 0): Usage => ({
  ...u,
  sent: u.sent + sent,
  images: u.images + images,
  voiceSec: u.voiceSec + voiceSec,
});

/* 表示・非表示のアニメーション用：閉じる動きが終わるまで要素を残す */
function usePresence(open: boolean, ms: number) {
  const [present, setPresent] = useState(open);
  useLayoutEffect(() => {
    if (open) {
      setPresent(true);
      return;
    }
    const t = window.setTimeout(() => setPresent(false), ms);
    return () => window.clearTimeout(t);
  }, [open, ms]);
  return { present: present || open, leaving: !open && present };
}

/* ネットに繋がっているかを監視する */
function useOnline() {
  const [online, setOnline] = useState(() => navigator.onLine);
  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener("online", on);
    window.addEventListener("offline", off);
    return () => {
      window.removeEventListener("online", on);
      window.removeEventListener("offline", off);
    };
  }, []);
  return online;
}

/* 送信時に、入力欄の文字が右上へ「ぴゅっ」と飛んでいく */
function flyGhost(text: string, from: HTMLElement | null) {
  if (!from) return;
  const r = from.getBoundingClientRect();
  const target = document.querySelector(".messages")?.getBoundingClientRect();
  const width = Math.min(r.width - 14, 420);
  const left = r.left + 14;
  const top = r.top + 9;
  const tx = (target?.right ?? window.innerWidth) - 26;
  const ty = (target?.bottom ?? r.top) - 64;
  const g = document.createElement("div");
  g.className = "ghost-send";
  g.textContent = text;
  g.style.left = `${left}px`;
  g.style.top = `${top}px`;
  g.style.width = `${width}px`;
  document.body.appendChild(g);
  const dx = tx - (left + width);
  const dy = ty - top;
  g.animate(
    [
      { transform: "translate3d(0,0,0) scale(1)", opacity: 1 },
      { transform: `translate3d(${dx * 0.7}px, ${dy * 0.85}px, 0) scale(0.97)`, opacity: 1, offset: 0.7 },
      { transform: `translate3d(${dx}px, ${dy}px, 0) scale(0.55)`, opacity: 0 },
    ],
    { duration: 430, easing: "cubic-bezier(0.55, 0, 0.9, 0.5)", fill: "forwards" },
  ).onfinish = () => g.remove();
}

/* 検索語を黄色くハイライト */
function Highlight({ text, q }: { text: string; q: string }) {
  if (!q) return <>{text}</>;
  const parts = text.split(new RegExp(`(${escapeRe(q)})`, "gi"));
  return (
    <>
      {parts.map((p, i) => (i % 2 === 1 ? <mark key={i}>{p}</mark> : <span key={i}>{p}</span>))}
    </>
  );
}

/* ==========================================================
   小さな部品
   ========================================================== */

/* ダブルタップ（スマホ）・ダブルクリック（PC）・右クリックで、メッセージのメニューを開く */
function useDoubleTap(onDouble: (x: number, y: number) => void) {
  const last = useRef<{ t: number; x: number; y: number } | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  const moved = useRef(false);
  return {
    onPointerDown: (e: RPointerEvent) => {
      start.current = { x: e.clientX, y: e.clientY };
      moved.current = false;
    },
    onPointerMove: (e: RPointerEvent) => {
      const st = start.current;
      if (st && Math.hypot(e.clientX - st.x, e.clientY - st.y) > 10) moved.current = true;
    },
    onPointerUp: (e: RPointerEvent) => {
      if (e.pointerType === "mouse" && e.button !== 0) return;
      // 文字をドラッグして選んだときは、メニューを開かない
      if (moved.current) {
        last.current = null;
        return;
      }
      // ボタンやコードの中のタップは、普段どおり操作させる
      if ((e.target as HTMLElement).closest?.("button, a, textarea, input, pre, .code")) return;
      const now = Date.now();
      const prev = last.current;
      if (prev && now - prev.t < 320 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 40) {
        last.current = null;
        onDouble(e.clientX, e.clientY);
      } else {
        last.current = { t: now, x: e.clientX, y: e.clientY };
      }
    },
    onContextMenu: (e: RMouseEvent) => {
      e.preventDefault();
      onDouble(e.clientX, e.clientY);
    },
  };
}

/* 返信元の発言へ移動して、少しだけ光らせる */
function jumpTo(id: number) {
  const el = document.querySelector<HTMLElement>(`.messages [data-mid="${id}"]`);
  if (!el) return;
  el.scrollIntoView({ block: "center", behavior: "smooth" });
  el.classList.add("flash");
  window.setTimeout(() => el.classList.remove("flash"), 1500);
}

/* メニューを開くとき、ダブルクリックで選んだ単語の選択は解除する */
const openMenuFor = (h: Handlers, m: Msg, x: number, y: number) => {
  window.getSelection()?.removeAllRanges();
  h.onMenu(m, x, y);
};

/* ドロップダウン：body直下に描画し、開閉どちらもアニメーションする */
function Popover({
  open,
  anchor,
  width = 220,
  onClose,
  className = "",
  children,
}: {
  open: boolean;
  anchor: Anchor;
  width?: number;
  onClose: () => void;
  className?: string;
  children: ReactNode;
}) {
  const { present, leaving } = usePresence(open, 200);
  const ref = useRef<HTMLDivElement>(null);
  const [style, setStyle] = useState<CSSProperties>({ visibility: "hidden", left: 0, top: 0, width });

  useLayoutEffect(() => {
    if (!present) return;
    const el = ref.current;
    if (!el) return;
    const h = el.offsetHeight;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const left = Math.min(Math.max(10, anchor.x), vw - width - 10);
    let top = anchor.above ? anchor.y - h - 8 : anchor.y + 8;
    if (anchor.above && top < 10) top = anchor.y + 8;
    if (!anchor.above && top + h > vh - 10) top = anchor.y - h - 8;
    top = Math.min(Math.max(10, top), vh - h - 10);
    setStyle({ left, top, width });
  }, [anchor, width, present]);

  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    // キャプチャ段階で受けて、途中の要素に止められないようにする
    document.addEventListener("keydown", k, true);
    return () => document.removeEventListener("keydown", k, true);
  }, [open, onClose]);

  if (!present) return null;

  return createPortal(
    <>
      <div
        className={`pop-backdrop ${leaving ? "leaving" : ""}`}
        onClick={onClose}
        onContextMenu={(e) => {
          e.preventDefault();
          onClose();
        }}
      />
      <div ref={ref} className={`pop ${className} ${leaving ? "leaving" : ""}`} style={style} role="menu">
        {children}
      </div>
    </>,
    document.body,
  );
}

/* アカウントのプルダウン（アバターの上に開く） */
function AccountPop({
  open,
  anchor,
  onClose,
  onView,
  onOpenAccount,
  account,
  onLogout,
}: {
  open: boolean;
  anchor: Anchor;
  onClose: () => void;
  onView: (v: View) => void;
  onOpenAccount: () => void;
  account: Account;
  onLogout: () => void;
}) {
  const rows: { label: string; Icon: typeof I.GearIcon; view: View }[] = [
    { label: "設定", Icon: I.GearIcon, view: "settings" },
    { label: "使用状況", Icon: I.BoltIcon, view: "usage" },
    { label: "ヘルプ", Icon: I.HelpIcon, view: "help" },
  ];
  return (
    <Popover open={open} anchor={anchor} width={268} onClose={onClose} className="acct-pop">
      <div className="acct-head">
        <div className="acct-avatar">{(account.name || "ユ").slice(0, 1)}</div>
        <div className="acct-id">
          <b>{account.name || "ユーザー"}</b>
          <small>{account.connected ? "仙人アカウント 連携済み" : "未連携"}</small>
        </div>
      </div>

      {account.connected ? (
        <button
          className="pop-item"
          role="menuitem"
          onClick={() => {
            onOpenAccount();
            onClose();
          }}
        >
          <span className="pop-icon">
            <I.UserIcon size={16} />
          </span>
          <span>アカウントを確認</span>
        </button>
      ) : (
        <div className="link-card">
          <b>仙人アカウントと連携</b>
          <small>連携すると、チャットの履歴を端末をまたいで使えます。</small>
          <a className="link-cta" href="/auth/login">
            <I.UserIcon size={16} />
            仙人アカウントで連携
          </a>
        </div>
      )}

      <div className="plan">
        <div className="plan-text">
          <b>{PLAN_LABEL[account.plan]}</b>
          <small>表示用の区分です</small>
        </div>
        <button
          className="pill-btn sm"
          onClick={() => {
            onView("plans");
            onClose();
          }}
        >
          {account.plan === "pro" ? "プランを確認" : "プランを見る"}
        </button>
      </div>

      {rows.map(({ label, Icon, view }) => (
        <button
          key={label}
          className="pop-item"
          role="menuitem"
          onClick={() => {
            onView(view);
            onClose();
          }}
        >
          <span className="pop-icon">
            <Icon size={16} />
          </span>
          <span>{label}</span>
        </button>
      ))}

      {account.connected && (
        <>
          <div className="pop-sep" />
          <button
            className="pop-item danger"
            role="menuitem"
            onClick={() => {
              onClose();
              onLogout();
            }}
          >
            <span className="pop-icon">
              <I.LogoutIcon size={16} />
            </span>
            <span>ログアウト</span>
          </button>
        </>
      )}
    </Popover>
  );
}

function CodeBlock({ code }: { code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="code">
      <div className="code-head">
        <span className="code-title">
          <I.CodeIcon size={15} /> コード
        </span>
        <button
          className="copy"
          aria-label="コピー"
          onClick={async () => {
            await copyText(code);
            setCopied(true);
            window.setTimeout(() => setCopied(false), 1500);
          }}
        >
          {copied ? <I.CheckIcon size={16} /> : <I.CopyIcon size={16} />}
        </button>
      </div>
      <pre>
        <code>{code}</code>
      </pre>
    </div>
  );
}

/* **太字** と `コード` だけを見た目に反映する */
function inline(text: string): ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
    .filter(Boolean)
    .map((p, i) => {
      if (p.startsWith("**") && p.endsWith("**") && p.length > 4) return <b key={i}>{p.slice(2, -2)}</b>;
      if (p.startsWith("`") && p.endsWith("`") && p.length > 2) return <code key={i} className="inline-code">{p.slice(1, -1)}</code>;
      return <span key={i}>{p}</span>;
    });
}

/* 表の行（| a | b |）を、セルの配列にする */
function splitRow(line: string): string[] {
  return line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|").map((c) => c.trim());
}

/* 表の区切り行（|---|---|）かどうか */
function isSep(line: string): boolean {
  return /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);
}

/* 回答の文章：段落・箇条書き・見出し・表・コードブロック */
function Formatted({ text }: { text: string }) {
  const parts = text.split(/```[\w-]*\n?/);
  return (
    <>
      {parts.map((part, i) => {
        if (i % 2 === 1) return <CodeBlock key={i} code={part.replace(/\n$/, "")} />;
        const lines = part.split("\n");
        const out: ReactNode[] = [];
        let list = null as { ordered: boolean; items: string[] } | null;
        const flush = () => {
          if (!list) return;
          const L: { ordered: boolean; items: string[] } = list;
          const items = L.items.map((t, j) => <li key={j}>{inline(t)}</li>);
          out.push(L.ordered ? <ol key={out.length}>{items}</ol> : <ul key={out.length}>{items}</ul>);
          list = null;
        };
        for (let k = 0; k < lines.length; k++) {
          const ln = lines[k];
          if (ln.trim().startsWith("|") && k + 1 < lines.length && isSep(lines[k + 1])) {
            flush();
            const head = splitRow(ln);
            const rows: string[][] = [];
            k += 2;
            while (k < lines.length && lines[k].trim().startsWith("|")) {
              rows.push(splitRow(lines[k]));
              k++;
            }
            k -= 1;
            out.push(
              <div className="table-wrap" key={out.length}>
                <table>
                  <thead>
                    <tr>
                      {head.map((c, j) => (
                        <th key={j}>{inline(c)}</th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r, ri) => (
                      <tr key={ri}>
                        {head.map((_, j) => (
                          <td key={j}>{inline(r[j] ?? "")}</td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>,
            );
            continue;
          }
          const b = ln.match(/^\s*[-*]\s+(.*)/);
          const o = ln.match(/^\s*\d+[.)]\s+(.*)/);
          const hd = ln.match(/^#{1,3}\s+(.*)/);
          if (b || o) {
            const ordered = !!o;
            if (!list || list.ordered !== ordered) {
              flush();
              list = { ordered, items: [] };
            }
            list.items.push((b ?? o)![1]);
            continue;
          }
          flush();
          if (hd) out.push(<h4 key={out.length}>{inline(hd[1])}</h4>);
          else if (ln.trim()) out.push(<p key={out.length}>{inline(ln.trim())}</p>);
        }
        flush();
        return <Fragment key={i}>{out}</Fragment>;
      })}
    </>
  );
}

/* ==========================================================
   メッセージ
   ========================================================== */

function AttGrid({ atts }: { atts: Att[] }) {
  const preview = useContext(PreviewCtx);
  return (
    <div className="att-grid">
      {atts.map((a, i) =>
        a.kind === "image" && a.url ? (
          <button key={a.id} className="att-img" style={{ "--i": i } as CSSProperties} onClick={() => preview(a)} aria-label={`${a.name}を拡大`}>
            <img src={a.url} alt={a.name} />
          </button>
        ) : (
          <span key={a.id} className="att-file-pill" style={{ "--i": i } as CSSProperties}>
            <I.FileIcon size={15} />
            <span>{a.name}</span>
          </span>
        ),
      )}
    </div>
  );
}

function UserMessage({ m, editing, h }: { m: Msg; editing: boolean; h: Handlers }) {
  const [draft, setDraft] = useState(m.text);
  const dt = useDoubleTap((x, y) => openMenuFor(h, m, x, y));

  useEffect(() => {
    if (editing) setDraft(m.text);
  }, [editing, m.text]);

  if (editing) {
    return (
      <div className="msg user editing" data-mid={m.id}>
        <textarea
          autoFocus
          rows={2}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") h.onCancelEdit();
            if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && draft.trim()) h.onSaveEdit(m.id, draft.trim());
          }}
        />
        <div className="edit-actions">
          <button className="ghost-pill sm" onClick={h.onCancelEdit}>
            キャンセル
          </button>
          <button className="pill-btn sm" disabled={!draft.trim()} onClick={() => h.onSaveEdit(m.id, draft.trim())}>
            保存して送信
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="msg user" data-mid={m.id} {...dt}>
      {m.reply && (
        <button className="msg-quote" onClick={() => jumpTo(m.reply!.id)}>
          <b>{m.reply.role === "user" ? "あなたのメッセージ" : "アシスタントの回答"}</b>
          <span>{m.reply.text}</span>
        </button>
      )}
      {m.atts && m.atts.length > 0 && <AttGrid atts={m.atts} />}
      {m.text}
    </div>
  );
}

function AssistantMessage({ m, h }: { m: Msg; h: Handlers }) {
  const [open, setOpen] = useState(false);
  const [vote, setVote] = useState<null | "up" | "down">(null);
  const dt = useDoubleTap((x, y) => openMenuFor(h, m, x, y));

  // 返答が届くまでは、考え中の表示だけを出す
  if (m.streaming && !m.text && !m.reasoning) {
    return (
      <div className="msg thinking-row" data-mid={m.id} {...dt}>
        <ThinkingOrb state={ORB_STATE.searching} size={20} theme="dark" />
        <span>考えています</span>
        <span className="dots" aria-hidden="true">
          <i />
          <i />
          <i />
        </span>
      </div>
    );
  }

  const done = !m.streaming;
  return (
    <div className={`msg assistant ${m.error ? "error" : ""}`} data-mid={m.id} {...dt}>
      {m.reasoning && (
        <>
          <button className="thought" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
            <I.BulbIcon size={15} />
            <span>{m.seconds !== undefined && done ? `考えた時間: ${m.seconds}s` : "考えています…"}</span>
            <I.ChevronRightIcon size={15} className={`chev ${open ? "rot" : ""}`} />
          </button>
          <div className={`collapse ${open ? "open" : ""}`}>
            <div className="inner">
              <p className="thought-body">{m.reasoning}</p>
            </div>
          </div>
        </>
      )}
      <div className="answer">
        <Formatted text={m.text} />
        {m.streaming && <span className="caret" />}
      </div>

      {done && (
        <div className="actions">
          <button className="act" aria-label="コピー" title="コピー" onClick={() => h.onCopy(m.text)}>
            <I.CopyIcon size={16} />
          </button>
          <button className="act" aria-label="共有" title="共有" onClick={() => h.onShare(m.text)}>
            <I.ShareIcon size={16} />
          </button>
          <button className="act" aria-label="再生成" title="再生成" onClick={() => h.onRegen(m.id)}>
            <I.RefreshIcon size={16} />
          </button>
          <button
            className={`act ${vote === "up" ? "on" : ""}`}
            aria-label="良い回答"
            title="良い回答"
            onClick={() => setVote((v) => (v === "up" ? null : "up"))}
          >
            <I.ThumbUpIcon size={16} />
          </button>
          <button
            className={`act ${vote === "down" ? "on" : ""}`}
            aria-label="改善が必要"
            title="改善が必要"
            onClick={() => setVote((v) => (v === "down" ? null : "down"))}
          >
            <I.ThumbDownIcon size={16} />
          </button>
        </div>
      )}
    </div>
  );
}

function Hero({ name, onPick }: { name: string; onPick: (s: string) => void }) {
  return (
    <div className="hero">
      <div className="hero-logo">
        <I.LogoMark size={115} />
      </div>
      <h2>{name ? `${name}さん、今日は何を調べましょう？` : "今日は何を調べましょう？"}</h2>
      <p className="hero-sub">テキストでも音声でも、気軽に話しかけてください。</p>
      <div className="chips">
        {SUGGESTIONS.map((s, i) => (
          <button key={s} className="chip" style={{ "--i": i } as CSSProperties} onClick={() => onPick(s)}>
            <span>{s}</span>
            <I.ChevronRightIcon size={16} />
          </button>
        ))}
      </div>
    </div>
  );
}

/* ==========================================================
   サイドバー（PCは縮小表示・スマホはスライド）
   ========================================================== */

function RecentRow({
  chat,
  i,
  active,
  menuOn,
  renaming,
  tab,
  onSelect,
  onMore,
  onRename,
}: {
  chat: Chat;
  i: number;
  active: boolean;
  menuOn: boolean;
  renaming: boolean;
  tab: number;
  onSelect: (id: number) => void;
  onMore: (chat: Chat, r: DOMRect) => void;
  onRename: (id: number, title: string | null) => void;
}) {
  const [draft, setDraft] = useState(chat.title);
  const done = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const moreRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!renaming) return;
    done.current = false;
    setDraft(chat.title);
    const t = window.setTimeout(() => {
      inputRef.current?.focus();
      inputRef.current?.select();
    }, 40);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [renaming]);

  const commit = (value: string | null) => {
    if (done.current) return;
    done.current = true;
    onRename(chat.id, value);
  };

  if (renaming) {
    return (
      <li className="recent-row">
        <input
          ref={inputRef}
          className="recent-rename"
          value={draft}
          maxLength={40}
          aria-label="チャット名"
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            if (e.key === "Enter") commit(draft.trim() || chat.title);
            if (e.key === "Escape") commit(null);
          }}
          onBlur={() => commit(draft.trim() || chat.title)}
        />
      </li>
    );
  }

  return (
    <li className={`recent-row ${menuOn ? "menu-on" : ""}`}>
      <button
        className={`recent-item ${active ? "active" : ""}`}
        style={{ "--i": i } as CSSProperties}
        onClick={() => onSelect(chat.id)}
        tabIndex={tab}
        title={chat.title}
      >
        <span className="recent-title">{chat.title}</span>
      </button>
      <button
        ref={moreRef}
        className="recent-more"
        aria-label="チャットのメニュー"
        tabIndex={tab}
        onClick={() => {
          if (moreRef.current) onMore(chat, moreRef.current.getBoundingClientRect());
        }}
      >
        <I.MoreIcon size={16} />
      </button>
    </li>
  );
}

type MenuTarget = { chat: Chat; anchor: Anchor; step: "root" | "move" };

function Sidebar({
  open,
  searchOpen,
  onToggleSearch,
  query,
  onQuery,
  chats,
  activeId,
  onSelectChat,
  onOpenResult,
  onNew,
  onToggle,
  view,
  onView,
  projects,
  renamingId,
  onStartRename,
  onRename,
  onMoveChat,
  onDeleteChat,
  account,
  onLogout,
  onOpenAccount,
}: {
  open: boolean;
  onOpenAccount: () => void;
  searchOpen: boolean;
  onToggleSearch: () => void;
  query: string;
  onQuery: (q: string) => void;
  chats: Chat[];
  activeId: number;
  onSelectChat: (id: number) => void;
  onOpenResult: (chatId: number, msgId: number | null) => void;
  onNew: () => void;
  onToggle: () => void;
  view: View;
  onView: (v: View) => void;
  projects: Project[];
  renamingId: number | null;
  onStartRename: (id: number) => void;
  onRename: (id: number, title: string | null) => void;
  onMoveChat: (id: number, projectId: number | null) => void;
  onDeleteChat: (id: number) => void;
  account: Account;
  onLogout: () => void;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const avatarRef = useRef<HTMLButtonElement>(null);
  const morphTimer = useRef<number | null>(null);
  const [morph, setMorph] = useState(false);
  const [acctOpen, setAcctOpen] = useState(false);
  const [acctAnchor, setAcctAnchor] = useState<Anchor>({ x: 0, y: 0, above: true });
  const [menu, setMenu] = useState<MenuTarget | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!searchOpen) return;
    const t = window.setTimeout(() => inputRef.current?.focus(), 320);
    return () => window.clearTimeout(t);
  }, [searchOpen]);

  useEffect(() => {
    return () => {
      if (morphTimer.current) window.clearTimeout(morphTimer.current);
    };
  }, []);

  const tab = open ? 0 : -1;

  // ロゴを押すと開閉し、その間ロゴが矢印に変わってから戻る
  const onLogo = () => {
    setMorph(true);
    if (morphTimer.current) window.clearTimeout(morphTimer.current);
    morphTimer.current = window.setTimeout(() => setMorph(false), 650);
    onToggle();
  };

  const openAccount = () => {
    const r = avatarRef.current?.getBoundingClientRect();
    if (r) setAcctAnchor({ x: r.left, y: r.top, above: true });
    setAcctOpen((o) => !o);
  };

  const openMore = (chat: Chat, r: DOMRect) => {
    setMenu({ chat, anchor: { x: r.right - 220, y: r.bottom + 6, above: false }, step: "root" });
    setMenuOpen(true);
  };

  return (
    <aside
      className="sidebar"
      aria-hidden={!open}
      onClick={(e) => {
        // PCでは、サイドバーの何もない場所をタップしても開閉する
        if (!isDesktop()) return;
        const t = e.target as HTMLElement;
        if (t.closest("button, input, textarea, .pop, .pop-backdrop, .modal-root, .search-morph, .results")) return;
        onToggle();
      }}
    >
      <div className="brand">
        <button
          className={`logo-tile logo-btn ${morph ? "morph" : ""} ${open ? "" : "closed"}`}
          onClick={onLogo}
          aria-label={open ? "サイドバーを閉じる" : "サイドバーを開く"}
          aria-expanded={open}
          title={open ? "サイドバーを閉じる" : "サイドバーを開く"}
        >
          <span className="logo-face">
            <I.LogoMark size={36} />
          </span>
          <span className="logo-arrow" aria-hidden="true">
            <I.ChevronLeftIcon size={22} />
          </span>
        </button>
      </div>

      <div className="side-top">
        <div
          className={`search-morph ${searchOpen ? "open" : ""}`}
          onClick={() => {
            if (!searchOpen) onToggleSearch();
          }}
        >
          <button
            className="search-trigger"
            onClick={(e) => {
              e.stopPropagation();
              onToggleSearch();
            }}
            aria-label={searchOpen ? "検索を閉じる" : "検索"}
            aria-expanded={searchOpen}
            tabIndex={tab}
          >
            {searchOpen ? <I.CloseIcon size={18} /> : <I.SearchIcon size={18} />}
          </button>
          <input
            ref={inputRef}
            className="search-input"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder="チャットを検索"
            tabIndex={searchOpen ? 0 : -1}
          />
          <button
            className={`search-clear ${query ? "show" : ""}`}
            onClick={() => onQuery("")}
            aria-label="入力を消す"
            tabIndex={searchOpen && query ? 0 : -1}
          >
            <I.CloseIcon size={13} />
          </button>
        </div>
      </div>

      <div className="side-mid">
        {searchOpen ? (
          <SearchResults q={query} chats={chats} onOpen={onOpenResult} />
        ) : (
          <>
            <nav className="side-nav">
              {NAV.map(({ label, Icon, view: nv }, i) => (
                <button
                  key={label}
                  className={`nav-item ${view === nv ? "active" : ""}`}
                  title={label}
                  style={{ "--i": i } as CSSProperties}
                  tabIndex={tab}
                  onClick={() => onView(nv)}
                >
                  <Icon size={20} />
                  <span className="label">{label}</span>
                </button>
              ))}
            </nav>

            <div className="side-history">
              <div className="recent-label">最近のチャット</div>
              {chats.length === 0 && <p className="side-empty">まだチャットがありません</p>}
              <ul className="recent">
                {chats.map((c, i) => (
                  <RecentRow
                    key={c.id}
                    chat={c}
                    i={i}
                    active={c.id === activeId}
                    menuOn={menuOpen && menu?.chat.id === c.id}
                    renaming={renamingId === c.id}
                    tab={tab}
                    onSelect={onSelectChat}
                    onMore={openMore}
                    onRename={onRename}
                  />
                ))}
              </ul>
            </div>
          </>
        )}
      </div>

      <div className="side-foot">
        <button ref={avatarRef} className="avatar" aria-label="アカウント" aria-expanded={acctOpen} onClick={openAccount} tabIndex={tab}>
          <I.UserIcon size={20} />
        </button>
        <button className="new-chat" onClick={onNew} tabIndex={tab} title="新しいチャット">
          <I.ComposeIcon size={18} />
          <span className="label">新しいチャット</span>
        </button>
      </div>

      <AccountPop
        open={acctOpen}
        anchor={acctAnchor}
        onClose={() => setAcctOpen(false)}
        onView={onView}
        onOpenAccount={onOpenAccount}
        account={account}
        onLogout={onLogout}
      />

      {menu && (
        <Popover key={`${menu.chat.id}-${menu.step}`} open={menuOpen} anchor={menu.anchor} width={228} onClose={() => setMenuOpen(false)} className="menu-pop recent-pop">
          {menu.step === "root" ? (
            <>
              <button
                className="pop-item"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onStartRename(menu.chat.id);
                }}
              >
                <span className="pop-icon">
                  <I.EditIcon size={16} />
                </span>
                <span>名前を編集</span>
              </button>
              <button className="pop-item" role="menuitem" onClick={() => setMenu({ ...menu, step: "move" })}>
                <span className="pop-icon">
                  <I.FolderIcon size={16} />
                </span>
                <span className="pop-name">プロジェクトに移動</span>
                <I.ChevronRightIcon size={15} />
              </button>
              <div className="pop-sep" />
              <button
                className="pop-item danger"
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  onDeleteChat(menu.chat.id);
                }}
              >
                <span className="pop-icon">
                  <I.TrashIcon size={16} />
                </span>
                <span>削除</span>
              </button>
            </>
          ) : (
            <>
              <div className="pop-title">移動先</div>
              {projects.length === 0 && <p className="pop-empty">プロジェクトがありません</p>}
              {projects.map((p) => (
                <button
                  key={p.id}
                  className="pop-item"
                  role="menuitemradio"
                  aria-checked={menu.chat.projectId === p.id}
                  onClick={() => {
                    setMenuOpen(false);
                    onMoveChat(menu.chat.id, p.id);
                  }}
                >
                  <span className="pop-icon">
                    <I.FolderIcon size={16} />
                  </span>
                  <span className="pop-name">{p.name}</span>
                  {menu.chat.projectId === p.id && <I.CheckIcon size={16} />}
                </button>
              ))}
              {menu.chat.projectId != null && (
                <button
                  className="pop-item"
                  role="menuitem"
                  onClick={() => {
                    setMenuOpen(false);
                    onMoveChat(menu.chat.id, null);
                  }}
                >
                  <span className="pop-icon">
                    <I.CloseIcon size={14} />
                  </span>
                  <span>プロジェクトから外す</span>
                </button>
              )}
              <div className="pop-sep" />
              <button className="pop-item" role="menuitem" onClick={() => setMenu({ ...menu, step: "root" })}>
                <span className="pop-icon">
                  <I.ChevronRightIcon size={15} className="flip" />
                </span>
                <span>戻る</span>
              </button>
            </>
          )}
        </Popover>
      )}
    </aside>
  );
}

/* ==========================================================
   入力欄（1行バー・ドロップダウン・送信・停止）
   ========================================================== */

type PendingAtt = Att & { leaving?: boolean };

function Composer({
  busy,
  offline,
  hasKey,
  mode,
  h,
  onVoice,
  onSend,
  onStop,
}: {
  busy: boolean;
  offline: boolean;
  hasKey: boolean;
  mode: number;
  h: Handlers;
  onVoice: () => void;
  onSend: (t: string, atts?: Att[]) => void;
  onStop: () => void;
}) {
  const [text, setText] = useState("");
  const [atts, setAtts] = useState<PendingAtt[]>([]);
  const [plusOpen, setPlusOpen] = useState(false);
  const [plusAnchor, setPlusAnchor] = useState<Anchor>({ x: 0, y: 0, above: true });
  const [modeOpen, setModeOpen] = useState(false);
  const [modeAnchor, setModeAnchor] = useState<Anchor>({ x: 0, y: 0, above: true });
  const taRef = useRef<HTMLTextAreaElement>(null);
  const plusRef = useRef<HTMLButtonElement>(null);
  const modeRef = useRef<HTMLButtonElement>(null);
  const photoRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const audioRef = useRef<HTMLInputElement>(null);
  const pending = useRef(false);
  const seq = useRef(0);
  const mic = useMicrophone();
  const preview = useContext(PreviewCtx);
  const hasText = text.trim().length > 0;
  const canSend = hasText || atts.length > 0;

  // 返信先が決まったら、すぐ入力できるように入力欄へフォーカスする
  useEffect(() => {
    if (h.replyTo) taRef.current?.focus();
  }, [h.replyTo]);

  const resize = () => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = `${Math.min(ta.scrollHeight, 160)}px`;
  };

  const addFiles = async (list: FileList | null) => {
    if (!list || list.length === 0) return;
    const files = Array.from(list).slice(0, 10);
    const made = await Promise.all(
      files.map(async (f) => {
        seq.current += 1;
        try {
          return await readAttachment(f, Date.now() + seq.current);
        } catch (e) {
          h.onNotice(e instanceof Error ? e.message : "ファイルを読めませんでした");
          return null;
        }
      }),
    );
    const ok = made.filter((a): a is Att => a !== null);
    if (ok.length) setAtts((xs) => [...xs, ...ok]);
  };

  const removeAtt = (id: number) => {
    setAtts((xs) => xs.map((a) => (a.id === id ? { ...a, leaving: true } : a)));
    window.setTimeout(() => setAtts((xs) => xs.filter((a) => a.id !== id)), 220);
  };

  const submit = () => {
    if (!hasKey) {
      h.onNeedKey();
      return;
    }
    const t = text.trim();
    if ((!t && atts.length === 0) || busy || pending.current || offline) return;
    pending.current = true;
    const sent: Att[] = atts.filter((a) => !a.leaving).map(({ leaving: _l, ...a }) => a);
    if (t) flyGhost(t, taRef.current);
    setText("");
    setAtts([]);
    requestAnimationFrame(resize);
    // 文字が飛んでいく途中で、メッセージ本体を表示する
    window.setTimeout(
      () => {
        onSend(t, sent.length > 0 ? sent : undefined);
        pending.current = false;
      },
      t ? 240 : 0,
    );
  };

  const inputs = { photo: photoRef, file: fileRef, camera: cameraRef, audio: audioRef } as const;

  /* 音声ファイルを文字にして、入力欄の文末に入れる */
  const pickAudio = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = "";
    if (!f) return;
    h.onNotice("文字にしています…");
    try {
      const t = await transcribe(f, h.source);
      setText((prev) => (prev ? `${prev}\n` : "") + t);
      requestAnimationFrame(resize);
      h.onNotice(t ? "文字にしました" : "聞き取れる声がありませんでした");
    } catch (err) {
      h.onNotice(err instanceof Error ? err.message : "文字起こしに失敗しました");
    }
  };
  const pickFiles = (e: React.ChangeEvent<HTMLInputElement>) => {
    void addFiles(e.target.files);
    e.target.value = "";
  };

  return (
    <footer className="composer">
      <VoiceBeam stream={mic.stream} type="mobile" theme="dark" strength={0.8}>
        <BorderBeam size="md" colorVariant="mono" strength={0.45} active={busy} theme="dark">
          <div className="card">
            {h.replyTo && (
              <div className="reply-chip">
                <span className="reply-bar" />
                <div className="reply-text">
                  <b>{h.replyTo.role === "user" ? "あなたのメッセージに返信" : "アシスタントの回答に返信"}</b>
                  <small>{h.replyTo.text}</small>
                </div>
                <button className="reply-x" onClick={h.onClearReply} aria-label="返信を取り消す">
                  <I.CloseIcon size={10} />
                </button>
              </div>
            )}
            {atts.length > 0 && (
              <div className="att-tray">
                {atts.map((a) => (
                  <div key={a.id} className={`att-chip ${a.leaving ? "leaving" : ""}`}>
                    {a.kind === "image" && a.url ? (
                      <button className="att-thumb" onClick={() => preview(a)} aria-label={`${a.name}を拡大`}>
                        <img src={a.url} alt={a.name} />
                      </button>
                    ) : (
                      <span className="att-doc">
                        <I.FileIcon size={18} />
                        <small>{a.name}</small>
                      </span>
                    )}
                    <button className="att-x" onClick={() => removeAtt(a.id)} aria-label="取り消す">
                      <I.CloseIcon size={10} />
                    </button>
                  </div>
                ))}
              </div>
            )}

            <button
              ref={plusRef}
              className={`round plus ${plusOpen ? "is-open" : ""}`}
              aria-label="追加"
              aria-expanded={plusOpen}
              onClick={() => {
                const r = plusRef.current?.getBoundingClientRect();
                if (r) setPlusAnchor({ x: r.left, y: r.top, above: true });
                setPlusOpen((o) => !o);
              }}
            >
              <I.PlusIcon size={19} />
            </button>

            <textarea
              ref={taRef}
              rows={1}
              value={text}
              placeholder={offline ? "繋げてください" : hasKey ? "何でも聞いてください" : "APIキーを設定すると使えます"}
              onChange={(e) => {
                setText(e.target.value);
                resize();
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  submit();
                }
              }}
            />

            <div className="right">
              <button
                ref={modeRef}
                className="model"
                aria-haspopup="menu"
                aria-expanded={modeOpen}
                onClick={() => {
                  const r = modeRef.current?.getBoundingClientRect();
                  if (r) setModeAnchor({ x: r.left, y: r.top, above: true });
                  setModeOpen((o) => !o);
                }}
              >
                <I.BoltIcon size={13} />
                <span className="model-label">{MODES[mode].label}</span>
                <I.ChevronDownIcon size={13} className={`chev ${modeOpen ? "rot" : ""}`} />
              </button>

              <div className="swap">
                <button
                  className={`send-btn ${canSend || busy ? "" : "is-off"}`}
                  onClick={busy ? onStop : submit}
                  disabled={!busy && (!canSend || offline)}
                  aria-label={busy ? "停止" : "送信"}
                  title={busy ? "停止" : "送信"}
                  tabIndex={canSend || busy ? 0 : -1}
                >
                  {busy ? <I.StopIcon size={16} /> : <I.ArrowUpIcon size={18} />}
                </button>
                <button
                  className={`voice-pill ${canSend ? "is-off" : ""}`}
                  onClick={onVoice}
                  aria-label="音声チャットを開始"
                  tabIndex={canSend ? -1 : 0}
                >
                  <span className="wave" aria-hidden="true">
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                  <span className="lbl">話す</span>
                </button>
              </div>
            </div>
          </div>
        </BorderBeam>
      </VoiceBeam>

      <input ref={photoRef} type="file" accept="image/*" multiple hidden onChange={pickFiles} />
      <input ref={fileRef} type="file" multiple hidden onChange={pickFiles} />
      <input ref={cameraRef} type="file" accept="image/*" capture="environment" hidden onChange={pickFiles} />
      <input ref={audioRef} type="file" accept="audio/*" hidden onChange={pickAudio} />

      <Popover open={plusOpen} anchor={plusAnchor} width={276} onClose={() => setPlusOpen(false)} className="menu-pop plus-pop">
        <div className="pop-title">添付</div>
        {ATTACH_ITEMS.map(({ label, desc, Icon, tone, pick }) => (
          <button
            key={label}
            className="pop-item rich"
            role="menuitem"
            onClick={() => {
              setPlusOpen(false);
              inputs[pick].current?.click();
            }}
          >
            <span className={`pop-icon tone-${tone}`}>
              <Icon size={18} />
            </span>
            <span className="pop-text">
              <b>{label}</b>
              <small>{desc}</small>
            </span>
          </button>
        ))}
      </Popover>

      <Popover open={modeOpen} anchor={modeAnchor} width={228} onClose={() => setModeOpen(false)} className="menu-pop">
        {MODES.map((m, i) => (
          <button
            key={m.label}
            className={`pop-item ${i === mode ? "sel" : ""}`}
            role="menuitemradio"
            aria-checked={i === mode}
            onClick={() => {
              h.onMode(i);
              setModeOpen(false);
            }}
          >
            <span className="pop-text">
              <b>{m.label}</b>
              <small>{m.desc}</small>
            </span>
            {i === mode && <I.CheckIcon size={16} />}
          </button>
        ))}
      </Popover>
    </footer>
  );
}

/* ==========================================================
   検索結果
   ========================================================== */

function snip(text: string, q: string) {
  const idx = text.toLowerCase().indexOf(q.toLowerCase());
  if (idx < 0) return text.slice(0, 60);
  const start = Math.max(0, idx - 24);
  return (start > 0 ? "…" : "") + text.slice(start, idx + q.length + 40) + (idx + q.length + 40 < text.length ? "…" : "");
}

function SearchResults({ q, chats, onOpen }: { q: string; chats: Chat[]; onOpen: (chatId: number, msgId: number | null) => void }) {
  const term = q.trim();
  const items: { chat: Chat; msg: Msg | null }[] = [];
  if (term) {
    chats.forEach((c) => {
      if (c.title.includes(term)) items.push({ chat: c, msg: null });
      c.messages.forEach((m) => {
        if (m.text.toLowerCase().includes(term.toLowerCase())) items.push({ chat: c, msg: m });
      });
    });
  }

  return (
    <section className="results">
      <div className="results-head">
        <h2>{term ? <>「{term}」の検索結果</> : "検索"}</h2>
        {term && <span>{items.length}件</span>}
      </div>

      {!term && (
        <div className="results-empty">
          <div className="results-icon">
            <I.SearchIcon size={22} />
          </div>
          <p>キーワードを入力してください</p>
          <small>チャットのタイトルと会話の中から探せます</small>
        </div>
      )}

      {term && items.length === 0 && (
        <div className="results-empty">
          <div className="results-icon">
            <I.SearchIcon size={22} />
          </div>
          <p>一致する結果はありません</p>
          <small>別の言葉で試してみてください</small>
        </div>
      )}

      <ul className="results-list">
        {items.map((it, i) => (
          <li key={`${it.chat.id}-${it.msg?.id ?? "title"}`}>
            <button className="result" style={{ "--i": i } as CSSProperties} onClick={() => onOpen(it.chat.id, it.msg?.id ?? null)}>
              <span className="result-top">
                <span className="result-title">
                  <Highlight text={it.chat.title} q={term} />
                </span>
                {it.msg ? (
                  <span className={`result-role ${it.msg.role}`}>{it.msg.role === "user" ? "あなた" : "アシスタント"}</span>
                ) : (
                  <span className="result-role">タイトル</span>
                )}
              </span>
              {it.msg && (
                <span className="result-snip">
                  <Highlight text={snip(it.msg.text, term)} q={term} />
                </span>
              )}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/* ==========================================================
   チャット画面
   ========================================================== */

function ChatScreen({
  chat,
  busy,
  editingId,
  focusId,
  offline,
  hasKey,
  name,
  mode,
  h,
  onVoice,
}: {
  chat: Chat;
  busy: boolean;
  editingId: number | null;
  focusId: number | null;
  offline: boolean;
  hasKey: boolean;
  name: string;
  mode: number;
  h: Handlers;
  onVoice: () => void;
}) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const last = chat.messages[chat.messages.length - 1];

  useEffect(() => {
    const el = scrollRef.current;
    el?.scrollTo({ top: el.scrollHeight, behavior: last?.streaming ? "auto" : "smooth" });
  }, [chat.messages.length, last?.text, last?.streaming]);

  // 検索結果から開いた時、その発言へ移動して少し光らせる
  useEffect(() => {
    if (focusId === null) return;
    const el = scrollRef.current?.querySelector<HTMLElement>(`[data-mid="${focusId}"]`);
    if (!el) return;
    el.scrollIntoView({ block: "center", behavior: "smooth" });
    el.classList.add("flash");
    const t = window.setTimeout(() => el.classList.remove("flash"), 1500);
    return () => window.clearTimeout(t);
  }, [focusId, chat.id]);

  return (
    <>
      <div className="messages" ref={scrollRef}>
        {chat.messages.length === 0 && <Hero name={name} onPick={(s) => h.onSend(s)} />}

        {chat.messages.map((m) =>
          m.role === "user" ? (
            <UserMessage key={m.id} m={m} editing={editingId === m.id} h={h} />
          ) : (
            <AssistantMessage key={m.id} m={m} h={h} />
          ),
        )}
      </div>

      <Composer
        busy={busy}
        offline={offline}
        hasKey={hasKey}
        mode={mode}
        h={h}
        onVoice={onVoice}
        onSend={h.onSend}
        onStop={h.onStop}
      />
    </>
  );
}

/* ==========================================================
   音声チャット（音声認識 → AI → 読み上げ）
   ========================================================== */

function VoiceSheet({
  open,
  onClose,
  ask,
  speakOn,
  source,
  onSeconds,
  onFinish,
}: {
  open: boolean;
  onClose: () => void;
  ask: (history: Msg[], onText: (t: string) => void, signal: AbortSignal) => Promise<string>;
  speakOn: boolean;
  source: "own" | "server";
  onSeconds: (sec: number) => void;
  onFinish: (msgs: Msg[]) => void;
}) {
  const mic = useRingMic();
  const [phase, setPhase] = useState<VoicePhase>("idle");
  const [log, setLog] = useState<Msg[]>([]);
  const [err, setErr] = useState("");
  const logsRef = useRef<Msg[]>([]);
  const openRef = useRef(false);
  const recRef = useRef<{ cancel: () => void } | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const gen = useRef(0);
  const startedAt = useRef(0);
  const logRef = useRef<HTMLDivElement>(null);

  const push = (m: Msg) => {
    logsRef.current = [...logsRef.current, m];
    setLog(logsRef.current);
  };
  const patch = (id: number, p: Partial<Msg>) => {
    logsRef.current = logsRef.current.map((m) => (m.id === id ? { ...m, ...p } : m));
    setLog(logsRef.current);
  };
  const countListening = () => {
    if (startedAt.current) onSeconds((Date.now() - startedAt.current) / 1000);
    startedAt.current = 0;
  };
  const stopSpeech = () => {
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  };
  const stopMic = () => {
    if (mic.state === "live") mic.stop();
  };

  const speak = (text: string, done: () => void) => {
    if (!speakOn || !("speechSynthesis" in window) || !text) {
      done();
      return;
    }
    const my = ++gen.current;
    const clean = text.replace(/```[\s\S]*?```/g, " コードは画面に表示しました。 ").replace(/[*#`>|]/g, "");
    const u = new SpeechSynthesisUtterance(clean);
    u.lang = "ja-JP";
    const next = () => {
      if (my === gen.current) done();
    };
    u.onend = next;
    u.onerror = next;
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(u);
    setPhase("speaking");
  };

  const answer = async (text: string) => {
    push({ id: Date.now(), role: "user", text });
    const aid = Date.now() + 1;
    push({ id: aid, role: "assistant", text: "", streaming: true });
    setPhase("thinking");
    const my = gen.current;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    try {
      const history = logsRef.current.filter((m) => m.id !== aid);
      const full = await ask(history, (t) => patch(aid, { text: t }), ctrl.signal);
      abortRef.current = null;
      patch(aid, { text: full || "（返答がありませんでした）", streaming: false });
      speak(full, () => {
        if (openRef.current) listen();
        else setPhase("idle");
      });
    } catch (e) {
      abortRef.current = null;
      if (my !== gen.current) return;
      if (e instanceof DOMException && e.name === "AbortError") {
        patch(aid, { streaming: false });
      } else {
        patch(aid, { text: `⚠ ${e instanceof Error ? e.message : "返答を作れませんでした"}`, streaming: false, error: true });
      }
      setPhase("idle");
    }
  };

  /* 話しかけ待ち → 録音 → 文字起こし → 返答 → 読み上げ、を繰り返す */
  const listen = () => {
    if (!openRef.current) return;
    stopSpeech();
    setErr("");
    if (mic.state !== "live") mic.start();
    const my = gen.current;
    recRef.current = startVoice(
      async (blob) => {
        if (my !== gen.current) return;
        recRef.current = null;
        countListening();
        if (!blob) {
          if (openRef.current) listen();
          else setPhase("idle");
          return;
        }
        setPhase("thinking");
        try {
          const text = await transcribe(blob, source);
          if (my !== gen.current) return;
          if (!text) {
            if (openRef.current) listen();
            else setPhase("idle");
            return;
          }
          await answer(text);
        } catch (e) {
          if (my !== gen.current) return;
          setErr(e instanceof Error ? e.message : "文字起こしに失敗しました");
          setPhase("idle");
        }
      },
      () => {
        setErr("マイクを使えませんでした。ブラウザの許可を確認してください");
        setPhase("idle");
      },
    );
    startedAt.current = Date.now();
    setPhase("listening");
  };

  const onOrb = () => {
    gen.current += 1;
    if (phase === "listening") {
      recRef.current?.cancel();
      recRef.current = null;
      countListening();
      setPhase("idle");
      return;
    }
    stopSpeech();
    abortRef.current?.abort();
    abortRef.current = null;
    listen();
  };

  useEffect(() => {
    openRef.current = open;
    if (open) {
      if (logsRef.current.length === 0) listen();
      return;
    }
    gen.current += 1;
    recRef.current?.cancel();
    recRef.current = null;
    stopSpeech();
    abortRef.current?.abort();
    abortRef.current = null;
    countListening();
    stopMic();
    const saved = logsRef.current;
    logsRef.current = [];
    setLog([]);
    setPhase("idle");
    setErr("");
    if (saved.some((m) => !m.error && m.text)) onFinish(saved);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    const el = logRef.current;
    el?.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  }, [log.length]);

  const label: Record<VoicePhase, string> = {
    idle: "一時停止中",
    listening: "聞いています",
    thinking: "考えています",
    speaking: "話しています",
  };

  return (
    <section className={`voice-sheet ${open ? "open" : ""}`} aria-hidden={!open}>
      <header className="voice-top">
        <span className="voice-label">音声チャット</span>
        <button className="circle-btn" onClick={onClose} aria-label="閉じる" tabIndex={open ? 0 : -1}>
          <I.CloseIcon size={19} />
        </button>
      </header>

      <div className="voice-log" ref={logRef}>
        {log.length === 0 && <p className="voice-empty">話しかけると、会話がここに表示されます</p>}
        {log.map((m) =>
          m.role === "user" ? (
            <div key={m.id} className="msg user">
              {m.text}
            </div>
          ) : (
            <div key={m.id} className={`msg assistant voice-answer ${m.error ? "error" : ""}`}>
              {m.streaming && !m.text ? (
                <span className="dots" aria-hidden="true">
                  <i />
                  <i />
                  <i />
                </span>
              ) : (
                <Formatted text={m.text} />
              )}
              {m.streaming && m.text && <span className="caret" />}
            </div>
          ),
        )}
      </div>

      {err && <p className="voice-err">{err}</p>}

      <div className="voice-dock">
        <button className="voice-orb" onClick={onOrb} aria-label={phase === "listening" ? "一時停止" : "再開・割り込み"}>
          {phase === "thinking" || phase === "speaking" ? (
            <span className="orb-scale">
              <ThinkingOrb state={phase === "thinking" ? ORB_STATE.searching : ORB_STATE.breathing} size={64} theme="dark" />
            </span>
          ) : (
            <VoiceRing size={150} state={phase === "listening" ? "listening" : "idle"} stream={mic.stream} theme="dark" />
          )}
        </button>
        <p className="voice-status" key={phase}>
          {label[phase]}
        </p>
        <button className="ghost-pill" onClick={onClose}>
          テキストに戻る
        </button>
      </div>
    </section>
  );
}

/* ==========================================================
   ページ・モーダル・ライトボックス
   ========================================================== */

const PreviewCtx = createContext<(a: Att) => void>(() => {});

function Lightbox({ att, onClose }: { att: Att | null; onClose: () => void }) {
  const [last, setLast] = useState<Att | null>(att);
  const [zoom, setZoom] = useState(false);
  const { present, leaving } = usePresence(!!att, 240);
  if (att && att !== last) {
    setLast(att);
    setZoom(false);
  }

  useEffect(() => {
    if (!att) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", k, true);
    return () => window.removeEventListener("keydown", k, true);
  }, [att, onClose]);

  if (!present || !last) return null;
  const isImg = last.kind === "image" && !!last.url;

  return createPortal(
    <div className={`lightbox ${leaving ? "leaving" : ""}`} role="dialog" aria-modal="true" aria-label={last.name}>
      <div
        className={`lb-stage ${zoom ? "zoomed" : ""}`}
        onClick={(e) => {
          // 画像をタップで拡大・縮小、それ以外の場所をタップで閉じる
          if (isImg && e.target instanceof HTMLImageElement) setZoom((z) => !z);
          else onClose();
        }}
      >
        {isImg ? (
          <img src={last.url} alt={last.name} draggable={false} />
        ) : (
          <div className="lb-file">
            <I.FileIcon size={44} />
            <b>{last.name}</b>
          </div>
        )}
      </div>
      <button className="lb-close" onClick={onClose} aria-label="閉じる">
        <I.CloseIcon size={13} />
      </button>
      <p className="lb-hint">{isImg ? (zoom ? "タップで元に戻す" : "画像をタップで拡大") : ""}</p>
    </div>,
    document.body,
  );
}

function Modal({ open, title, onClose, children }: { open: boolean; title: string; onClose: () => void; children: ReactNode }) {
  const { present, leaving } = usePresence(open, 260);

  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [open, onClose]);

  if (!present) return null;
  return createPortal(
    <div className={`modal-root ${leaving ? "leaving" : ""}`}>
      <div className="modal-backdrop" onClick={onClose} />
      <div className="modal" role="dialog" aria-modal="true" aria-label={title}>
        <div className="modal-title">
          <h3>{title}</h3>
          <button className="circle-btn sm" onClick={onClose} aria-label="閉じる">
            <I.CloseIcon size={16} />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  );
}

function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="field">
      <span>{label}</span>
      {children}
    </div>
  );
}

function PageShell({ title, desc, action, children }: { title: string; desc: string; action?: ReactNode; children: ReactNode }) {
  return (
    <div className="page-scroll">
      <div className="page-inner">
        <div className="page-head">
          <div className="page-head-text">
            <h2>{title}</h2>
            <p>{desc}</p>
          </div>
          {action}
        </div>
        {children}
      </div>
    </div>
  );
}

function Switch({ on, onChange, label }: { on: boolean; onChange: (v: boolean) => void; label: string }) {
  return (
    <button role="switch" aria-checked={on} aria-label={label} className={`switch ${on ? "on" : ""}`} onClick={() => onChange(!on)}>
      <span className="knob" />
    </button>
  );
}

function SetGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="set-group">
      <h3>{title}</h3>
      <div className="set-card">{children}</div>
    </section>
  );
}

function SetRow({
  label,
  desc,
  value,
  right,
  onClick,
  danger,
  Icon,
}: {
  label: string;
  desc?: string;
  value?: string;
  right?: ReactNode;
  onClick?: () => void;
  danger?: boolean;
  Icon?: typeof I.GearIcon;
}) {
  const inner = (
    <>
      {Icon && (
        <span className="row-icon">
          <Icon size={17} />
        </span>
      )}
      <span className="row-text">
        <b>{label}</b>
        {desc && <small>{desc}</small>}
      </span>
      {value && <span className="row-value">{value}</span>}
      {right}
      {onClick && !right && <I.ChevronRightIcon size={16} className="row-chev" />}
    </>
  );
  const cls = `set-row ${danger ? "danger" : ""}`;
  return onClick ? (
    <button className={cls} onClick={onClick}>
      {inner}
    </button>
  ) : (
    <div className={cls}>{inner}</div>
  );
}

/* ---------- コード編集（zipを読み込み、AIに直してもらい、zipで書き出す） ---------- */

const CODE_SYSTEM = `あなたはコード編集アシスタントです。ユーザーのプロジェクト（zip）のファイルを読み、依頼どおりに修正します。
返答は次のJSONだけにしてください。前後に説明文やコードブロックを付けないこと。
{"message": "変更内容の説明（日本語）", "files": [{"path": "相対パス", "content": "変更後のファイル全文"}]}
- 変更・新規作成するファイルだけを files に入れ、content は必ず全文にしてください。
- 既存の構成とコーディングスタイルに合わせてください。
- 変更が不要なら files は空の配列にしてください。`;

type CodeMsg = { id: number; role: "user" | "assistant"; text: string; error?: boolean };

function CodePage({ route, model, flash }: { route: Route; model: string; flash: (t: string) => void }) {
  const [name, setName] = useState("");
  const [files, setFiles] = useState<Files | null>(null);
  const [skipped, setSkipped] = useState(0);
  const [loading, setLoading] = useState(false);
  const [msgs, setMsgs] = useState<CodeMsg[]>([]);
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState<{ message: string; files: Edit[] } | null>(null);
  const [diffPath, setDiffPath] = useState<string | null>(null);
  const [viewPath, setViewPath] = useState<string | null>(null);
  const [q, setQ] = useState("");

  const openZip = async (f: File) => {
    setLoading(true);
    try {
      const r = await loadZip(f);
      setName(f.name.replace(/\.zip$/i, ""));
      setFiles(r.files);
      setSkipped(r.skipped);
      setMsgs([]);
      setPending(null);
    } catch {
      flash("zipを読み込めませんでした");
    } finally {
      setLoading(false);
    }
  };

  const send = async () => {
    const text = draft.trim();
    if (!files || !text || busy) return;
    setDraft("");
    setBusy(true);
    setPending(null);
    const uid = Date.now();
    const aid = uid + 1;
    const history = msgs
      .slice(-6)
      .map((m) => `${m.role === "user" ? "ユーザー" : "アシスタント"}: ${m.text.slice(0, 600)}`)
      .join("\n");
    setMsgs((m) => [...m, { id: uid, role: "user", text }, { id: aid, role: "assistant", text: "" }]);
    try {
      let out = "";
      await streamChat({
        route,
        model,
        messages: [
          { role: "system", content: CODE_SYSTEM },
          {
            role: "user",
            content: `# プロジェクト: ${name}\n${buildContext(files, text)}\n\n# これまでの会話\n${history || "（なし）"}\n\n# 依頼\n${text}`,
          },
        ],
        onText: (t) => {
          out += t;
        },
        onReasoning: () => {},
      });
      const parsed = parseEdits(out);
      if (!parsed) {
        setMsgs((m) => m.map((x) => (x.id === aid ? { ...x, text: "⚠ 変更案を読み取れませんでした。依頼の書き方を変えて、もう一度お試しください", error: true } : x)));
      } else {
        const edits: Edit[] = parsed.files.map((f) => ({
          path: f.path,
          content: f.content,
          isNew: !files.has(f.path),
          before: files.get(f.path) ?? "",
        }));
        setMsgs((m) => m.map((x) => (x.id === aid ? { ...x, text: parsed.message || "変更案を作成しました" } : x)));
        if (edits.length) setPending({ message: parsed.message, files: edits });
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "変更案を作れませんでした";
      setMsgs((m) => m.map((x) => (x.id === aid ? { ...x, text: `⚠ ${msg}`, error: true } : x)));
    } finally {
      setBusy(false);
    }
  };

  const apply = () => {
    if (!files || !pending) return;
    setFiles(applyEdits(files, pending.files));
    flash(`${pending.files.length}件のファイルに適用しました`);
    setPending(null);
  };

  const download = async () => {
    if (!files) return;
    const blob = await exportZip(files);
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${name || "project"}-edited.zip`;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 2000);
  };

  const diff = pending?.files.find((f) => f.path === diffPath) ?? null;
  const viewing = files && viewPath ? files.get(viewPath) ?? "" : "";

  return (
    <PageShell title="コード編集" desc="zipを読み込み、AIに依頼して修正し、修正したzipを書き出せます（依頼には、AIの利用回数を使います）">
      {!files ? (
        <label className="zip-drop">
          <input
            type="file"
            accept=".zip,application/zip"
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = "";
              if (f) void openZip(f);
            }}
          />
          <I.FolderIcon size={28} />
          <b>zipを選ぶ</b>
          <small>{loading ? "読み込んでいます…" : "ソースコードのzipを選んでください（30MBまで・テキストのファイルだけを対象にします）"}</small>
        </label>
      ) : (
        <>
          <div className="code-head2">
            <div className="code-name">
              <b>{name}</b>
              <small>
                {files.size}ファイル{skipped ? `・${skipped}件は対象外` : ""}
              </small>
            </div>
            <div className="row-btns">
              <button className="ghost-pill sm" onClick={() => {
                setFiles(null);
                setMsgs([]);
                setPending(null);
              }}>
                別のzip
              </button>
              <button className="pill-btn sm" onClick={() => void download()}>
                zipを書き出す
              </button>
            </div>
          </div>

          {pending && (
            <div className="meter-card">
              <div className="meter-top">
                <b>変更案 {pending.files.length}件</b>
                <span>適用するまで、プロジェクトは変わりません</span>
              </div>
              <ul className="proj-chats">
                {pending.files.map((f) => (
                  <li key={f.path}>
                    <button onClick={() => setDiffPath(f.path)}>
                      {f.isNew ? "＋ 新規 " : "✎ 変更 "}
                      {f.path}
                    </button>
                  </li>
                ))}
              </ul>
              <div className="modal-actions">
                <button className="ghost-pill sm" onClick={() => setPending(null)}>
                  破棄
                </button>
                <button className="pill-btn sm" onClick={apply}>
                  適用する
                </button>
              </div>
            </div>
          )}

          <div className="code-chat">
            {msgs.length === 0 && <p className="page-empty">どこをどう直したいか、日本語で書いてください</p>}
            {msgs.map((m) => (
              <div key={m.id} className={`msg ${m.role} ${m.error ? "error" : ""}`}>
                {m.role === "assistant" ? (
                  m.text ? (
                    <Formatted text={m.text} />
                  ) : (
                    <span className="dots" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                    </span>
                  )
                ) : (
                  m.text
                )}
              </div>
            ))}
          </div>

          <div className="code-input">
            <textarea
              rows={2}
              value={draft}
              placeholder="例：ログイン画面のボタンの色を青にして"
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) void send();
              }}
            />
            <button className="pill-btn sm" disabled={busy || !draft.trim()} onClick={() => void send()}>
              {busy ? "作成中…" : "依頼する"}
            </button>
          </div>

          <details className="file-tree">
            <summary>ファイル一覧（{files.size}）</summary>
            <input className="tree-q" value={q} placeholder="絞り込み" onChange={(e) => setQ(e.target.value)} />
            <ul>
              {[...files.keys()]
                .filter((p) => p.includes(q))
                .slice(0, 300)
                .map((p) => (
                  <li key={p}>
                    <button onClick={() => setViewPath(p)}>{p}</button>
                  </li>
                ))}
            </ul>
          </details>
        </>
      )}

      <Modal open={!!diff} title={diff?.path ?? ""} onClose={() => setDiffPath(null)}>
        {diff && (
          <>
            <p className="modal-text">{diff.isNew ? "新しいファイルです。" : "変更前と変更後を比べられます。"}</p>
            {!diff.isNew && (
              <>
                <small className="diff-label">変更前</small>
                <pre className="lib-body diff-pre">{diff.before}</pre>
              </>
            )}
            <small className="diff-label">{diff.isNew ? "内容" : "変更後"}</small>
            <pre className="lib-body diff-pre">{diff.content}</pre>
          </>
        )}
      </Modal>

      <Modal open={!!viewPath} title={viewPath ?? ""} onClose={() => setViewPath(null)}>
        <pre className="lib-body diff-pre">{viewing}</pre>
      </Modal>
    </PageShell>
  );
}

/* ---------- 自動化 ---------- */

function AutomationPage({
  automations,
  setAutomations,
  onRun,
  flash,
}: {
  automations: Automation[];
  setAutomations: (f: (xs: Automation[]) => Automation[]) => void;
  onRun: (a: Automation) => void;
  flash: (t: string) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [prompt, setPrompt] = useState("");
  const [freq, setFreq] = useState<Automation["freq"]>("毎日");
  const [time, setTime] = useState("08:00");

  const create = () => {
    const n = name.trim();
    if (!n) return;
    const id = Date.now();
    setAutomations((xs) => [{ id, name: n, prompt: prompt.trim() || n, freq, time, on: true }, ...xs]);
    setName("");
    setPrompt("");
    setCreating(false);
    flash("自動化を作成しました");
  };

  return (
    <PageShell
      title="自動化"
      desc="決まった時間に、AI が自動で質問に答えます（アプリを開いている間）"
      action={
        <button className="pill-btn sm" onClick={() => setCreating(true)}>
          <I.PlusIcon size={15} />
          <span>新規作成</span>
        </button>
      }
    >
      {automations.length === 0 ? (
        <p className="page-empty">自動化はまだありません</p>
      ) : (
        <div className="set-card">
          {automations.map((a, i) => (
            <div key={a.id} className="set-row" style={{ "--i": i } as CSSProperties}>
              <span className="row-icon">
                <I.AutomationIcon size={17} />
              </span>
              <span className="row-text">
                <b>{a.name}</b>
                <small>
                  {a.freq} {a.time} ・ {a.prompt}
                </small>
              </span>
              <button className="ghost-pill sm" onClick={() => onRun(a)}>
                今すぐ
              </button>
              <Switch
                label={a.name}
                on={a.on}
                onChange={(v) => setAutomations((xs) => xs.map((x) => (x.id === a.id ? { ...x, on: v } : x)))}
              />
            </div>
          ))}
        </div>
      )}

      <Modal open={creating} title="自動化を作成" onClose={() => setCreating(false)}>
        <Field label="名前">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="例：毎朝のニュース" maxLength={30} autoFocus />
        </Field>
        <Field label="AIへの質問">
          <textarea rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="例：今日の注目ニュースを3件、短くまとめて" />
        </Field>
        <Field label="頻度">
          <div className="seg">
            {FREQS.map((f) => (
              <button key={f} className={freq === f ? "on" : ""} onClick={() => setFreq(f)}>
                {f}
              </button>
            ))}
          </div>
        </Field>
        <Field label="時刻">
          <input type="time" value={time} onChange={(e) => setTime(e.target.value)} />
        </Field>
        <div className="modal-actions">
          <button className="ghost-pill sm" onClick={() => setCreating(false)}>
            キャンセル
          </button>
          <button className="pill-btn sm" disabled={!name.trim()} onClick={create}>
            作成する
          </button>
        </div>
      </Modal>
    </PageShell>
  );
}

/* ---------- ライブラリ ---------- */

function LibraryPage({ library, onDelete, flash }: { library: LibraryItem[]; onDelete: (id: number) => void; flash: (t: string) => void }) {
  const [kind, setKind] = useState("すべて");
  const [q, setQ] = useState("");
  const [cur, setCur] = useState<LibraryItem | null>(null);
  const [showCur, setShowCur] = useState(false);
  const list = library.filter((x) => (kind === "すべて" || x.kind === kind) && x.title.includes(q.trim()));

  return (
    <PageShell title="ライブラリ" desc="回答メニューの「ライブラリに保存」で、ここに集まります">
      <label className="lib-search">
        <I.SearchIcon size={16} />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="ライブラリを検索" />
      </label>
      <div className="tabs-row">
        {LIB_KINDS.map((k) => (
          <button key={k} className={`tab ${kind === k ? "on" : ""}`} onClick={() => setKind(k)}>
            {k}
          </button>
        ))}
      </div>
      {list.length === 0 ? (
        <p className="page-empty">{library.length === 0 ? "まだ保存したものはありません" : "該当するものがありません"}</p>
      ) : (
        <div className="card-grid">
          {list.map((x, i) => {
            const Icon = KIND_ICON[x.kind] ?? I.FileIcon;
            return (
              <button
                key={x.id}
                className="card-item"
                style={{ "--i": i } as CSSProperties}
                onClick={() => {
                  setCur(x);
                  setShowCur(true);
                }}
              >
                <span className="tile tone-blue">
                  <Icon size={18} />
                </span>
                <b>{x.title}</b>
                <small>
                  {x.kind} ・ {x.date}
                </small>
              </button>
            );
          })}
        </div>
      )}

      <Modal open={showCur} title={cur?.title ?? ""} onClose={() => setShowCur(false)}>
        {cur && (
          <>
            <div className="lib-body">{cur.body}</div>
            <div className="modal-actions">
              <button
                className="ghost-pill sm"
                onClick={async () => {
                  flash((await copyText(cur.body)) ? "コピーしました" : "コピーできませんでした");
                }}
              >
                コピー
              </button>
              <button
                className="pill-btn sm danger-btn"
                onClick={() => {
                  onDelete(cur.id);
                  setShowCur(false);
                  flash("削除しました");
                }}
              >
                削除
              </button>
            </div>
          </>
        )}
      </Modal>
    </PageShell>
  );
}

/* ---------- プロジェクト ---------- */

function ProjectCard({
  p,
  i,
  chats,
  onNewChat,
  onOpenChat,
  onDelete,
}: {
  p: Project;
  i: number;
  chats: Chat[];
  onNewChat: (projectId: number) => void;
  onOpenChat: (id: number) => void;
  onDelete: (id: number) => void;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="card-item" style={{ "--i": i } as CSSProperties}>
      <div className="card-top">
        <span className="tile tone-violet">
          <I.FolderIcon size={18} />
        </span>
        <span className="meta">{chats.length}件</span>
      </div>
      <b>{p.name}</b>
      <small>{p.desc}</small>
      <div className={`collapse ${open ? "open" : ""} proj-collapse`}>
        <div className="inner">
          {chats.length === 0 ? (
            <p className="proj-empty">まだチャットがありません</p>
          ) : (
            <ul className="proj-chats">
              {chats.map((c) => (
                <li key={c.id}>
                  <button onClick={() => onOpenChat(c.id)}>{c.title}</button>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
      <div className="card-foot">
        <button className="ghost-pill sm" onClick={() => setOpen((o) => !o)}>
          {open ? "閉じる" : "チャット一覧"}
        </button>
        <div className="row-btns">
          <button className="ghost-pill sm" onClick={() => onNewChat(p.id)}>
            チャットを開始
          </button>
          <button className="icon-ghost" aria-label="プロジェクトを削除" title="削除" onClick={() => onDelete(p.id)}>
            <I.TrashIcon size={15} />
          </button>
        </div>
      </div>
    </div>
  );
}

function ProjectsPage({
  projects,
  chats,
  onCreate,
  onDelete,
  onNewChat,
  onOpenChat,
  flash,
}: {
  projects: Project[];
  chats: Chat[];
  onCreate: (name: string, desc: string) => void;
  onDelete: (id: number) => void;
  onNewChat: (projectId: number) => void;
  onOpenChat: (id: number) => void;
  flash: (t: string) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [desc, setDesc] = useState("");
  const create = () => {
    const n = name.trim();
    if (!n) return;
    onCreate(n, desc.trim());
    flash(`「${n}」を作成しました`);
    setName("");
    setDesc("");
    setCreating(false);
  };

  return (
    <PageShell
      title="プロジェクト"
      desc="テーマごとにチャットをまとめます"
      action={
        <button className="pill-btn sm" onClick={() => setCreating(true)}>
          <I.PlusIcon size={15} />
          <span>新規作成</span>
        </button>
      }
    >
      {projects.length === 0 ? (
        <p className="page-empty">プロジェクトはまだありません</p>
      ) : (
        <div className="card-grid">
          {projects.map((p, i) => (
            <ProjectCard
              key={p.id}
              p={p}
              i={i}
              chats={chats.filter((c) => c.projectId === p.id)}
              onNewChat={onNewChat}
              onOpenChat={onOpenChat}
              onDelete={(id) => {
                onDelete(id);
                flash("プロジェクトを削除しました");
              }}
            />
          ))}
        </div>
      )}

      <Modal open={creating} title="プロジェクトを作成" onClose={() => setCreating(false)}>
        <Field label="名前">
          <input value={name} onChange={(e) => setName(e.target.value)} placeholder="例：旅行の計画" maxLength={30} autoFocus />
        </Field>
        <Field label="説明（任意）">
          <input value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="例：来年の春の旅行について" maxLength={60} />
        </Field>
        <div className="modal-actions">
          <button className="ghost-pill sm" onClick={() => setCreating(false)}>
            キャンセル
          </button>
          <button className="pill-btn sm" disabled={!name.trim()} onClick={create}>
            作成する
          </button>
        </div>
      </Modal>
    </PageShell>
  );
}

/* ---------- Bot ---------- */

function BotsPage({ onStart }: { onStart: (botId: number) => void }) {
  return (
    <PageShell title="Bot" desc="目的に合わせた専用の Bot と話せます">
      <div className="card-grid">
        {BOTS.map((b, i) => (
          <div key={b.id} className="card-item" style={{ "--i": i } as CSSProperties}>
            <div className="card-top">
              <span className="tile tone-amber">
                <I.BotIcon size={18} />
              </span>
              <span className="tag">{b.tag}</span>
            </div>
            <b>{b.name}</b>
            <small>{b.desc}</small>
            <div className="card-foot">
              <span />
              <button className="ghost-pill sm" onClick={() => onStart(b.id)}>
                話しかける
              </button>
            </div>
          </div>
        ))}
      </div>
    </PageShell>
  );
}

/* ---------- プラン（表示のみ） ---------- */

function PlansPage({ plan, onPlan }: { plan: Plan; onPlan: (p: Plan) => void }) {
  return (
    <PageShell title="プラン" desc="この版では課金は接続していません。区分の表示だけ切り替えられます">
      <div className="card-grid">
        {PLANS.map((p, i) => {
          const current = p.id === plan;
          return (
            <div key={p.id} className={`card-item plan-card ${current ? "current" : ""}`} style={{ "--i": i } as CSSProperties}>
              <div className="card-top">
                <span className="plan-name">{p.name}</span>
                {current && <span className="tag on-tag">利用中</span>}
              </div>
              <div className="plan-price">
                <b>{p.price}</b>
                <small>{p.note}</small>
              </div>
              <ul className="plan-items">
                {p.items.map((t) => (
                  <li key={t}>
                    <I.CheckIcon size={14} />
                    <span>{t}</span>
                  </li>
                ))}
              </ul>
              <div className="card-foot">
                <span />
                <button className={`${current ? "ghost-pill" : "pill-btn"} sm`} disabled={current} onClick={() => onPlan(p.id)}>
                  {current ? "現在の区分" : "この区分にする"}
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </PageShell>
  );
}

/* ---------- 設定 ---------- */

function SettingsPage({
  settings,
  patch,
  flash,
  onClearHistory,
  onRedoSetup,
  quota,
}: {
  settings: Settings;
  quota: QuotaInfo | null;
  patch: (p: Partial<Settings>) => void;
  flash: (t: string) => void;
  onClearHistory: () => void;
  onRedoSetup: () => void;
}) {
  const [keyOpen, setKeyOpen] = useState(false);
  const [clearOpen, setClearOpen] = useState(false);
  const [newKey, setNewKey] = useState("");
  const [testing, setTesting] = useState(false);
  const [keyMsg, setKeyMsg] = useState("");
  const masked = settings.apiKey ? `${settings.apiKey.slice(0, 7)}…${settings.apiKey.slice(-4)}` : "";

  const saveKey = async () => {
    const k = newKey.trim();
    if (!k) return;
    setTesting(true);
    setKeyMsg("");
    try {
      await checkKey(k);
      patch({ apiKey: k, source: "own" });
      // 自分のキーをアカウントにも保存する（別の端末や文字起こしで使うため）
      void fetch("/api/groq-key", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ key: k }),
        credentials: "same-origin",
      }).catch(() => undefined);
      setKeyOpen(false);
      setNewKey("");
      flash("APIキーを保存しました");
    } catch (e) {
      setKeyMsg(e instanceof Error ? e.message : "接続できませんでした");
    } finally {
      setTesting(false);
    }
  };

  const toggleReply = async (v: boolean) => {
    if (v && typeof Notification !== "undefined" && Notification.permission === "default") {
      const r = await Notification.requestPermission();
      if (r !== "granted") flash("通知が許可されていません（ブラウザの設定で変更できます）");
    }
    patch({ notifyReply: v });
  };

  const toggleAuto = async (v: boolean) => {
    if (v && typeof Notification !== "undefined" && Notification.permission === "default") {
      const r = await Notification.requestPermission();
      if (r !== "granted") flash("通知が許可されていません（ブラウザの設定で変更できます）");
    }
    patch({ notifyAuto: v });
  };

  return (
    <PageShell title="設定" desc="表示・通知・データの設定を変更できます">
      <SetGroup title="プロフィール">
        <div className="set-row">
          <span className="row-text">
            <b>表示名</b>
          </span>
          <input className="row-input" value={settings.name} maxLength={20} placeholder="未設定" onChange={(e) => patch({ name: e.target.value })} />
        </div>
      </SetGroup>

      <SetGroup title="AI の利用先">
        <div className="src-pick">
          <button className={`src-card ${settings.source === "server" ? "on" : ""}`} onClick={() => patch({ source: "server" })}>
            <b>サーバー（無料枠）</b>
            <small>仙人アカウントで、1日5回まで使えます。APIキーは不要です。</small>
          </button>
          <button
            className={`src-card ${settings.source === "own" ? "on" : ""}`}
            onClick={() => {
              if (!settings.apiKey) setKeyOpen(true);
              else patch({ source: "own" });
            }}
          >
            <b>自分のAPIキー</b>
            <small>{settings.apiKey ? "Groqのキーを使います。回数の制限はありません。" : "キーの登録が必要です。登録すると制限なく使えます。"}</small>
          </button>
        </div>
        {settings.source === "server" && (
          <div className="src-meter">
            <QuotaMeter quota={quota} />
          </div>
        )}
      </SetGroup>
      <SetGroup title="接続">
        <SetRow label="Groq APIキー" desc={settings.apiKey ? `設定済み（${masked}）` : "未設定（連携アカウントの無料枠を使えます）"} onClick={() => setKeyOpen(true)} />
        <SetRow
          label="既定のモデル"
          desc={`${MODES[settings.mode].model}`}
          right={
            <div className="seg mini">
              {MODES.map((m, i) => (
                <button key={m.label} className={settings.mode === i ? "on" : ""} onClick={() => patch({ mode: i })}>
                  {m.label}
                </button>
              ))}
            </div>
          }
        />
        <SetRow label="初期設定をやり直す" desc="名前・APIキー・モデルを選び直せます" onClick={onRedoSetup} />
      </SetGroup>

      <SetGroup title="一般">
        <SetRow label="言語" value="日本語" />
        <SetRow label="テーマ" value="ダーク" />
      </SetGroup>

      <SetGroup title="回答と音声">
        <SetRow
          label="回答を読み上げる"
          desc="音声チャットで、回答を声で聞けます"
          right={<Switch label="回答を読み上げる" on={settings.speak} onChange={(v) => patch({ speak: v })} />}
        />
      </SetGroup>

      <SetGroup title="通知">
        <SetRow
          label="新しい返信の通知"
          desc="ほかのタブを見ているときに知らせます"
          right={<Switch label="新しい返信の通知" on={settings.notifyReply} onChange={toggleReply} />}
        />
        <SetRow
          label="自動化の結果の通知"
          right={<Switch label="自動化の結果の通知" on={settings.notifyAuto} onChange={toggleAuto} />}
        />
      </SetGroup>

      <SetGroup title="データ">
        <SetRow
          label="チャット履歴を保存"
          desc="オフにすると、新しい会話は履歴に残りません"
          right={<Switch label="チャット履歴を保存" on={settings.saveHistory} onChange={(v) => patch({ saveHistory: v })} />}
        />
        <SetRow label="すべての履歴を削除" danger onClick={() => setClearOpen(true)} />
      </SetGroup>

      <Modal open={keyOpen} title="APIキーを変更" onClose={() => setKeyOpen(false)}>
        <Field label="新しいAPIキー">
          <input type="password" value={newKey} onChange={(e) => setNewKey(e.target.value)} placeholder="gsk_..." autoComplete="off" autoFocus />
        </Field>
        {keyMsg && <p className="setup-err">{keyMsg}</p>}
        <div className="modal-actions">
          <button className="ghost-pill sm" onClick={() => setKeyOpen(false)}>
            キャンセル
          </button>
          <button className="pill-btn sm" disabled={!newKey.trim() || testing} onClick={saveKey}>
            {testing ? "確認中…" : "接続テストして保存"}
          </button>
        </div>
      </Modal>

      <Modal open={clearOpen} title="すべての履歴を削除しますか？" onClose={() => setClearOpen(false)}>
        <p className="modal-text">チャットの履歴がすべて消えます。プロジェクトやライブラリは残ります。</p>
        <div className="modal-actions">
          <button className="ghost-pill sm" onClick={() => setClearOpen(false)}>
            キャンセル
          </button>
          <button
            className="pill-btn sm danger-btn"
            onClick={() => {
              setClearOpen(false);
              onClearHistory();
              flash("履歴を削除しました");
            }}
          >
            削除する
          </button>
        </div>
      </Modal>
    </PageShell>
  );
}

/* ---------- 使用状況 ---------- */

function UsagePage({ usage, chatCount, quota }: { usage: Usage; chatCount: number; quota: QuotaInfo | null }) {
  return (
    <PageShell title="使用状況" desc={`${usage.month} の利用量`}>
      <QuotaMeter quota={quota} />
      <div className="stat-grid">
        {[
          [String(usage.sent), "送った質問"],
          [`${Math.round(usage.voiceSec / 60)}分`, "音声チャット"],
          [String(usage.images), "画像の添付"],
          [String(chatCount), "チャット数"],
        ].map(([n, l]) => (
          <div key={l} className="stat">
            <b>{n}</b>
            <small>{l}</small>
          </div>
        ))}
      </div>
      <p className="usage-note">Groq 側の利用量の上限は、Groq のコンソールで確認できます。</p>
    </PageShell>
  );
}

/* ---------- ヘルプ ---------- */

function HelpPage() {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <PageShell title="ヘルプ" desc="よくある質問">
      <div className="set-card">
        {FAQ.map((f, i) => (
          <div key={f.q} className="faq">
            <button className="set-row faq-q" aria-expanded={open === i} onClick={() => setOpen(open === i ? null : i)}>
              <span className="row-text">
                <b>{f.q}</b>
              </span>
              <I.ChevronDownIcon size={15} className={`row-chev chev ${open === i ? "rot" : ""}`} />
            </button>
            <div className={`collapse ${open === i ? "open" : ""}`}>
              <div className="inner">
                <p className="faq-a">{f.a}</p>
              </div>
            </div>
          </div>
        ))}
      </div>
    </PageShell>
  );
}

type PagesProps = {
  view: Exclude<View, "chat">;
  quota: QuotaInfo | null;
  data: Data;
  settings: Settings;
  patch: (p: Partial<Settings>) => void;
  setAutomations: (f: (xs: Automation[]) => Automation[]) => void;
  onRunAutomation: (a: Automation) => void;
  onCreateProject: (name: string, desc: string) => void;
  onDeleteProject: (id: number) => void;
  onNewChat: (projectId?: number | null, botId?: number | null) => void;
  onOpenChat: (id: number) => void;
  onDeleteLibrary: (id: number) => void;
  onClearHistory: () => void;
  onRedoSetup: () => void;
  onPlan: (p: Plan) => void;
  flash: (t: string) => void;
};

function Pages(p: PagesProps) {
  switch (p.view) {
    case "automation":
      return <AutomationPage automations={p.data.automations} setAutomations={p.setAutomations} onRun={p.onRunAutomation} flash={p.flash} />;
    case "library":
      return <LibraryPage library={p.data.library} onDelete={p.onDeleteLibrary} flash={p.flash} />;
    case "projects":
      return (
        <ProjectsPage
          projects={p.data.projects}
          chats={p.data.chats}
          onCreate={p.onCreateProject}
          onDelete={p.onDeleteProject}
          onNewChat={(pid) => p.onNewChat(pid)}
          onOpenChat={p.onOpenChat}
          flash={p.flash}
        />
      );
    case "bots":
      return <BotsPage onStart={(id) => p.onNewChat(null, id)} />;
    case "plans":
      return <PlansPage plan={p.settings.plan} onPlan={p.onPlan} />;
    case "settings":
      return (
        <SettingsPage
          settings={p.settings}
          quota={p.quota}
          patch={p.patch}
          flash={p.flash}
          onClearHistory={p.onClearHistory}
          onRedoSetup={p.onRedoSetup}
        />
      );
    case "usage":
      return <UsagePage usage={p.data.usage} chatCount={p.data.chats.length} quota={p.quota} />;
    case "help":
      return <HelpPage />;
    case "code":
      return <CodePage route={routeOf(p.settings)} model={MODES[p.settings.mode].model} flash={p.flash} />;
  }
}

/* ==========================================================
   アプリ本体
   ========================================================== */

/** 会話の内容から、AI に付けてもらうタイトルを決めて保存する */
async function autoTitle(
  route: Route,
  chatId: number,
  userText: string,
  replyText: string,
  setTitle: (id: number, title: string, titled: boolean) => void,
) {
  const fallback = userText.replace(/\s+/g, " ").trim().slice(0, 16) || NEW_TITLE;
  try {
    const t = await makeTitle(route, MODES[0].model, userText, replyText);
    setTitle(chatId, t || fallback, true);
  } catch {
    setTitle(chatId, fallback, true);
  }
}

/* 今日の利用量（残り回数のメーター） */
function QuotaMeter({ quota }: { quota: QuotaInfo | null }) {
  if (!quota) return <p className="meter-note">仙人アカウントに連携すると、今日の利用量を確認できます。</p>;
  if (quota.ownKey) {
    return (
      <div className="meter-card">
        <div className="meter-top">
          <b>自分のAPIキー</b>
          <span>制限なし</span>
        </div>
        <div className="meter">
          <span style={{ width: "100%" }} className="ok" />
        </div>
        <small>自分のGroq APIキーを使うと、回数の制限はありません。</small>
      </div>
    );
  }
  const left = Math.max(0, quota.limit - quota.used);
  const pct = Math.min(100, Math.round((quota.used / quota.limit) * 100));
  const tone = left === 0 ? "full" : pct >= 60 ? "warn" : "ok";
  return (
    <div className="meter-card">
      <div className="meter-top">
        <b>今日のサーバー利用</b>
        <span>
          残り {left} / {quota.limit} 回
        </span>
      </div>
      <div className="meter">
        <span style={{ width: `${pct}%` }} className={tone} />
      </div>
      <small>
        {left === 0
          ? "今日の無料回数を使い切りました。毎日0:00（日本時間）に戻ります。自分のAPIキーを使うと続けられます。"
          : "毎日0:00（日本時間）にリセットされます。"}
      </small>
    </div>
  );
}

/* アカウントの確認（名前・メール・ポイント・今日の利用回数） */
type MeInfo = { name?: string; email?: string; email_verified?: boolean; points?: number };
type QuotaInfo = { used: number; limit: number; ownKey: boolean };

function InfoRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="info-row">
      <span>{label}</span>
      <b>{value}</b>
    </div>
  );
}

function AccountModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [info, setInfo] = useState<MeInfo | null>(null);
  const [quota, setQuota] = useState<QuotaInfo | null>(null);
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState("");

  const load = () => {
    setLoading(true);
    setErr("");
    fetch("/api/me", { credentials: "same-origin" })
      .then(async (r) => {
        const j = await r.json().catch(() => null);
        if (!r.ok || !j?.ok) throw new Error("アカウント情報を取得できませんでした");
        setInfo(j.user);
        setQuota(j.quota ?? null);
      })
      .catch((e) => setErr(e instanceof Error ? e.message : "取得できませんでした"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    if (open) load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  return (
    <Modal open={open} title="アカウント" onClose={onClose}>
      {loading && <p className="modal-text">読み込んでいます…</p>}
      {err && <p className="setup-err">{err}</p>}
      {info && (
        <div className="acct-detail">
          <InfoRow label="名前" value={info.name || "未設定"} />
          <InfoRow
            label="メール"
            value={info.email ? `${info.email}${info.email_verified ? "（確認済み）" : "（未確認）"}` : "—"}
          />
          <InfoRow label="ポイント" value={info.points !== undefined ? `${info.points.toLocaleString()} pt` : "—"} />
          <QuotaMeter quota={quota} />
        </div>
      )}
      <div className="modal-actions">
        <button className="ghost-pill sm" onClick={load} disabled={loading}>
          更新
        </button>
        <button className="pill-btn sm" onClick={onClose}>
          閉じる
        </button>
      </div>
    </Modal>
  );
}

/* 仙人アカウントのログイン状態（null は確認中） */
type AccountState = { loggedIn: boolean; name: string } | null;

const LOGIN_ERRORS: Record<string, string> = {
  state_mismatch: "ログインの確認に失敗しました。もう一度お試しください",
  access_denied: "ログインがキャンセルされました",
};

/* 設定の内容を、仙人アカウント側（Turso）にも保存する */
async function saveToAccount(s: Settings) {
  const json = { "Content-Type": "application/json" };
  try {
    await fetch("/api/settings", {
      method: "PUT",
      headers: json,
      body: JSON.stringify({
        name: s.name,
        mode: s.mode,
        speak: s.speak,
        notifyReply: s.notifyReply,
        notifyAuto: s.notifyAuto,
        saveHistory: s.saveHistory,
        plan: s.plan,
        source: s.source,
      }),
    });
    if (s.apiKey) {
      await fetch("/api/groq-key", { method: "PUT", headers: json, body: JSON.stringify({ key: s.apiKey }) });
    }
  } catch {
    /* 通信に失敗しても、この端末では使い続けられる */
  }
}

export default function App() {
  const [settings, setSettings] = useState<Settings>(loadSettings);
  const [data, setData] = useState<Data>(loadData);
  const [splash, setSplash] = useState(true);
  const [activeId, setActiveId] = useState(0);
  const [pendingProject, setPendingProject] = useState<number | null>(null);
  const [pendingBot, setPendingBot] = useState<number | null>(null);
  const [view, setView] = useState<View>("chat");
  const [runningId, setRunningId] = useState<number | null>(null);
  const [replyTo, setReplyTo] = useState<ReplyRef | null>(null);
  const [tip, setTip] = useState<Tip | null>(null);
  const [sideOpen, setSideOpen] = useState(() => {
    const p = new URLSearchParams(window.location.search).get("side");
    return p === "1" || (p === null && isDesktop());
  });
  const [voiceOpen, setVoiceOpen] = useState(() => new URLSearchParams(window.location.search).get("tab") === "voice");
  const [dragging, setDragging] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [focusId, setFocusId] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [renamingId, setRenamingId] = useState<number | null>(null);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [lightbox, setLightbox] = useState<Att | null>(null);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [toast, setToast] = useState<{ t: string; k: number } | null>(null);
  const online = useOnline();
  const offlineBar = usePresence(!online, 320);
  const [retryNote, setRetryNote] = useState(false);
  const [loginState, setLoginState] = useState<AccountState>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const [quota, setQuota] = useState<QuotaInfo | null>(null);

  const shellRef = useRef<HTMLDivElement>(null);
  const toastTimer = useRef<number | null>(null);
  const gesture = useRef<{ x0: number; y0: number; p0: number; decided: boolean; active: boolean; p: number } | null>(null);
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const wheelAt = useRef(0);
  const saveTimer = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const runningRef = useRef<number | null>(null);
  const settingsRef = useRef(settings);
  const dataRef = useRef(data);
  const latest = useRef<{ runAutomation: (a: Automation, today: string) => void } | null>(null);
  const loginRef = useRef<AccountState>(null);

  settingsRef.current = settings;
  dataRef.current = data;
  loginRef.current = loginState;

  // 確認中は何も出さない。未ログインなら、新規登録（初期設定）から始める
  const needSetup = loginState !== null && (!settings.onboarded || !loginState.loggedIn);
  // APIキーがあるか、仙人アカウントで連携していれば使える
  const hasKey = !!settings.apiKey || !!loginState?.loggedIn;

  /* 表示に使う「いま開いているチャット」（まだ送っていない新しいチャットは仮の箱で持つ） */
  const active: Chat =
    data.chats.find((c) => c.id === activeId) ?? {
      id: 0,
      title: NEW_TITLE,
      messages: [],
      projectId: pendingProject,
      botId: pendingBot,
      titled: false,
      updated: 0,
    };
  const account: Account = { name: settings.name, connected: !!loginState?.loggedIn, plan: settings.plan };

  /* ---- 保存 ---- */
  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  useEffect(() => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => saveData(data, settings.saveHistory), 300);
  }, [data, settings.saveHistory]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      if (!isDesktop()) setSideOpen(false);
      setVoiceOpen(false);
      setSearchOpen(false);
      setQuery("");
      setRenamingId(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const flash = (t: string) => {
    setToast({ t, k: Date.now() });
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    toastTimer.current = window.setTimeout(() => setToast(null), 1600);
  };

  /* 仙人アカウントのログイン状態を確かめる。ログインに失敗して戻ってきた場合は、理由を出す */
  useEffect(() => {
    const err = new URLSearchParams(window.location.search).get("login_error");
    if (err) window.history.replaceState(null, "", "/");
    fetch("/api/me", { credentials: "same-origin" })
      .then(async (r) => {
        if (!r.ok) return null;
        const j = await r.json();
        if (j?.quota) setQuota(j.quota);
        return j?.user ? { loggedIn: true, name: String(j.user.name ?? "") } : null;
      })
      .catch(() => null)
      .then((a) => setLoginState(a ?? { loggedIn: false, name: "" }));
    if (err) window.setTimeout(() => flash(LOGIN_ERRORS[err] ?? "ログインできませんでした"), 300);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* 今日の利用量を取り直す（メーターの表示用） */
  const refreshQuota = () =>
    fetch("/api/me", { credentials: "same-origin" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (j?.quota) setQuota(j.quota);
      })
      .catch(() => undefined);

  const patchSettings = (p: Partial<Settings>) => setSettings((s) => ({ ...s, ...p }));
  const openSetup = () => patchSettings({ onboarded: false });

  /* ---- スワイプ：スマホは画面のどこからでも、PCはサイドバー上で ---- */
  const setP = (p: number) => shellRef.current?.style.setProperty("--p", String(p));

  const onTouchStart = (e: TouchEvent) => {
    if (isDesktop()) {
      const tg = e.target as HTMLElement;
      if (!tg.closest?.(".sidebar") || tg.closest?.("input, textarea")) return;
      const t = e.touches[0];
      swipe.current = { x: t.clientX, y: t.clientY };
      return;
    }
    if (voiceOpen) return;
    const target = e.target as HTMLElement;
    if (target.closest?.("textarea, input, pre, .code, .pop, .modal")) return;
    const t = e.touches[0];
    gesture.current = { x0: t.clientX, y0: t.clientY, p0: sideOpen ? 1 : 0, decided: false, active: false, p: sideOpen ? 1 : 0 };
  };

  const onTouchMove = (e: TouchEvent) => {
    const g = gesture.current;
    if (!g) return;
    const t = e.touches[0];
    const dx = t.clientX - g.x0;
    const dy = t.clientY - g.y0;
    if (!g.decided) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      g.decided = true;
      const horizontal = Math.abs(dx) > Math.abs(dy);
      const correctDir = sideOpen ? dx < 0 : dx > 0;
      if (!horizontal || !correctDir) {
        gesture.current = null;
        return;
      }
      g.active = true;
      setDragging(true);
    }
    if (!g.active) return;
    const w = document.querySelector<HTMLElement>(".sidebar")?.offsetWidth || 316;
    g.p = Math.min(1, Math.max(0, g.p0 + dx / w));
    setP(g.p);
  };

  const onTouchEnd = (e: TouchEvent) => {
    if (isDesktop()) {
      const s = swipe.current;
      swipe.current = null;
      if (!s) return;
      const last = e.changedTouches[0];
      const dx = last.clientX - s.x;
      const dy = last.clientY - s.y;
      if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.4) setSideOpen(dx > 0);
      return;
    }
    const g = gesture.current;
    gesture.current = null;
    if (!g || !g.active) return;
    const last = e.changedTouches[0];
    const dx = last.clientX - g.x0;
    const flick = Math.abs(dx) > 40 && (dx > 0) !== sideOpen;
    const open = flick ? !sideOpen : g.p > 0.4;
    setDragging(false);
    shellRef.current?.style.removeProperty("--p");
    setSideOpen(open);
  };

  /* PCでトラックパッドの横スワイプでも開閉する（サイドバー上で） */
  const onWheel = (e: RWheelEvent<HTMLDivElement>) => {
    if (!isDesktop()) return;
    if (!(e.target as HTMLElement).closest(".sidebar")) return;
    if (Math.abs(e.deltaX) < 24 || Math.abs(e.deltaX) < Math.abs(e.deltaY)) return;
    const now = Date.now();
    if (now - wheelAt.current < 700) return;
    wheelAt.current = now;
    setSideOpen(e.deltaX < 0);
  };

  /* ---- チャットの書き換え（すべて最新の状態に対して行う） ---- */
  const patchChat = (id: number, f: (c: Chat) => Chat) =>
    setData((d) => ({ ...d, chats: d.chats.map((c) => (c.id === id ? f(c) : c)) }));

  const patchMsg = (chatId: number, msgId: number, p: Partial<Msg>) =>
    patchChat(chatId, (c) => ({ ...c, messages: c.messages.map((m) => (m.id === msgId ? { ...m, ...p } : m)) }));

  const setTitle = (id: number, title: string, titled: boolean) => patchChat(id, (c) => (c.titled && !titled ? c : { ...c, title, titled }));

  const systemFor = (botId?: number | null) => BOTS.find((b) => b.id === botId)?.prompt ?? DEFAULT_SYSTEM;

  /* 返答を作って、メッセージへ少しずつ流し込む */
  const runReply = async (
    chatId: number,
    history: Msg[],
    assistantId: number,
    system: string,
    opts: { retitle?: boolean; notice?: "reply" | "auto" } = {},
  ) => {
    const s = settingsRef.current;
    const mode = MODES[s.mode] ?? MODES[0];
    const { messages, hasImage } = toApiMessages(system, history);
    // 画像があるときは、画像を読めるモデルを使う（そのときは思考表示なし）
    const model = hasImage ? VISION_MODEL : mode.model;
    const reasoning = !hasImage && mode.reasoning;
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    runningRef.current = chatId;
    setRunningId(chatId);
    const started = Date.now();
    let text = "";
    let thought = "";
    let failed = false;

    try {
      await streamChat({
        route: routeOf(s),
        model,
        messages,
        reasoning,
        signal: ctrl.signal,
        onText: (t) => {
          text += t;
          patchMsg(chatId, assistantId, { text });
        },
        onReasoning: (t) => {
          thought += t;
          patchMsg(chatId, assistantId, { reasoning: thought });
        },
      });
    } catch (e) {
      const aborted = e instanceof DOMException && e.name === "AbortError";
      if (!aborted) {
        failed = true;
        text = `⚠ ${e instanceof Error ? e.message : "返答を作れませんでした"}`;
      }
    }

    abortRef.current = null;
    runningRef.current = null;
    setRunningId(null);

    const seconds = Math.max(1, Math.round((Date.now() - started) / 1000));
    const finalText = text || (ctrl.signal.aborted ? "（停止しました）" : "（返答がありませんでした）");
    patchMsg(chatId, assistantId, {
      text: finalText,
      streaming: false,
      seconds,
      error: failed,
      reasoning: thought || undefined,
    });

    if (!failed && opts.retitle) {
      const chat = dataRef.current.chats.find((c) => c.id === chatId);
      const userText = [...history].reverse().find((x) => x.role === "user")?.text ?? "";
      if (chat && !chat.titled && userText) {
        setTitle(chatId, userText.slice(0, 16), false);
        await autoTitle(routeOf(s), chatId, userText, finalText, setTitle);
      }
    }

    void refreshQuota();
    if (!failed && opts.notice === "reply" && s.notifyReply && document.hidden) {
      notify("返信が届きました", finalText.slice(0, 60));
    }
    if (!failed && opts.notice === "auto" && s.notifyAuto) {
      notify("自動化の結果ができました", finalText.slice(0, 60));
    }
  };

  const newChat = (projectId: number | null = null, botId: number | null = null) => {
    setActiveId(0);
    setPendingProject(projectId);
    setPendingBot(botId);
    setView("chat");
    setEditingId(null);
    setFocusId(null);
    setReplyTo(null);
  };

  const send = (text: string, atts?: Att[], reply?: ReplyRef) => {
    if (!settingsRef.current.apiKey && !loginRef.current?.loggedIn) {
      openSetup();
      return;
    }
    if (runningRef.current !== null) return;
    const now = Date.now();
    const userMsg: Msg = { id: now, role: "user", text, atts, reply };
    const asstId = now + 1;
    const asst: Msg = { id: asstId, role: "assistant", text: "", streaming: true };
    const imgs = (atts ?? []).filter((a) => a.kind === "image").length;
    const isNew = active.id === 0 || !data.chats.some((c) => c.id === active.id);
    const chatId = isNew ? now : active.id;

    if (isNew) {
      const chat: Chat = {
        id: now,
        title: NEW_TITLE,
        messages: [userMsg, asst],
        projectId: pendingProject,
        botId: pendingBot,
        titled: false,
        updated: now,
      };
      setData((d) => ({ ...d, chats: [chat, ...d.chats], usage: bump(d.usage, 1, imgs) }));
      setActiveId(now);
      setPendingProject(null);
      setPendingBot(null);
    } else {
      setData((d) => ({
        ...d,
        chats: d.chats.map((c) => (c.id === chatId ? { ...c, messages: [...c.messages, userMsg, asst], updated: now } : c)),
        usage: bump(d.usage, 1, imgs),
      }));
    }
    setFocusId(null);
    const prev = isNew ? [] : active.messages;
    void runReply(chatId, [...prev, userMsg], asstId, systemFor(active.botId), { retitle: !active.titled, notice: "reply" });
  };

  const saveEdit = (msgId: number, text: string) => {
    if (!text || runningRef.current !== null) return;
    const idx = active.messages.findIndex((m) => m.id === msgId);
    if (idx < 0) return;
    const kept = [...active.messages.slice(0, idx), { ...active.messages[idx], text }];
    const asstId = Date.now() + 1;
    setEditingId(null);
    setData((d) => ({
      ...d,
      chats: d.chats.map((c) => (c.id === active.id ? { ...c, messages: [...kept, { id: asstId, role: "assistant", text: "", streaming: true }] } : c)),
      usage: bump(d.usage, 1, 0),
    }));
    void runReply(active.id, kept, asstId, systemFor(active.botId), { notice: "reply" });
  };

  const regen = (assistantId: number) => {
    if (runningRef.current !== null) return;
    const idx = active.messages.findIndex((m) => m.id === assistantId);
    if (idx < 0) return;
    const history = active.messages.slice(0, idx);
    setData((d) => ({
      ...d,
      chats: d.chats.map((c) =>
        c.id === active.id
          ? {
              ...c,
              messages: c.messages.map((m) =>
                m.id === assistantId ? { ...m, text: "", streaming: true, error: false, seconds: undefined, reasoning: undefined } : m,
              ),
            }
          : c,
      ),
    }));
    flash("再生成しています");
    void runReply(active.id, history, assistantId, systemFor(active.botId), { notice: "reply" });
  };

  const stop = () => abortRef.current?.abort();

  const copy = async (t: string) => {
    const ok = await copyText(t);
    flash(ok ? "コピーしました" : "コピーできませんでした");
  };

  const share = async (t: string) => {
    if (navigator.share) {
      try {
        await navigator.share({ text: t });
      } catch {
        /* 共有をキャンセルした */
      }
      return;
    }
    const ok = await copyText(t);
    flash(ok ? "共有用にコピーしました" : "共有できませんでした");
  };

  const removeMsg = (id: number) => {
    setData((d) => ({ ...d, chats: d.chats.map((c) => (c.id === active.id ? { ...c, messages: c.messages.filter((m) => m.id !== id) } : c)) }));
    flash("削除しました");
  };

  const toLibrary = (text: string) => {
    const kind = text.includes("```") ? "コード" : "文書";
    const title =
      (text.replace(/```[\s\S]*?```/g, "").split("\n").find((l) => l.trim()) ?? "無題")
        .replace(/[#*`]/g, "")
        .trim()
        .slice(0, 24) || "無題";
    setData((d) => ({ ...d, library: [{ id: Date.now(), kind, title, body: text, date: shortDate() }, ...d.library] }));
    flash("ライブラリに保存しました");
  };

  /* ---- 最近のチャットの「…」メニューの操作 ---- */
  const renameChat = (id: number, title: string | null) => {
    if (title !== null && title.trim()) {
      const t = title.trim();
      patchChat(id, (c) => ({ ...c, title: t, titled: true }));
    }
    setRenamingId(null);
  };

  const moveChat = (id: number, projectId: number | null) => {
    patchChat(id, (c) => ({ ...c, projectId }));
    const name = projectId === null ? null : data.projects.find((p) => p.id === projectId)?.name;
    flash(name ? `「${name}」に移動しました` : "プロジェクトから外しました");
  };

  const deleteChat = (id: number) => {
    setData((d) => ({ ...d, chats: d.chats.filter((c) => c.id !== id) }));
    if (activeId === id) setActiveId(0);
    setRenamingId(null);
    flash("削除しました");
  };

  /* ---- 自動化（開いている間、設定時刻に実行） ---- */
  const runAutomation = (a: Automation, today: string) => {
    if (runningRef.current !== null) return;
    const id = Date.now();
    const user: Msg = { id, role: "user", text: a.prompt };
    const asst: Msg = { id: id + 1, role: "assistant", text: "", streaming: true };
    setData((d) => ({
      ...d,
      chats: [{ id, title: NEW_TITLE, messages: [user, asst], titled: false, updated: id, projectId: null }, ...d.chats],
      automations: d.automations.map((x) => (x.id === a.id ? { ...x, lastDay: today } : x)),
    }));
    void runReply(id, [user], asst.id, DEFAULT_SYSTEM, { retitle: true, notice: "auto" });
  };
  latest.current = { runAutomation };

  useEffect(() => {
    const tick = () => {
      const s = settingsRef.current;
      if (!s.apiKey || runningRef.current !== null) return;
      const now = new Date();
      const day = now.getDay();
      const hm = `${pad(now.getHours())}:${pad(now.getMinutes())}`;
      const today = ymd(now);
      const due = dataRef.current.automations.find(
        (a) =>
          a.on &&
          a.time === hm &&
          a.lastDay !== today &&
          (a.freq === "毎日" || (a.freq === "平日" && day >= 1 && day <= 5) || (a.freq === "毎週金曜" && day === 5)),
      );
      if (due) latest.current?.runAutomation(due, today);
    };
    tick();
    const t = window.setInterval(tick, 20000);
    return () => window.clearInterval(t);
  }, []);

  /* ---- 音声チャットの会話を、一つのチャットとして残す ---- */
  const saveVoiceChat = (msgs: Msg[]) => {
    const real = msgs.filter((m) => !m.streaming && m.text && !m.error);
    if (real.length === 0) return;
    const id = Date.now();
    setData((d) => ({
      ...d,
      chats: [{ id, title: NEW_TITLE, messages: real, titled: false, updated: id, projectId: null }, ...d.chats],
    }));
    const u = real.find((m) => m.role === "user")?.text ?? "";
    const r = real.find((m) => m.role === "assistant")?.text ?? "";
    if (u) {
      setTitle(id, u.slice(0, 16), false);
      void autoTitle(routeOf(settingsRef.current), id, u, r, setTitle);
    }
  };

  const askVoice = async (history: Msg[], onText: (t: string) => void, signal: AbortSignal) => {
    const s = settingsRef.current;
    const mode = MODES[s.mode] ?? MODES[0];
    // 音声は速さを優先するため、思考モデルのときは軽いモデルで答える
    const model = mode.reasoning ? MODES[0].model : mode.model;
    const { messages } = toApiMessages(
      "あなたは音声で会話するアシスタントです。話し言葉で、短く分かりやすく答えてください。記号やコードは読み上げにくいので使わないでください。",
      history,
    );
    let text = "";
    await streamChat({
      route: routeOf(s),
      model,
      messages,
      signal,
      onText: (t) => {
        text += t;
        onText(text);
      },
      onReasoning: () => {},
    });
    setData((d) => ({ ...d, usage: bump(d.usage, 1, 0) }));
    return text;
  };

  const handlers: Handlers = {
    source: settings.source,
    onSend: (t, atts) => {
      send(t, atts, replyTo ?? undefined);
      setReplyTo(null);
    },
    onStop: stop,
    onVoice: () => setVoiceOpen(true),
    onMenu: (m, x, y) => {
      setMenu({ msg: m, x, y });
      setMenuOpen(true);
    },
    onSaveEdit: saveEdit,
    onCancelEdit: () => setEditingId(null),
    onCopy: copy,
    onShare: share,
    onRegen: regen,
    onMode: (i) => patchSettings({ mode: i }),
    onNotice: flash,
    onNeedKey: openSetup,
    replyTo,
    onClearReply: () => setReplyTo(null),
  };

  const menuItems: MenuItem[] = menu
    ? menu.msg.role === "user"
      ? [
          { label: "返信", Icon: I.ReplyIcon, fn: () => setReplyTo({ id: menu.msg.id, role: menu.msg.role, text: menu.msg.text.slice(0, 160) }) },
          { label: "編集", Icon: I.EditIcon, fn: () => setEditingId(menu.msg.id) },
          { label: "コピー", Icon: I.CopyIcon, fn: () => copy(menu.msg.text) },
          { label: "削除", Icon: I.TrashIcon, fn: () => removeMsg(menu.msg.id), danger: true },
        ]
      : [
          { label: "返信", Icon: I.ReplyIcon, fn: () => setReplyTo({ id: menu.msg.id, role: menu.msg.role, text: menu.msg.text.slice(0, 160) }) },
          { label: "コピー", Icon: I.CopyIcon, fn: () => copy(menu.msg.text) },
          { label: "共有", Icon: I.ShareIcon, fn: () => share(menu.msg.text) },
          { label: "再生成", Icon: I.RefreshIcon, fn: () => regen(menu.msg.id) },
          { label: "ライブラリに保存", Icon: I.LibraryIcon, fn: () => toLibrary(menu.msg.text) },
          { label: "削除", Icon: I.TrashIcon, fn: () => removeMsg(menu.msg.id), danger: true },
        ]
    : [];

  const preview = (a: Att) => setLightbox(a);

  /* 文字を選ぶと、近くに「返信」が出る */
  useEffect(() => {
    const onSel = () => {
      const sel = window.getSelection();
      const an = sel?.anchorNode;
      const el = an instanceof Element ? an : an?.parentElement;
      const mEl = el?.closest<HTMLElement>("[data-mid]");
      const text = sel?.toString().trim() ?? "";
      const focusedField = document.activeElement?.matches("textarea, input");
      if (!sel || sel.isCollapsed || !text || !mEl || !mEl.closest(".messages") || focusedField) {
        setTip(null);
        return;
      }
      const rect = sel.getRangeAt(0).getBoundingClientRect();
      setTip({
        text: text.slice(0, 160),
        id: Number(mEl.dataset.mid),
        role: mEl.classList.contains("user") ? "user" : "assistant",
        x: rect.left + rect.width / 2,
        y: rect.top,
      });
    };
    // スクロールしたら位置がずれるので消す
    const onScroll = () => setTip(null);
    document.addEventListener("selectionchange", onSel);
    document.addEventListener("scroll", onScroll, true);
    return () => {
      document.removeEventListener("selectionchange", onSel);
      document.removeEventListener("scroll", onScroll, true);
    };
  }, []);

  const openResult = (chatId: number, msgId: number | null) => {
    setActiveId(chatId);
    setView("chat");
    setFocusId(msgId);
    setEditingId(null);
    setSearchOpen(false);
    setQuery("");
    if (!isDesktop()) setSideOpen(false);
  };

  const toggleSearch = () => {
    if (!searchOpen && isDesktop()) setSideOpen(true);
    setSearchOpen((s) => !s);
    setQuery("");
  };

  const logout = async () => {
    setLogoutOpen(false);
    await fetch("/auth/logout", { method: "POST" }).catch(() => undefined);
    setLoginState({ loggedIn: false, name: "" });
    patchSettings({ apiKey: "", onboarded: false });
    flash("ログアウトしました");
  };

  const clearHistory = () => {
    setData((d) => ({ ...d, chats: [] }));
    setActiveId(0);
  };

  const sorted = [...data.chats].sort((a, b) => b.updated - a.updated);

  return (
    <PreviewCtx.Provider value={preview}>
      {splash && <Splash onDone={() => setSplash(false)} />}
      {!splash && needSetup && (
        <Setup
          initial={settings}
          loggedIn={!!loginState?.loggedIn}
          accountName={loginState?.name ?? ""}
          onFinish={(s) => {
            setSettings(s);
            void saveToAccount(s);
            flash("準備できました");
          }}
        />
      )}

      <div
        ref={shellRef}
        className={`shell ${sideOpen ? "side-open" : ""} ${dragging ? "dragging" : ""}`}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
        onWheel={onWheel}
      >
        <Sidebar
          open={sideOpen}
          searchOpen={searchOpen}
          onToggleSearch={toggleSearch}
          query={query}
          onQuery={setQuery}
          chats={sorted}
          activeId={active.id}
          onSelectChat={(id) => {
            setActiveId(id);
            setView("chat");
            setFocusId(null);
            setEditingId(null);
            setRenamingId(null);
            if (!isDesktop()) setSideOpen(false);
          }}
          onOpenResult={openResult}
          onToggle={() => setSideOpen((o) => !o)}
          onNew={() => {
            newChat();
            if (!isDesktop()) setSideOpen(false);
          }}
          view={view}
          onView={(v) => {
            setView(v);
            if (!isDesktop()) setSideOpen(false);
          }}
          projects={data.projects}
          renamingId={renamingId}
          onStartRename={(id) => setRenamingId(id)}
          onRename={renameChat}
          onMoveChat={moveChat}
          onDeleteChat={deleteChat}
          account={account}
          onLogout={() => setLogoutOpen(true)}
          onOpenAccount={() => setAccountOpen(true)}
        />
        <div className="scrim" onClick={() => setSideOpen(false)} aria-hidden="true" />

        <main className="panel" aria-hidden={voiceOpen}>
          <header className="topbar">
            <button className="circle-btn menu-btn" onClick={() => setSideOpen((o) => !o)} aria-label="サイドバーを開閉">
              <I.MenuIcon size={19} />
            </button>
            <div className="title" key={view === "chat" ? active.title : view}>
              {view === "chat" ? active.title : VIEW_TITLE[view]}
            </div>
            <button className="circle-btn" onClick={() => newChat()} aria-label="新しいチャット">
              <I.ComposeIcon size={18} />
            </button>
          </header>

          {view === "chat" ? (
            <ChatScreen
              chat={active}
              busy={runningId === active.id}
              editingId={editingId}
              focusId={focusId}
              offline={!online}
              hasKey={hasKey}
              name={settings.name}
              mode={settings.mode}
              h={handlers}
              onVoice={() => setVoiceOpen(true)}
            />
          ) : (
            <Pages
              view={view}
              quota={quota}
              data={data}
              settings={settings}
              patch={patchSettings}
              setAutomations={(f) => setData((d) => ({ ...d, automations: f(d.automations) }))}
              onRunAutomation={(a) => runAutomation(a, ymd(new Date()))}
              onCreateProject={(name, desc) =>
                setData((d) => ({
                  ...d,
                  projects: [...d.projects, { id: Date.now(), name, desc: desc || "チャットを整理するプロジェクト" }],
                }))
              }
              onDeleteProject={(id) =>
                setData((d) => ({
                  ...d,
                  projects: d.projects.filter((p) => p.id !== id),
                  chats: d.chats.map((c) => (c.projectId === id ? { ...c, projectId: null } : c)),
                }))
              }
              onNewChat={(pid, bid) => newChat(pid ?? null, bid ?? null)}
              onOpenChat={(id) => {
                setActiveId(id);
                setView("chat");
                setFocusId(null);
                setEditingId(null);
              }}
              onDeleteLibrary={(id) => setData((d) => ({ ...d, library: d.library.filter((x) => x.id !== id) }))}
              onClearHistory={clearHistory}
              onRedoSetup={openSetup}
              onPlan={(p) => {
                patchSettings({ plan: p });
                flash(`${PLAN_LABEL[p]}に変更しました（表示のみ）`);
              }}
              flash={flash}
            />
          )}
        </main>

        <VoiceSheet
          open={voiceOpen}
          onClose={() => setVoiceOpen(false)}
          ask={askVoice}
          speakOn={settings.speak}
          source={settings.source}
          onSeconds={(sec) => setData((d) => ({ ...d, usage: bump(d.usage, 0, 0, sec) }))}
          onFinish={saveVoiceChat}
        />

        <Lightbox att={lightbox} onClose={() => setLightbox(null)} />

        <AccountModal open={accountOpen} onClose={() => setAccountOpen(false)} />

        <Modal open={logoutOpen} title="ログアウトしますか？" onClose={() => setLogoutOpen(false)}>
          <p className="modal-text">この端末からログアウトします。アカウントの履歴は残ります。</p>
          <div className="modal-actions">
            <button className="ghost-pill sm" onClick={() => setLogoutOpen(false)}>
              キャンセル
            </button>
            <button className="pill-btn sm danger-btn" onClick={logout}>
              ログアウト
            </button>
          </div>
        </Modal>

        {menu && (
          <Popover open={menuOpen} anchor={{ x: menu.x, y: menu.y, above: false }} width={190} onClose={() => setMenuOpen(false)} className="ctx-pop">
            {menuItems.map(({ label, Icon, fn, danger }) => (
              <button
                key={label}
                className={`pop-item ${danger ? "danger" : ""}`}
                role="menuitem"
                onClick={() => {
                  setMenuOpen(false);
                  fn();
                }}
              >
                <span className="pop-icon">
                  <Icon size={16} />
                </span>
                <span>{label}</span>
              </button>
            ))}
          </Popover>
        )}

        {offlineBar.present && (
          <div className={`offline-bar ${offlineBar.leaving ? "leaving" : ""}`} role="alert">
            <span className="offline-icon">
              <I.WifiOffIcon size={17} />
            </span>
            <span className="offline-text">
              <b>ネットに繋がってないです</b>
              <small>{retryNote ? "まだ繋がっていません。繋げてからもう一度お試しください" : "繋げてください"}</small>
            </span>
            <button
              className="offline-btn"
              onClick={() => {
                if (navigator.onLine) return;
                setRetryNote(true);
              }}
            >
              再接続を確認
            </button>
          </div>
        )}

        {tip && (
          <div className="reply-tip" style={{ left: tip.x, top: tip.y }}>
            <button
              className="reply-tip-btn"
              onMouseDown={(e) => e.preventDefault()}
              onPointerDown={(e) => e.preventDefault()}
              onClick={() => {
                setReplyTo({ id: tip.id, role: tip.role, text: tip.text });
                setTip(null);
                window.getSelection()?.removeAllRanges();
              }}
            >
              <I.ReplyIcon size={15} />
              <span>返信</span>
            </button>
          </div>
        )}

        {toast && (
          <div className="toast" key={toast.k} role="status">
            {toast.t}
          </div>
        )}
      </div>
    </PreviewCtx.Provider>
  );
}
