import { SafetyNote } from "@/components/ui";

const CARDS = [
  { href: "/patient", icon: "🎤", title: "Patient kiosk", text: "The patient speaks their problem in Telugu, Hindi or English. Zero reading." },
  { href: "/doctor", icon: "🩺", title: "Doctor portal", text: "English summary, danger-sign alerts, spoken prescription, PIN signature." },
  { href: "/record", icon: "🎙️", title: "Record voice clips", text: "For the team: record the fixed Telugu phrases so they play on any PC." },
];

export default function Home() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-4xl flex-col gap-8 px-4 py-10">
      <header>
        <h1 className="text-4xl font-black text-teal-800">SwaVox Assist</h1>
        <p className="mt-1 text-xl">Your voice, heard. Your doctor decides.</p>
        <p className="mt-3 max-w-2xl text-slate-600">
          A voice-first OPD visit: the patient speaks in their own language, the doctor sees an English summary and signs the
          prescription, and the patient hears it back in their language.
        </p>
      </header>

      <div className="grid gap-4 sm:grid-cols-3">
        {CARDS.map((c) => (
          <a key={c.href} href={c.href} className="rounded-2xl border-2 border-slate-200 bg-white p-5 shadow-sm transition hover:border-teal-700">
            <div className="text-4xl">{c.icon}</div>
            <h2 className="mt-2 text-xl font-bold">{c.title}</h2>
            <p className="mt-1 text-sm text-slate-600">{c.text}</p>
          </a>
        ))}
      </div>

      <section className="rounded-xl bg-slate-100 p-4 text-sm text-slate-700">
        <h2 className="font-semibold">Try the full flow in 1 minute</h2>
        <ol className="mt-2 list-decimal space-y-1 pl-5">
          <li>Open the <b>Doctor portal</b> in one tab and the <b>Patient kiosk</b> in another (or on a phone on the same network).</li>
          <li>Kiosk: choose తెలుగు, press ✓, then speak (or tick <b>Demo mode</b> and press ▶ Demo answer).</li>
          <li>Doctor: the red danger-sign alert appears. Open the patient, press <b>Demo dictation</b>, check it, enter PIN <b>1234</b> and sign.</li>
          <li>The kiosk switches to the prescription. Press ▶ to hear it in Telugu.</li>
        </ol>
        <p className="mt-2">Use Chrome or Edge with an internet connection for speech recognition. No API keys needed.</p>
      </section>
      <SafetyNote />
    </main>
  );
}
