"use client";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { speak, stopSpeaking } from "@/lib/client/voice";
import { buildRxSegments } from "@/lib/rx";
import type { Signature, TimeOfDay, Visit } from "@/lib/types";
import { NoVoiceNote, SafetyNote, useLocale } from "@/components/ui";

const TIME_ICON: Record<TimeOfDay, string> = { morning: "☀️", afternoon: "🌤️", night: "🌙" };

// Patient view: works with zero reading. Shows and speaks ONLY the doctor-signed note.
export default function PatientPrescription() {
  const { id } = useParams<{ id: string }>();
  const [visit, setVisit] = useState<Visit | null>(null);
  const [verify, setVerify] = useState<{ valid: boolean; signature: Signature | null } | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [playing, setPlaying] = useState(false);
  const [noVoice, setNoVoice] = useState(false);
  const locale = useLocale(visit?.lang ?? null);
  const announced = useRef(false);

  useEffect(() => {
    let live = true;
    async function load() {
      const r = await fetch(`/api/visits/${id}`);
      if (r.status === 404) return live && setNotFound(true);
      const v: Visit = await r.json();
      if (!live) return;
      setVisit(v);
      if (v.status === "signed") {
        setVerify(await fetch(`/api/visits/${id}/verify`).then((x) => x.json()));
        clearInterval(t);
      }
    }
    load();
    const t = setInterval(load, 2500);
    return () => {
      live = false;
      clearInterval(t);
      stopSpeaking();
    };
  }, [id]);

  const ready = visit?.status === "signed" && verify?.valid && visit.note && locale;

  // Coming straight from the kiosk: announce that the prescription is ready.
  useEffect(() => {
    if (!ready || announced.current || !locale) return;
    announced.current = true;
    if (new URLSearchParams(window.location.search).get("from") === "kiosk") {
      speak([{ text: locale.prompts.speech.rxReady, lang: locale.meta.code, clip: "p.rxReady" }]);
    }
  }, [ready, locale]);

  async function play() {
    if (!visit?.note || !locale) return;
    if (playing) {
      stopSpeaking();
      return setPlaying(false);
    }
    setPlaying(true);
    const missed = await speak(buildRxSegments(visit.note, visit.lang, locale.rx));
    if (missed.some((s) => s.lang === visit.lang)) setNoVoice(true);
    setPlaying(false);
  }

  if (notFound) return <Centered>Prescription not found.</Centered>;
  if (!visit || !locale) return <Centered>…</Centered>;
  const ui = locale.prompts.ui;

  if (visit.status !== "signed") {
    return (
      <Centered>
        <p className="text-2xl">{ui.yourNumber}</p>
        <p className="text-[8rem] font-black leading-none text-teal-800">{visit.serial}</p>
        <p className="animate-pulse text-xl text-slate-600">⏳ {ui.waiting}</p>
      </Centered>
    );
  }
  if (verify && !verify.valid) {
    return (
      <Centered>
        <p className="text-6xl">⛔</p>
        <p className="text-2xl font-bold text-red-700">NOT VALID</p>
        <p className="text-slate-600">This prescription was changed after the doctor signed it. Please ask the nurse.</p>
      </Centered>
    );
  }
  if (!ready) return <Centered>…</Centered>;
  const note = visit.note!;

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-xl flex-col gap-5 px-4 py-6">
      <header className="flex items-center justify-between">
        <span className="text-lg font-bold text-teal-800">SwaVox Assist</span>
        <span className="text-slate-500">#{visit.serial}</span>
      </header>

      <button
        onClick={play}
        aria-label={ui.play}
        className={`mx-auto flex h-48 w-48 flex-col items-center justify-center rounded-full text-7xl text-white shadow-xl active:scale-95 ${playing ? "bg-red-600" : "bg-teal-700"}`}
      >
        {playing ? "■" : "▶"}
        <span className="mt-1 text-2xl">{ui.play}</span>
      </button>
      <NoVoiceNote show={noVoice} language={locale.meta.englishName} />

      <h1 className="text-2xl font-bold">{ui.prescription}</h1>
      <ul className="space-y-3">
        {note.items.map((it, i) => (
          <li key={i} className="rounded-2xl border-2 border-slate-200 bg-white p-4 shadow-sm">
            <p className="text-2xl font-bold">💊 {it.medicine} <span className="font-normal text-slate-600">{it.strength}</span></p>
            <p className="mt-1 text-lg">{locale.rx.dose[it.dose] ?? `${it.dose}`}</p>
            <div className="mt-3 flex flex-wrap gap-2 text-lg">
              {(["morning", "afternoon", "night"] as TimeOfDay[]).map((t) => (
                <span key={t} className={`rounded-xl px-3 py-2 ${it.times.includes(t) ? "bg-teal-100 font-semibold" : "bg-slate-50 text-slate-300 line-through"}`}>
                  {TIME_ICON[t]} {ui[t]}
                </span>
              ))}
            </div>
            <div className="mt-2 flex flex-wrap gap-2 text-lg">
              {it.food && <span className="rounded-xl bg-amber-50 px-3 py-2">🍚 {it.food === "after" ? ui.afterFood : ui.beforeFood}</span>}
              {it.days && <span className="rounded-xl bg-slate-100 px-3 py-2">📅 {it.days} {ui.days}</span>}
            </div>
          </li>
        ))}
      </ul>
      {note.tests.length > 0 && <p className="text-lg">🧪 {ui.tests}: {note.tests.join(", ")}</p>}
      {note.followUpDays && <p className="text-lg">🔁 {ui.followUp}: {note.followUpDays} {ui.days}</p>}

      {verify?.signature && (
        <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">
          ✓ Signed by {verify.signature.doctorName}, {verify.signature.department}, Reg. No. {verify.signature.registrationNumber}
        </p>
      )}
      <SafetyNote />
    </main>
  );
}

function Centered({ children }: { children: React.ReactNode }) {
  return <main className="flex min-h-screen flex-col items-center justify-center gap-3 px-4 text-center">{children}</main>;
}
