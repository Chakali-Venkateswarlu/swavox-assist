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

  async function start(key: string) {
    setError("");
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const r = new MediaRecorder(stream);
      r.ondataavailable = (e) => chunks.push(e.data);
      r.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const form = new FormData();
        form.append("lang", lang);
        form.append("key", key);
        form.append("file", new Blob(chunks, { type: r.mimeType }), `${key}.webm`);
        const res = await fetch("/api/clips", { method: "POST", body: form });
        if (!res.ok) setError((await res.json()).error ?? "Upload failed");
        setHave(await refreshClips(lang));
        setRecording(null);
      };
      rec.current = r;
      r.start();
      setRecording(key);
    } catch {
      setError("Microphone not available.");
    }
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
              <button onClick={() => new Audio(`/api/clips/${lang}/${have[c.key]}`).play()} className="rounded border px-2 py-1">▶</button>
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
