"use client";
import { useCallback, useEffect, useState } from "react";
import { listen, listenErrorMessage, speak, stopSpeaking, type Listening } from "@/lib/client/voice";
import { buildRxSegments, parsePrescription } from "@/lib/rx";
import type { CoreKey, Doctor, Note, RxItem, TimeOfDay, Visit } from "@/lib/types";
import { Consultation } from "@/components/Consultation";
import { SafetyNote, useLocale } from "@/components/ui";

const DEMO_DICTATION =
  "Amlodipine 5 mg once daily in the morning after food for 30 days. " +
  "Aspirin 75 mg once daily at night after food for 30 days. " +
  "Tests: ECG, lipid profile. Follow up after 14 days.";

const LABEL: Record<CoreKey, string> = { problem: "Problem", duration: "Since when", medicines: "Current medicines", allergies: "Allergies" };
const TIMES: TimeOfDay[] = ["morning", "afternoon", "night"];
const TIME_ICON: Record<TimeOfDay, string> = { morning: "☀️", afternoon: "🌤️", night: "🌙" };
const emptyItem = (): RxItem => ({ medicine: "", strength: "", dose: "1", times: [], food: "after", days: null });

export default function DoctorPortal() {
  const [visits, setVisits] = useState<Visit[]>([]);
  const [doctors, setDoctors] = useState<Omit<Doctor, "pinHash">[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [storage, setStorage] = useState("");

  const refresh = useCallback(async () => {
    const r = await fetch("/api/visits").then((x) => x.json());
    setVisits(r.visits);
    setDoctors(r.doctors);
    setStorage(r.storage ?? "");
  }, []);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, 2000);
    return () => clearInterval(t);
  }, [refresh]);

  const alerts = visits.filter((v) => v.alert.active);
  const visit = visits.find((v) => v.id === selected) ?? null;
  const doctor = doctors[0];

  async function ack(id: string) {
    await fetch(`/api/visits/${id}/ack`, { method: "POST" });
    refresh();
  }

  async function resetDemo() {
    if (!confirm("Delete all of today's demo visits?")) return;
    await fetch("/api/demo/reset", { method: "POST" });
    setSelected(null);
    refresh();
  }

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-7xl flex-col gap-4 px-4 py-4">
      <header className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <div>
          <a href="/" className="text-xl font-bold text-teal-800">SwaVox Assist</a>
          <span className="ml-2 text-slate-600">Doctor portal</span>
        </div>
        <div className="flex items-center gap-3 text-sm">
          {doctor && <span>{doctor.name} · {doctor.department}</span>}
          <button onClick={resetDemo} className="rounded border border-slate-300 px-2 py-1">Reset demo</button>
        </div>
      </header>
      {storage === "temporary" && (
        <p className="rounded-lg bg-amber-100 px-3 py-2 text-sm text-amber-900">
          Hosted demo with temporary storage: visits can disappear or not reach this screen. For a reliable shared queue, connect Upstash Redis in Vercel (Storage tab), or run locally with <code>docker compose up</code>.
        </p>
      )}

      {alerts.map((v) => (
        <div key={v.id} role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border-2 border-red-600 bg-red-50 px-4 py-3">
          <div>
            <p className="text-lg font-bold text-red-700">
              ⚠ Danger sign · Token {v.serial}: {v.summary.dangerSigns.map((d) => d.en).join(", ")}
            </p>
            <p className="text-sm text-red-900">Patient&apos;s words: “{v.answers.problem?.text}”</p>
          </div>
          <div className="flex gap-2">
            <button onClick={() => setSelected(v.id)} className="rounded bg-white px-3 py-2 font-semibold text-red-700 ring-1 ring-red-600">Open</button>
            <button onClick={() => ack(v.id)} className="rounded bg-red-600 px-3 py-2 font-semibold text-white">Acknowledge</button>
          </div>
        </div>
      ))}

      <div className="grid gap-4 md:grid-cols-[18rem_1fr]">
        <aside className="space-y-2">
          <h2 className="font-semibold text-slate-700">Today&apos;s queue</h2>
          {!visits.length && <p className="text-sm text-slate-500">No patients yet. Open the <a className="underline" href="/patient" target="_blank">patient kiosk</a> in another tab.</p>}
          {visits.map((v) => (
            <button
              key={v.id}
              onClick={() => setSelected(v.id)}
              className={`block w-full rounded-lg border px-3 py-2 text-left ${selected === v.id ? "border-teal-700 bg-teal-50" : "border-slate-200 bg-white"}`}
            >
              <div className="flex items-center justify-between">
                <span className="text-lg font-bold">#{v.serial}</span>
                <span className="text-xs uppercase text-slate-500">{v.lang}</span>
              </div>
              <p className="truncate text-sm">{v.summary.complaints.map((c) => c.en).join(", ") || "—"}</p>
              <div className="mt-1 flex gap-1 text-xs">
                {v.summary.dangerSigns.length > 0 && <span className="rounded bg-red-600 px-1.5 text-white">danger sign</span>}
                <span className={`rounded px-1.5 ${v.status === "signed" ? "bg-green-100 text-green-800" : "bg-slate-100"}`}>{v.status}</span>
              </div>
            </button>
          ))}
        </aside>

        <section className="min-w-0">
          {visit ? <VisitPanel key={visit.id} visit={visit} doctor={doctor} onSigned={refresh} /> : <p className="text-slate-500">Select a patient from the queue.</p>}
        </section>
      </div>
      <SafetyNote />
    </main>
  );
}

function VisitPanel({ visit, doctor, onSigned }: { visit: Visit; doctor?: Omit<Doctor, "pinHash">; onSigned: () => void }) {
  const locale = useLocale(visit.lang);
  const s = visit.summary;
  const [dictation, setDictation] = useState("");
  const [note, setNote] = useState<Note>({ items: [], tests: [], followUpDays: null });
  const [listening, setListening] = useState<Listening | null>(null);
  const [pin, setPin] = useState("");
  const [error, setError] = useState("");
  const [valid, setValid] = useState<boolean | null>(null);
  const signed = visit.status === "signed" && visit.note;

  useEffect(() => {
    if (!signed) return;
    fetch(`/api/visits/${visit.id}/verify`).then((r) => r.json()).then((r) => setValid(r.valid));
  }, [signed, visit.id]);
  useEffect(() => () => stopSpeaking(), []);

  function applyDictation(text: string) {
    const p = parsePrescription(text);
    setNote((n) => ({
      items: [...n.items.filter((i) => i.medicine), ...p.items],
      tests: p.tests.length ? p.tests : n.tests,
      followUpDays: p.followUpDays ?? n.followUpDays,
    }));
  }

  async function dictate() {
    if (listening) return listening.stop();
    setError("");
    const l = listen("en-IN", setDictation, false);
    setListening(l);
    try {
      const heard = await l.result;
      setDictation(heard.text);
      applyDictation(heard.text);
    } catch (e) {
      setError(listenErrorMessage((e as Error).message) || "Didn't catch that. Please dictate again.");
    } finally {
      setListening(null);
    }
  }

  const setItem = (i: number, patch: Partial<RxItem>) =>
    setNote((n) => ({ ...n, items: n.items.map((it, j) => (j === i ? { ...it, ...patch } : it)) }));

  async function sign() {
    setError("");
    const res = await fetch(`/api/visits/${visit.id}/sign`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ doctorId: doctor?.id, pin, note }),
    });
    const body = await res.json();
    if (!res.ok) return setError(body.error ?? "Could not sign.");
    setPin("");
    onSigned();
  }

  const shownNote = signed ? visit.note! : note;
  const segs = locale ? buildRxSegments(shownNote, visit.lang, locale.rx) : [];

  return (
    <div className="space-y-4">
      <div className="rounded-xl border bg-white p-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-2xl font-bold">Token #{visit.serial}</h2>
          <span className="text-sm text-slate-500">Patient language: {locale?.meta.englishName ?? visit.lang} · {new Date(visit.createdAt).toLocaleTimeString()}</span>
        </div>
        <p className="mt-2 text-xl">{s.englishSummary}</p>
        {s.dangerSigns.length > 0 && (
          <p className="mt-2 rounded bg-red-50 px-3 py-2 font-semibold text-red-700">
            ⚠ Danger sign words heard: {s.dangerSigns.map((d) => `${d.en} (“${d.matched}”)`).join(", ")}
          </p>
        )}
        <details className="mt-3" open>
          <summary className="cursor-pointer text-sm font-semibold text-slate-600">Patient&apos;s own words</summary>
          <dl className="mt-2 grid gap-x-4 gap-y-1 text-sm sm:grid-cols-[10rem_1fr]">
            {(Object.keys(LABEL) as CoreKey[]).filter((k) => visit.answers[k]).map((k) => (
              <div key={k} className="contents">
                <dt className="text-slate-500">{LABEL[k]}</dt>
                <dd className="text-base">{visit.answers[k]!.text}</dd>
              </div>
            ))}
            {(s.followUps ?? []).map((f) => (
              <div key={f.id} className="contents">
                <dt className="text-slate-500">{f.question}</dt>
                <dd className="text-base">
                  <span className={`mr-2 rounded px-1.5 text-sm font-semibold ${f.answer === "yes" ? "bg-amber-100 text-amber-900" : f.answer === "no" ? "bg-slate-100 text-slate-700" : "bg-red-50 text-red-700"}`}>
                    {f.answer === "unclear" ? "unclear" : f.answer.toUpperCase()}
                  </span>
                  {f.words}
                </dd>
              </div>
            ))}
          </dl>
        </details>
      </div>

      {locale && <Consultation visit={visit} locale={locale} onChange={onSigned} />}

      <div className="rounded-xl border bg-white p-4">
        <h3 className="text-lg font-semibold">Prescription</h3>

        {signed ? (
          <div className="mt-2 space-y-2">
            <RxTable items={visit.note!.items} />
            {visit.note!.tests.length > 0 && <p><b>Tests:</b> {visit.note!.tests.join(", ")}</p>}
            {visit.note!.followUpDays && <p><b>Follow-up:</b> after {visit.note!.followUpDays} days</p>}
            <p className={`rounded px-3 py-2 ${valid === false ? "bg-red-100 text-red-800" : "bg-green-50 text-green-800"}`}>
              {valid === false ? "✗ NOT VALID: the signed content was changed after signing." : `✓ Signed by ${visit.signature!.doctorName}, ${visit.signature!.department}, Reg. No. ${visit.signature!.registrationNumber} at ${new Date(visit.signature!.signedAt).toLocaleString()}`}
              <span className="block break-all font-mono text-xs opacity-70">SHA-256 {visit.signature!.hash}</span>
            </p>
            <a href={`/rx/${visit.id}`} target="_blank" className="inline-block text-teal-800 underline">Open patient view ↗</a>
          </div>
        ) : (
          <div className="mt-2 space-y-3">
            <div className="flex flex-wrap gap-2">
              <button onClick={dictate} className={`rounded-lg px-4 py-2 font-semibold text-white ${listening ? "bg-red-600" : "bg-teal-700"}`}>
                {listening ? "■ Stop" : "🎤 Dictate prescription (English)"}
              </button>
              <button onClick={() => { setDictation(DEMO_DICTATION); applyDictation(DEMO_DICTATION); }} className="rounded-lg border-2 border-dashed border-teal-700 px-3 py-2 text-teal-800">
                ▶ Demo dictation
              </button>
              <button onClick={() => setNote((n) => ({ ...n, items: [...n.items, emptyItem()] }))} className="rounded-lg border px-3 py-2">+ Add medicine</button>
            </div>
            {dictation && <p className="rounded bg-slate-100 px-3 py-2 text-sm italic">“{dictation}”</p>}
            <p className="text-xs text-slate-500">Example: “Amlodipine 5 mg once daily in the morning after food for 30 days. Tests: ECG. Follow up after 14 days.” Check every field before signing.</p>

            {note.items.map((it, i) => (
              <div key={i} className="grid gap-2 rounded-lg border p-3 sm:grid-cols-6">
                <input className="rounded border px-2 py-1 sm:col-span-2" placeholder="Medicine" value={it.medicine} onChange={(e) => setItem(i, { medicine: e.target.value })} />
                <input className="rounded border px-2 py-1" placeholder="Strength" value={it.strength} onChange={(e) => setItem(i, { strength: e.target.value })} />
                <select className="rounded border px-2 py-1" value={it.dose} onChange={(e) => setItem(i, { dose: e.target.value })}>
                  <option value="0.5">½ tablet</option><option value="1">1 tablet</option><option value="2">2 tablets</option>
                </select>
                <select className="rounded border px-2 py-1" value={it.food} onChange={(e) => setItem(i, { food: e.target.value as RxItem["food"] })}>
                  <option value="after">after food</option><option value="before">before food</option><option value="">—</option>
                </select>
                <input className="rounded border px-2 py-1" type="number" min={1} placeholder="Days" value={it.days ?? ""} onChange={(e) => setItem(i, { days: e.target.value ? Number(e.target.value) : null })} />
                <div className="flex flex-wrap items-center gap-3 sm:col-span-6">
                  {TIMES.map((t) => (
                    <label key={t} className="flex items-center gap-1 text-sm">
                      <input type="checkbox" checked={it.times.includes(t)} onChange={(e) => setItem(i, { times: e.target.checked ? TIMES.filter((x) => x === t || it.times.includes(x)) : it.times.filter((x) => x !== t) })} />
                      {TIME_ICON[t]} {t}
                    </label>
                  ))}
                  <button onClick={() => setNote((n) => ({ ...n, items: n.items.filter((_, j) => j !== i) }))} className="ml-auto text-sm text-red-700">Remove</button>
                </div>
              </div>
            ))}

            <div className="grid gap-2 sm:grid-cols-2">
              <label className="text-sm">Tests (comma separated)
                <input className="mt-1 w-full rounded border px-2 py-1" value={note.tests.join(", ")} onChange={(e) => setNote((n) => ({ ...n, tests: e.target.value.split(",").map((t) => t.trimStart()) }))} />
              </label>
              <label className="text-sm">Follow-up after (days)
                <input className="mt-1 w-full rounded border px-2 py-1" type="number" min={1} value={note.followUpDays ?? ""} onChange={(e) => setNote((n) => ({ ...n, followUpDays: e.target.value ? Number(e.target.value) : null }))} />
              </label>
            </div>
          </div>
        )}
      </div>

      {shownNote.items.length > 0 && locale && (
        <div className="rounded-xl border bg-white p-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-lg font-semibold">What the patient will hear ({locale.meta.englishName})</h3>
            <button onClick={() => speak(segs)} className="rounded-lg bg-slate-800 px-3 py-1.5 text-white">▶ Play</button>
          </div>
          <p className="mt-2 text-lg leading-relaxed">{segs.map((x) => x.text).join(" ")}</p>
          <p className="mt-1 text-xs text-slate-500">Built only from the fields above using fixed phrases from locales/{visit.lang}/rx.json. Medicine names stay in English.</p>
        </div>
      )}

      {!signed && (
        <div className="flex flex-wrap items-end gap-3 rounded-xl border-2 border-teal-700 bg-teal-50 p-4">
          <label className="text-sm">Doctor PIN <span className="text-slate-500">(demo PIN: 1234)</span>
            <input className="mt-1 block w-32 rounded border px-2 py-1 text-lg tracking-widest" type="password" inputMode="numeric" value={pin} onChange={(e) => setPin(e.target.value)} />
          </label>
          <button onClick={sign} disabled={!pin || !note.items.some((i) => i.medicine)} className="rounded-lg bg-teal-700 px-5 py-2 text-lg font-semibold text-white disabled:opacity-40">
            ✍ Sign &amp; send to patient
          </button>
          <p className="text-xs text-slate-600">After signing, the record is read-only. Only signed content reaches the patient.</p>
        </div>
      )}
      {error && <p className="rounded bg-red-100 px-3 py-2 text-red-800">{error}</p>}
    </div>
  );
}

function RxTable({ items }: { items: RxItem[] }) {
  return (
    <table className="w-full text-left text-sm">
      <thead className="text-slate-500"><tr><th>Medicine</th><th>Dose</th><th>When</th><th>Food</th><th>Days</th></tr></thead>
      <tbody>
        {items.map((it, i) => (
          <tr key={i} className="border-t">
            <td className="py-1 font-semibold">{it.medicine} {it.strength}</td>
            <td>{it.dose === "0.5" ? "½" : it.dose} tab</td>
            <td>{it.times.map((t) => TIME_ICON[t]).join(" ")} {it.times.join(", ")}</td>
            <td>{it.food ? `${it.food} food` : "—"}</td>
            <td>{it.days ?? "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
