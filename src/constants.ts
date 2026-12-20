import { View } from "./types";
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
import { GLASS_CSS, GlassLayer } from "./components/liquid-glass/glass-layer";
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

export const NEW_TITLE = "新しいチャット";

export const NAV: { label: string; Icon: typeof I.AutomationIcon; view: View }[] = [
  { label: "自動化", Icon: I.AutomationIcon, view: "automation" },
  { label: "ライブラリ", Icon: I.LibraryIcon, view: "library" },
  { label: "プロジェクト", Icon: I.FolderIcon, view: "projects" },
  { label: "Bot", Icon: I.BotIcon, view: "bots" },
  { label: "コード", Icon: I.CodeIcon, view: "code" },
];

export const VIEW_TITLE: Record<Exclude<View, "chat">, string> = {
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
export const ORB_STATE = { searching: "searching", breathing: "breathing" } as const;

export const SUGGESTIONS = ["週末のおすすめの過ごし方", "この文章を要約して", "旅行の持ち物リスト"];

export const ATTACH_ITEMS: {
  label: string;
  desc: string;
  Icon: typeof I.ImageIcon;
  tone: string;
  pick: "photo" | "file" | "camera" | "audio" | "zip" | "github";
}[] = [
  { label: "写真を追加", desc: "画像を選んで添付できます", Icon: I.ImageIcon, tone: "blue", pick: "photo" },
  { label: "ファイルを追加", desc: "テキストやコードのファイルを読み込みます", Icon: I.FileIcon, tone: "violet", pick: "file" },
  { label: "zipを読み込む", desc: "ソースコードのzipを選び、チャットの中で直せます", Icon: I.FolderIcon, tone: "violet", pick: "zip" },
  { label: "GitHubのリポジトリ", desc: "owner/repo を読み込み、変更をプルリクエストにできます", Icon: I.CodeIcon, tone: "violet", pick: "github" },
  { label: "カメラで撮影", desc: "その場で撮った写真を添付します", Icon: I.CameraIcon, tone: "amber", pick: "camera" },
  { label: "音声を文字に起こす", desc: "録音ファイルを文字にして入力欄へ入れます", Icon: I.MicIcon, tone: "blue", pick: "audio" },
];

export const BOTS: { id: number; name: string; desc: string; tag: string; prompt: string }[] = [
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

export const FAQ = [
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
    q: "zipやGitHubのプロジェクトを直せますか？",
    a: "「＋」から zip を選ぶか、GitHub のリポジトリ（owner/repo）を読み込むと、チャットの中で質問や修正を頼めます。変更案は「適用する」を押すまで反映されません。GitHub では、適用した変更をプルリクエストにできます（非公開のリポジトリとプルリクエストには、GitHub のトークンが必要です）。",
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

export const PLAN_LABEL: Record<Plan, string> = {
  free: "無料プラン",
  plus: "Plus プラン",
  pro: "Pro プラン",
};

export const PLANS: { id: Plan; name: string; price: string; note: string; items: string[] }[] = [
  { id: "free", name: "無料", price: "¥0", note: "まずはお試しに", items: ["Groq の無料枠で利用", "チャット・音声・画像"] },
  { id: "plus", name: "Plus", price: "¥2,900", note: "/月（表示のみ）", items: ["利用量の上限を広げる予定", "自動化の件数を増やす予定"] },
  { id: "pro", name: "Pro", price: "¥4,900", note: "/月（表示のみ）", items: ["すべてのモデルを使う予定", "優先サポート（予定）"] },
];

export const FREQS = ["毎日", "平日", "毎週金曜"] as const;

export const LIB_KINDS = ["すべて", "文書", "コード"];

export const KIND_ICON: Record<string, typeof I.FileIcon> = { 文書: I.FileIcon, コード: I.CodeIcon };

export const LOGIN_ERRORS: Record<string, string> = {
  state_mismatch: "ログインの確認に失敗しました。もう一度お試しください",
  access_denied: "ログインがキャンセルされました",
};

