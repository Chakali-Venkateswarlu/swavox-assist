"use client";
// Doctor–patient consultation on one shared screen. The doctor and the patient take turns:
//  - No key: the doctor picks a ready question (spoken in the patient's language from the
//    recorded clips); the patient answers by voice; the doctor sees the patient's words
//    plus a rule-based reading (yes/no, problems, how long, danger words).
//  - With SARVAM_API_KEY: either side can also speak freely and it is translated.
// SwaVox only carries words between them. It never adds advice.
import { useEffect, useMemo, useRef, useState } from "react";
import { listen, listenErrorMessage, speak, stopSpeaking, voiceFor, type Listening } from "@/lib/client/voice";
import type { Seg } from "@/lib/rx";
import type { ClientLocale, Turn, Visit } from "@/lib/types";

type Bank = { key: string; en: string; patient: string; clip: string; related: boolean };

const CORE: { key: string; en: string }[] = [
  { key: "askDuration", en: "Since how many days have you had this problem?" },
  { key: "askMedicines", en: "Are you taking any medicines now?" },
  { key: "askAllergies", en: "Are you allergic to any medicine?" },
  { key: "didNotHear", en: "I could not hear you properly. Please say it again." },
];

export function Consultation({ visit, locale, onChange }: { visit: Visit; locale: ClientLocale; onChange: () => void }) {
  const lang = locale.meta.code;
  const [ai, setAi] = useState<boolean | null>(null);
  const [provider, setProvider] = useState("");
  const [aiSpeech, setAiSpeech] = useState(false);
  const [listening, setListening] = useState<{ who: Turn["who"]; l: Listening } | null>(null);
  const [interim, setInterim] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [pick, setPick] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const turns = visit.conversation ?? [];
  const signed = visit.status === "signed";

  useEffect(() => {
    fetch("/api/ai/status")
      .then((r) => r.json())
      .then((s) => {
        setAi(!!s.translation);
        setProvider(s.provider ?? "");
        setAiSpeech(!!s.speech);
      })
      .catch(() => setAi(false));
    return () => stopSpeaking();
  }, []);
  useEffect(() => endRef.current?.scrollIntoView({ block: "nearest" }), [turns.length]);

  // Questions about this patient's problems first, then the general ones.
  const bank = useMemo<Bank[]>(() => {
    const complaints = new Set(visit.summary.complaints.map((c) => c.en));
    const fu = locale.followUps.map((q) => ({ key: `fu.${q.id}`, en: q.en, patient: q.ask, clip: `fu.${q.id}`, related: complaints.has(q.for) }));
    const core = CORE.filter((c) => locale.prompts.speech[c.key]).map((c) => ({ key: c.key, en: c.en, patient: locale.prompts.speech[c.key], clip: `p.${c.key}`, related: false }));
    return [...fu.filter((q) => q.related), ...core, ...fu.filter((q) => !q.related)];
  }, [locale, visit.summary.complaints]);

  async function addTurn(t: Pick<Turn, "who" | "lang" | "text" | "translation" | "source">) {
    const res = await fetch(`/api/visits/${visit.id}/conversation`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(t),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error ?? "Could not save the turn");
    onChange();
  }

  /** Speak words to the patient: recorded clip, else browser voice, else Sarvam speech. */
  async function sayToPatient(text: string, clip?: string) {
    const seg: Seg = { text, lang, clip };
    if (!clip && !(await voiceFor(lang)) && aiSpeech) {
      const r = await fetch("/api/ai/speech", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, lang }) });
      if (r.ok) seg.audioUrl = URL.createObjectURL(await r.blob());
    }
    const missed = await speak([seg]);
    if (missed.length) setError(`No ${locale.meta.englishName} voice on this computer: show the patient the words on screen.`);
  }

  async function askFromBank() {
    const q = bank.find((b) => b.key === pick);
    if (!q) return;
    setError("");
    setBusy(true);
    try {
      await addTurn({ who: "doctor", lang: "en", text: q.en, translation: q.patient, source: "bank" });
      await sayToPatient(q.patient, q.clip);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }

  async function talk(who: Turn["who"]) {
    if (listening) return listening.l.stop();
    if (who === "doctor" && !ai) return setError("Free speech translation: key not set (start with docker compose --profile ai up, or set SARVAM_API_KEY). Use the question list instead.");
    setError("");
    const l = listen(who === "doctor" ? "en-IN" : locale.meta.speechCode, setInterim, false);
    setListening({ who, l });
    try {
      const heard = await l.result;
      setListening(null);
      setInterim("");
      setBusy(true);
      if (who === "doctor") {
        const r = await fetch("/api/ai/translate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: heard.text, from: "en", to: lang }) });
        const body = await r.json();
        if (!r.ok) throw new Error(body.error === "key not set" ? "Translation: key not set" : `Translation failed: ${body.error}`);
        await addTurn({ who, lang: "en", text: heard.text, translation: body.text, source: "speech" });
        await sayToPatient(body.text);
      } else {
        await addTurn({ who, lang, text: heard.text, source: "speech" });
      }
    } catch (e) {
      setListening(null);
      setInterim("");
      const raw = e instanceof Error ? e.message : String(e);
      const known = listenErrorMessage(raw);
      // A bare speech-recognition code (no-speech, aborted…) means nothing usable was heard: ask again, never guess.
      setError(known || (/^[a-z-]+$/.test(raw) ? "Didn't catch that. Please speak again." : raw));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-xl border bg-white p-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-lg font-semibold">Consultation · doctor ↔ patient</h3>
        {ai !== null && (
          <span className={`rounded px-2 py-0.5 text-xs font-semibold ${ai ? "bg-teal-100 text-teal-900" : "bg-slate-100 text-slate-600"}`}>
            {ai ? `Free speech translation: on (${provider})` : "Free speech translation: key not set · question list works"}
          </span>
        )}
      </div>

      <div className="mt-3 max-h-80 space-y-2 overflow-y-auto rounded-lg bg-slate-50 p-3">
        {turns.length === 0 && <p className="text-sm text-slate-500">Ask a question from the list, or press a mic button. Both of you use this screen, one at a time.</p>}
        {turns.map((t) => (
          <div key={t.id} className={`flex ${t.who === "doctor" ? "justify-start" : "justify-end"}`}>
            <div className={`max-w-[85%] rounded-2xl px-3 py-2 ${t.who === "doctor" ? "bg-white shadow-sm" : "bg-teal-50"}`}>
              <p className="text-xs font-semibold text-slate-500">{t.who === "doctor" ? "🩺 Doctor" : "🧑 Patient"}{t.source === "bank" ? " · from question list" : ""}</p>
              <p className="text-base">{t.text}</p>
              {t.translation && <p className="text-sm text-slate-600">→ {t.translation}</p>}
              {t.who === "patient" && t.gist && <p className={`mt-1 text-sm font-medium ${t.gist.includes("⚠") ? "text-red-700" : "text-teal-800"}`}>Understood: {t.gist}</p>}
            </div>
          </div>
        ))}
        {interim && (
          <p className={`text-sm italic text-slate-500 ${listening?.who === "patient" ? "text-right" : ""}`}>{interim}…</p>
        )}
        <div ref={endRef} />
      </div>

      {!signed && (
        <div className="mt-3 space-y-3">
          <div className="flex flex-wrap gap-2">
            <select value={pick} onChange={(e) => setPick(e.target.value)} className="min-w-0 flex-1 rounded border px-2 py-2">
              <option value="">Ask the patient a ready question…</option>
              {bank.map((b) => (
                <option key={b.key} value={b.key}>{b.related ? "★ " : ""}{b.en}</option>
              ))}
            </select>
            <button onClick={askFromBank} disabled={!pick || busy || !!listening} className="rounded bg-teal-700 px-4 py-2 font-semibold text-white disabled:opacity-40">
              Ask ▶
            </button>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <button
              onClick={() => talk("doctor")}
              disabled={busy || (!!listening && listening.who !== "doctor")}
              className={`rounded-xl px-4 py-3 text-lg font-semibold ${listening?.who === "doctor" ? "animate-pulse bg-red-600 text-white" : "border-2 border-slate-700 text-slate-800"} disabled:opacity-40`}
            >
              {listening?.who === "doctor" ? "■ Stop" : "🎤 Doctor speaks (English)"}
            </button>
            <button
              onClick={() => talk("patient")}
              disabled={busy || (!!listening && listening.who !== "patient")}
              className={`rounded-xl px-4 py-3 text-lg font-semibold ${listening?.who === "patient" ? "animate-pulse bg-red-600 text-white" : "bg-teal-700 text-white"} disabled:opacity-40`}
            >
              {listening?.who === "patient" ? "■ Stop" : `🎤 Patient speaks (${locale.meta.name})`}
            </button>
          </div>
          <p className="text-xs text-slate-500">★ = questions about this patient&apos;s problems. SwaVox only carries words between you; it adds no advice.{ai ? " AI translations can be wrong: confirm anything important with the patient." : ""}</p>
        </div>
      )}
      {error && <p className="mt-2 rounded bg-amber-50 px-3 py-2 text-sm text-amber-900">{error}</p>}
    </div>
  );
}
