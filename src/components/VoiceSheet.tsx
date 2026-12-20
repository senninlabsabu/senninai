import { GlassBtn } from "./GlassBtn";
import { Formatted } from "./Formatted";
import { ORB_STATE } from "../constants";
import { VoicePhase } from "../types";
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
import * as I from "../icons";
import { Setup, Splash } from "../Setup";
import { GLASS_CSS, GlassLayer } from "../components/liquid-glass/glass-layer";
import { startVoice, transcribe } from "../lib/voice";
import { applyEdits, buildContext, exportZip, loadZip, parseEdits, type Edit, type Files } from "../lib/codebase";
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
} from "../lib/api";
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
} from "../lib/store";

/* ==========================================================
   型・定数
   ========================================================== */

export function VoiceSheet({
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
        <GlassBtn className="circle-btn" onClick={onClose} aria-label="閉じる" tabIndex={open ? 0 : -1}>
          <I.CloseIcon size={19} />
        </GlassBtn>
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
        <GlassBtn className="ghost-pill" onClick={onClose}>
          テキストに戻る
        </GlassBtn>
      </div>
    </section>
  );
}

/* ==========================================================
   ページ・モーダル・ライトボックス
   ========================================================== */
