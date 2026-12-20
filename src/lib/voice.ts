/* ==========================================================
   録音・無音の検出・文字起こし（サーバーの /api/transcribe 経由で Groq Whisper を使う）
   ========================================================== */

/** 録音に使う形式（ブラウザが対応するものを選ぶ） */
export function pickMime(): string {
  const cands = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
  for (const t of cands) {
    if (typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported?.(t)) return t;
  }
  return "";
}

/**
 * 話し始めたら録音し、話し終わり（約1.2秒の無音）で止めて音声を返す。
 * 12秒話さなければ null を返す。
 */
export function startVoice(
  onDone: (blob: Blob | null) => void,
  onError: () => void,
): { cancel: () => void } {
  let done = false;
  let cancelled = false;
  let stream: MediaStream | null = null;
  let ctx: AudioContext | null = null;
  let timer = 0;
  let rec: MediaRecorder | null = null;
  const chunks: Blob[] = [];

  const cleanup = () => {
    window.clearInterval(timer);
    stream?.getTracks().forEach((t) => t.stop());
    ctx?.close().catch(() => undefined);
  };
  const finish = (blob: Blob | null) => {
    if (done) return;
    done = true;
    cleanup();
    onDone(blob && blob.size > 2000 ? blob : null);
  };
  const stop = () => {
    if (rec && rec.state !== "inactive") rec.stop();
    else finish(null);
  };

  navigator.mediaDevices
    .getUserMedia({ audio: true })
    .then((s) => {
      if (done) {
        s.getTracks().forEach((t) => t.stop());
        return;
      }
      stream = s;
      ctx = new AudioContext();
      const an = ctx.createAnalyser();
      an.fftSize = 2048;
      ctx.createMediaStreamSource(s).connect(an);
      const buf = new Float32Array(an.fftSize);

      const mime = pickMime();
      rec = new MediaRecorder(s, mime ? { mimeType: mime } : undefined);
      rec.ondataavailable = (e) => {
        if (e.data.size) chunks.push(e.data);
      };
      rec.onstop = () => {
        const blob = chunks.length ? new Blob(chunks, { type: rec?.mimeType || mime || "audio/webm" }) : null;
        finish(cancelled ? null : blob);
      };
      rec.start(250);

      const begin = Date.now();
      let heard = false;
      let lastVoice = begin;
      timer = window.setInterval(() => {
        an.getFloatTimeDomainData(buf);
        let sum = 0;
        for (const v of buf) sum += v * v;
        const rms = Math.sqrt(sum / buf.length);
        const now = Date.now();
        if (rms > 0.015) {
          heard = true;
          lastVoice = now;
        }
        if (heard && now - lastVoice > 1200) stop(); // 話し終わり
        if (!heard && now - begin > 12000) {
          cancelled = true;
          stop(); // 話し始めなかった
        }
        if (now - begin > 30000) stop(); // 長すぎる録音は区切る
      }, 100);
    })
    .catch(() => {
      if (done) return;
      done = true;
      onError();
    });

  return {
    cancel: () => {
      cancelled = true;
      stop();
    },
  };
}

/** 音声（録音データ・音声ファイル）を文字にする */
export async function transcribe(audio: Blob, source: "own" | "server"): Promise<string> {
  const fd = new FormData();
  const name = audio instanceof File ? audio.name : "";
  const ext = audio.type.includes("mp4")
    ? "m4a"
    : audio.type.includes("ogg")
      ? "ogg"
      : audio.type.includes("wav")
        ? "wav"
        : "webm";
  fd.append("file", audio, name || `audio.${ext}`);
  fd.append("source", source);
  fd.append("language", "ja");
  const res = await fetch("/api/transcribe", { method: "POST", body: fd, credentials: "same-origin" });
  const j = await res.json().catch(() => null);
  if (!res.ok) throw new Error(j?.error?.message ?? `文字起こしに失敗しました（${res.status}）`);
  return String(j?.text ?? "").trim();
}
