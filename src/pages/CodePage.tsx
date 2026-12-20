import { GlassBtn } from "../components/GlassBtn";
import { CODE_SYSTEM } from "../constants";
import { CodeMsg } from "../types";
import { Formatted } from "../components/Formatted";
import { Modal } from "../components/ui";
import { PageShell } from "../components/ui";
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

export function CodePage({ route, model, flash }: { route: Route; model: string; flash: (t: string) => void }) {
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
              <GlassBtn className="ghost-pill sm" onClick={() => {
                setFiles(null);
                setMsgs([]);
                setPending(null);
              }}>
                別のzip
              </GlassBtn>
              <GlassBtn className="pill-btn sm" onClick={() => void download()}>
                zipを書き出す
              </GlassBtn>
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
                <GlassBtn className="ghost-pill sm" onClick={() => setPending(null)}>
                  破棄
                </GlassBtn>
                <GlassBtn className="pill-btn sm" onClick={apply}>
                  適用する
                </GlassBtn>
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
            <GlassBtn className="pill-btn sm" disabled={busy || !draft.trim()} onClick={() => void send()}>
              {busy ? "作成中…" : "依頼する"}
            </GlassBtn>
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
