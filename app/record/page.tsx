"use client";
import { useEffect, useRef, useState } from "react";
import { clipsFor, refreshClips, voiceFor } from "@/lib/client/voice";
import type { LocaleMeta } from "@/lib/types";
import { useLocale } from "@/components/ui";

// Team tool: record every fixed phrase once in your own voice. Clips are saved to
// public/audio/<lang>/ (only under `npm run dev`) — commit them so Docker has them.
export default function RecordClips() {
  const [langs, setLangs] = useState<LocaleMeta[]>([]);
  const [lang, setLang] = useState("te");
  const locale = useLocale(lang);
  const [have, setHave] = useState<Record<string, string>>({});
  const [recording, setRecording] = useState<string | null>(null);
  const [hasVoice, setHasVoice] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  const rec = useRef<MediaRecorder | null>(null);

  useEffect(() => {
    fetch("/api/locales").then((r) => r.json()).then(setLangs);
  }, []);
  useEffect(() => {
    clipsFor(lang).then(setHave);
    voiceFor(lang).then((v) => setHasVoice(!!v));
  }, [lang]);

  async function upload(key: string, blob: Blob) {
    try {
      if (blob.size === 0) throw new Error("Nothing was recorded (0 bytes). Check that the right microphone is selected in Chrome.");
      const form = new FormData();
      form.append("lang", lang);
      form.append("key", key);
      form.append("file", blob, `${key}.webm`);
      const res = await fetch("/api/clips", { method: "POST", body: form });
      if (!res.ok) {
        const body = await res.json().catch(() => ({}));
        throw new Error(`Saving failed (${res.status}): ${body.error ?? res.statusText}`);
      }
      setHave(await refreshClips(lang));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Saving failed.");
    } finally {
      setRecording(null);
    }
  }

  async function start(key: string) {
    setError("");
    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError(`The microphone is blocked on ${location.origin}. Open http://localhost:3000/record on the computer running the app (browsers only allow the mic on localhost or HTTPS).`);
      return;
    }
    if (typeof MediaRecorder === "undefined") {
      setError("This browser cannot record audio. Use Chrome or Edge.");
      return;
    }
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    } catch (e) {
      const name = e instanceof DOMException ? e.name : "";
      setError(
        name === "NotAllowedError" ? "Microphone permission was denied. Click the lock/mic icon in the address bar, allow the microphone, then reload." :
        name === "NotFoundError" ? "No microphone found. Plug one in or check your system sound settings." :
        name === "NotReadableError" ? "The microphone is busy in another app (Zoom, Meet…). Close it and try again." :
        `Microphone error: ${name || String(e)}`,
      );
      return;
    }
    const chunks: Blob[] = [];
    const r = new MediaRecorder(stream);
    r.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    r.onstop = () => {
      stream.getTracks().forEach((t) => t.stop());
      upload(key, new Blob(chunks, { type: r.mimeType || "audio/webm" }));
    };
    rec.current = r;
    r.start();
    setRecording(key);
  }

  const clips = locale?.clips ?? [];
  const done = clips.filter((c) => have[c.key]).length;

  return (
    <main className="mx-auto w-full max-w-3xl space-y-4 px-4 py-6">
      <a href="/" className="font-bold text-teal-800">SwaVox Assist</a>
      <h1 className="text-2xl font-bold">Record voice clips</h1>
      <p className="text-sm text-slate-600">
        Many PCs have no Telugu text-to-speech voice. Record each phrase once, slowly and clearly, in a quiet room. Clips are saved to{" "}
        <code>public/audio/{lang}/</code> when running <code>npm run dev</code>. Commit them to git so the Docker build includes them.
      </p>
      <div className="flex flex-wrap items-center gap-3">
        <select value={lang} onChange={(e) => setLang(e.target.value)} className="rounded border px-2 py-1">
          {langs.map((l) => <option key={l.code} value={l.code}>{l.englishName}</option>)}
        </select>
        <span className="text-sm">{done} / {clips.length} recorded</span>
        {hasVoice !== null && (
          <span className={`text-sm ${hasVoice ? "text-green-700" : "text-amber-700"}`}>
            {hasVoice ? "This browser has a voice for this language." : "No browser voice for this language here: clips are needed."}
          </span>
        )}
      </div>
      {error && <p className="rounded bg-red-100 px-3 py-2 text-red-800">{error}</p>}
      <ul className="divide-y rounded-xl border bg-white">
        {clips.map((c) => (
          <li key={c.key} className="flex items-center gap-3 px-3 py-2">
            <span className={`w-4 ${have[c.key] ? "text-green-600" : "text-slate-300"}`}>●</span>
            <div className="min-w-0 flex-1">
              <p className="text-lg">{c.text}</p>
              <p className="font-mono text-xs text-slate-400">{c.key}</p>
            </div>
            {have[c.key] && (
              <button
                onClick={() => {
                  setError("");
                  new Audio(`/api/clips/${lang}/${have[c.key]}`).play().catch((e) => setError(`Could not play ${c.key}: ${e instanceof Error ? e.message : e}`));
                }}
                className="rounded border px-2 py-1"
              >
                ▶
              </button>
            )}
            {recording === c.key ? (
              <button onClick={() => rec.current?.stop()} className="rounded bg-red-600 px-3 py-1 text-white">■ Stop</button>
            ) : (
              <button onClick={() => start(c.key)} disabled={!!recording} className="rounded bg-teal-700 px-3 py-1 text-white disabled:opacity-40">● Rec</button>
            )}
          </li>
        ))}
      </ul>
    </main>
  );
}
