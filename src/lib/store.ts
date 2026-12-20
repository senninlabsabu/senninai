/* ==========================================================
   データの型と、ブラウザ（localStorage）への保存
   ========================================================== */

export type Role = "user" | "assistant";
export type Plan = "free" | "plus" | "pro";

export type Att = {
  id: number;
  name: string;
  kind: "image" | "file";
  /** 画像のときは data URL（縮小済み） */
  url?: string;
  /** テキストファイルの中身（先頭の一部） */
  text?: string;
};

export type ReplyRef = { id: number; role: Role; text: string };

export type Msg = {
  id: number;
  role: Role;
  text: string;
  atts?: Att[];
  reply?: ReplyRef;
  /** 考えた時間（秒） */
  seconds?: number;
  /** 思考モデルの思考内容 */
  reasoning?: string;
  streaming?: boolean;
  error?: boolean;
};

export type Chat = {
  id: number;
  title: string;
  messages: Msg[];
  projectId?: number | null;
  botId?: number | null;
  /** タイトルを AI に付けてもらったか */
  titled?: boolean;
  updated: number;
};

export type Project = { id: number; name: string; desc: string };

export type Automation = {
  id: number;
  name: string;
  prompt: string;
  freq: "毎日" | "平日" | "毎週金曜";
  time: string;
  on: boolean;
  /** 最後に実行した日（YYYY-MM-DD） */
  lastDay?: string;
};

export type LibraryItem = {
  id: number;
  kind: "文書" | "コード";
  title: string;
  body: string;
  date: string;
};

export type Settings = {
  apiKey: string;
  name: string;
  /** 0: ファスト / 1: 思考 / 2: Pro */
  mode: number;
  speak: boolean;
  notifyReply: boolean;
  notifyAuto: boolean;
  saveHistory: boolean;
  plan: Plan;
  onboarded: boolean;
  /** AI の利用先：自分のAPIキー（own）／サーバーの無料枠（server） */
  source: "own" | "server";
  /** 見た目：classic（今のまま・既定）／glass（Liquid Glass） */
  design: "classic" | "glass";
};

export type Usage = { month: string; sent: number; images: number; voiceSec: number };

export type Data = {
  chats: Chat[];
  projects: Project[];
  automations: Automation[];
  library: LibraryItem[];
  usage: Usage;
};

const SETTINGS_KEY = "chatmockup.settings.v1";
const DATA_KEY = "chatmockup.data.v1";

export const DEFAULT_SETTINGS: Settings = {
  apiKey: "",
  name: "",
  mode: 0,
  speak: true,
  notifyReply: false,
  notifyAuto: false,
  saveHistory: true,
  plan: "free",
  onboarded: false,
  source: "server",
  design: "classic",
};

export const thisMonth = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
};

const emptyUsage = (): Usage => ({ month: thisMonth(), sent: 0, images: 0, voiceSec: 0 });

export const emptyData = (): Data => ({
  chats: [],
  projects: [],
  automations: [],
  library: [],
  usage: emptyUsage(),
});

export function loadSettings(): Settings {
  try {
    return { ...DEFAULT_SETTINGS, ...JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? "{}") };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

export function saveSettings(s: Settings) {
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
  } catch {
    /* 保存できなくても画面は使える */
  }
}

export function loadData(): Data {
  try {
    const raw = JSON.parse(localStorage.getItem(DATA_KEY) ?? "{}");
    const d: Data = { ...emptyData(), ...raw };
    // 前回の途中で止まった回答は、ここで完了扱いにする
    d.chats = (d.chats ?? []).map((c) => ({
      ...c,
      messages: c.messages.map((m) => ({ ...m, streaming: false })),
    }));
    if (!d.usage || d.usage.month !== thisMonth()) d.usage = emptyUsage();
    return d;
  } catch {
    return emptyData();
  }
}

/** withChats が false のときは、保存済みのチャット履歴を残したまま他のデータだけ書く */
export function saveData(d: Data, withChats: boolean) {
  let chats = d.chats;
  if (!withChats) {
    try {
      chats = JSON.parse(localStorage.getItem(DATA_KEY) ?? "{}").chats ?? [];
    } catch {
      chats = [];
    }
  }
  const full: Data = { ...d, chats };
  try {
    localStorage.setItem(DATA_KEY, JSON.stringify(full));
  } catch {
    // 容量オーバー：画像と添付の中身だけ外して保存し直す
    const slim: Data = {
      ...full,
      chats: chats.map((c) => ({
        ...c,
        messages: c.messages.map((m) => ({
          ...m,
          atts: m.atts?.map((a) => ({ ...a, url: undefined, text: undefined })),
        })),
      })),
    };
    try {
      localStorage.setItem(DATA_KEY, JSON.stringify(slim));
    } catch {
      /* それでも保存できないときは、この端末の画面だけで使う */
    }
  }
}
