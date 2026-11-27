"use client";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { listen, listenErrorMessage, recognitionSupported, speak, stopSpeaking, type Listening } from "@/lib/client/voice";
import { numberSegs, type Seg } from "@/lib/rx";
import type { AnswerKey, CoreKey, LocaleMeta, Summary, Visit } from "@/lib/types";
import { MicButton, NoVoiceNote, SafetyNote, TickCross, useLocale } from "@/components/ui";

type Heard = { text: string; confidence?: number; audioUrl?: string };
type Step =
  | { name: "lang" }
  | { name: "consent" }
  | { name: "declined" }
  | { name: "ask"; key: AnswerKey; queue: AnswerKey[] }
  | { name: "readback" }
  | { name: "token"; visit: Visit };

const ASK_PROMPT: Record<CoreKey, string> = {
  problem: "askProblem",
  duration: "askDuration",
  medicines: "askMedicines",
  allergies: "askAllergies",
};
const isFollowUp = (k: AnswerKey): k is `fu.${string}` => k.startsWith("fu.");

export default function PatientKiosk() {
  const router = useRouter();
  const [langs, setLangs] = useState<LocaleMeta[]>([]);
  const [lang, setLang] = useState<string | null>(null);
  const locale = useLocale(lang);
  const [demo, setDemo] = useState(false);
  const [step, setStep] = useState<Step>({ name: "lang" });
  const [answers, setAnswers] = useState<Partial<Record<AnswerKey, Heard>>>({});
  const [interim, setInterim] = useState("");
  const [listening, setListening] = useState<Listening | null>(null);
  const [subtitle, setSubtitle] = useState("");
  const [noVoice, setNoVoice] = useState(false);
  const [error, setError] = useState("");
  const [saveError, setSaveError] = useState("");
  const [busy, setBusy] = useState(false);
  const spokenFor = useRef("");

  useEffect(() => {
    fetch("/api/locales").then((r) => r.json()).then(setLangs);
    setDemo(!recognitionSupported());
    return () => stopSpeaking();
  }, []);

  const say = useCallback(
    async (segs: Seg[]) => {
      setSubtitle(segs.filter((s) => !s.audioUrl).map((s) => s.text).join(" "));
      const missed = await speak(segs);
      if (missed.some((s) => s.lang === lang)) setNoVoice(true);
    },
    [lang],
  );
  const prompt = useCallback(
    (key: string) => locale && say([{ text: locale.prompts.speech[key], lang: locale.meta.code, clip: `p.${key}` }]),
    [locale, say],
  );

  // Core questions come from prompts.json; problem-specific ones from followups.json.
  const askQuestion = useCallback(
    (key: AnswerKey) => {
      if (!locale) return;
      if (!isFollowUp(key)) return prompt(ASK_PROMPT[key]);
      const q = locale.followUps.find((f) => `fu.${f.id}` === key);
      if (q) say([{ text: q.ask, lang: locale.meta.code, clip: key }]);
    },
    [locale, prompt, say],
  );

  // Speak the prompt for each step once, when the step starts.
  const stepId = step.name === "ask" ? `ask:${step.key}` : step.name;
  useEffect(() => {
    if (!locale || spokenFor.current === stepId) return;
    spokenFor.current = stepId;
    if (step.name === "consent") prompt("consent");
    if (step.name === "declined") prompt("consentDeclined");
    if (step.name === "ask") askQuestion(step.key);
    if (step.name === "readback") {
      const L = locale.meta.code;
      // Object keys keep insertion order, which is the order the questions were asked.
      const said = (Object.keys(answers) as AnswerKey[]).map<Seg>((k) => ({ text: answers[k]!.text, lang: L, audioUrl: answers[k]!.audioUrl }));
      say([
        { text: locale.prompts.speech.readbackIntro, lang: L, clip: "p.readbackIntro" },
        ...said,
        { text: locale.prompts.speech.readbackQuestion, lang: L, clip: "p.readbackQuestion" },
      ]);
    }
    if (step.name === "token") {
      const L = locale.meta.code;
      say([
        { text: locale.prompts.speech.thanksBefore, lang: L, clip: "p.thanksBefore" },
        ...numberSegs(step.visit.serial, L, locale.rx),
        { text: locale.prompts.speech.thanksAfter, lang: L, clip: "p.thanksAfter" },
      ]);
    }
  }, [stepId, step, locale, answers, prompt, askQuestion, say]);

  // While waiting for the doctor, poll; open the prescription as soon as it is signed.
  useEffect(() => {
    if (step.name !== "token") return;
    const t = setInterval(async () => {
      const v: Visit = await fetch(`/api/visits/${step.visit.id}`).then((r) => r.json());
      if (v.status === "signed") {
        clearInterval(t);
        router.push(`/rx/${v.id}?from=kiosk`);
      }
    }, 2500);
    return () => clearInterval(t);
  }, [step, router]);

  async function afterAnswer(key: AnswerKey, heard: Heard, queue: AnswerKey[]) {
    const next = { ...answers, [key]: heard };
    setAnswers(next);
    setInterim("");
    let remaining = queue;
    if (key === "problem") {
      setBusy(true);
      const s: Summary = await fetch("/api/intake/analyze", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lang, answers: next }),
      }).then((r) => r.json());
      setBusy(false);
      remaining = s.missing.slice(0, 6);
    }
    if (remaining.length) setStep({ name: "ask", key: remaining[0], queue: remaining.slice(1) });
    else setStep({ name: "readback" });
  }

  async function onMic() {
    if (step.name !== "ask" || !locale) return;
    if (listening) return listening.stop();
    setError("");
    const l = listen(locale.meta.speechCode, setInterim);
    setListening(l);
    try {
      const heard = await l.result;
      setListening(null);
      await afterAnswer(step.key, heard, step.queue);
    } catch (e) {
      setListening(null);
      setInterim("");
      const code = (e as Error).message;
      const msg = listenErrorMessage(code);
      if (msg) setError(msg);
      else prompt("didNotHear"); // unclear or silent: ask again, never guess
    }
  }

  function onDemoAnswer() {
    if (step.name !== "ask" || !locale) return;
    afterAnswer(step.key, { text: demoAnswer(step.key) }, step.queue);
  }

  function demoAnswer(key: AnswerKey): string {
    return locale?.demo.patient[key] ?? locale?.demo.followUpDefault ?? "";
  }

  async function submit() {
    if (busy) return;
    setBusy(true);
    setSaveError("");
    try {
      const res = await fetch("/api/visits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lang, answers: Object.fromEntries(Object.entries(answers).map(([k, a]) => [k, { text: a!.text, confidence: a!.confidence }])) }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`${res.status}: ${body.error ?? res.statusText}`);
      setStep({ name: "token", visit: body as Visit });
    } catch (e) {
      // Keep the answers so the nurse can simply try again.
      const reason = e instanceof TypeError ? "the server could not be reached" : (e as Error).message;
      console.error("Saving the visit failed:", e);
      setSaveError(reason);
    } finally {
      setBusy(false);
    }
  }

  function restart() {
    stopSpeaking();
    listening?.stop();
    Object.values(answers).forEach((a) => a?.audioUrl && URL.revokeObjectURL(a.audioUrl));
    setAnswers({});
    setInterim("");
    setError("");
    setSaveError("");
    setSubtitle("");
    spokenFor.current = "";
    setStep({ name: "lang" });
    setLang(null);
    setNoVoice(false);
  }

  const ui = locale?.prompts.ui;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-3xl flex-col items-center gap-6 px-4 py-6">
      <header className="flex w-full items-center justify-between gap-2">
        <a href="/" className="text-lg font-bold text-teal-800">SwaVox Assist</a>
        <div className="flex items-center gap-3 text-sm">
          <label className="flex items-center gap-1">
            <input type="checkbox" checked={demo} onChange={(e) => setDemo(e.target.checked)} /> Demo mode
          </label>
          <button onClick={restart} className="rounded border border-slate-300 px-2 py-1">New patient</button>
        </div>
      </header>

      {step.name === "lang" && (
        <section className="flex w-full flex-col items-center gap-4">
          <p className="text-center text-slate-600">Nurse: choose the patient&apos;s language</p>
          <div className="grid w-full gap-4 sm:grid-cols-3">
            {langs.map((l) => (
              <button
                key={l.code}
                onClick={() => {
                  setLang(l.code);
                  setStep({ name: "consent" });
                }}
                className="rounded-3xl bg-teal-700 px-4 py-10 text-4xl font-bold text-white shadow-lg active:scale-95"
              >
                {l.name}
                <span className="mt-2 block text-base font-normal opacity-80">{l.englishName}</span>
              </button>
            ))}
          </div>
        </section>
      )}

      {step.name !== "lang" && !locale && <p className="text-slate-500">Loading…</p>}

      {locale && ui && step.name !== "lang" && (
        <>
          {subtitle && <p className="text-center text-2xl leading-relaxed sm:text-3xl">{subtitle}</p>}
          <button onClick={() => (spokenFor.current = "", setStep({ ...step }))} className="text-3xl" aria-label="Repeat">🔊</button>

          {step.name === "consent" && (
            <TickCross yes={ui.yes} no={ui.no} onYes={() => setStep({ name: "ask", key: "problem", queue: [] })} onNo={() => setStep({ name: "declined" })} />
          )}

          {step.name === "ask" && (
            <section className="flex flex-col items-center gap-4">
              <MicButton listening={!!listening} onClick={onMic} label={ui.tapToSpeak} disabled={busy} />
              <p className="text-xl text-slate-600">{listening ? ui.listening : ui.tapToSpeak}</p>
              {interim && <p className="rounded-xl bg-slate-100 px-4 py-3 text-2xl">{interim}</p>}
              {demo && (
                <button onClick={onDemoAnswer} disabled={busy} className="rounded-xl border-2 border-dashed border-teal-700 px-4 py-3 text-teal-800">
                  ▶ Demo answer: “{demoAnswer(step.key)}”
                </button>
              )}
            </section>
          )}

          {step.name === "readback" && (
            <section className="flex w-full flex-col items-center gap-5">
              <ul className="w-full space-y-2">
                {Object.entries(answers).map(([k, a]) => (
                  <li key={k} className="rounded-xl bg-slate-100 px-4 py-3 text-2xl">{a!.text}</li>
                ))}
              </ul>
              <TickCross
                yes={ui.yes}
                no={ui.no}
                onYes={submit}
                onNo={() => {
                  setAnswers({});
                  prompt("retry");
                  spokenFor.current = "ask:problem";
                  setStep({ name: "ask", key: "problem", queue: [] });
                }}
              />
            </section>
          )}

          {step.name === "token" && (
            <section className="flex flex-col items-center gap-3">
              <p className="text-2xl">{ui.yourNumber}</p>
              <p className="text-[10rem] font-black leading-none text-teal-800">{step.visit.serial}</p>
              <p className="animate-pulse text-xl text-slate-600">⏳ {ui.waiting}</p>
            </section>
          )}

          {saveError && step.name === "readback" && (
            <div className="flex w-full flex-col items-center gap-2 rounded-xl bg-red-100 px-4 py-3 text-red-800">
              <p className="font-semibold">Could not save. Please call the nurse.</p>
              <p className="text-sm">Reason: {saveError}</p>
              <button onClick={submit} disabled={busy} className="rounded-lg bg-red-700 px-5 py-2 text-lg font-semibold text-white disabled:opacity-50">
                {busy ? "Saving…" : "↻ Try again"}
              </button>
            </div>
          )}
          {error && <p className="rounded-lg bg-red-100 px-3 py-2 text-red-800">{error}</p>}
          <NoVoiceNote show={noVoice} language={locale.meta.englishName} />
        </>
      )}

      <footer className="mt-auto pt-6 text-center">
        <SafetyNote />
      </footer>
    </main>
  );
}
