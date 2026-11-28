import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { extractIntake, type Lexicon } from "../lib/extract";
import { buildRxSegments, parsePrescription } from "../lib/rx";
import { signedContentHash, stableStringify } from "../lib/server/store";
import type { Note, RxPhrases } from "../lib/types";

const lex = (l: string) => JSON.parse(readFileSync(`locales/${l}/lexicon.json`, "utf8")) as Lexicon;
const rx = (l: string) => JSON.parse(readFileSync(`locales/${l}/rx.json`, "utf8")) as RxPhrases;

test("Telugu: Ramaiah's demo sentence → chest pain, 2 days, BP tablets, danger sign", () => {
  const s = extractIntake({ problem: { text: "రెండు రోజుల నుండి ఛాతీ లో నొప్పి, బీపీ మాత్రలు వాడుతున్నాను" } }, lex("te"));
  assert.deepEqual(s.complaints.map((c) => c.en), ["chest pain"]);
  assert.deepEqual(s.duration && [s.duration.value, s.duration.unit], [2, "day"]);
  assert.equal(s.medicines.status, "some");
  assert.deepEqual(s.medicines.items.map((m) => m.en), ["BP tablets"]);
  assert.deepEqual(s.dangerSigns.map((d) => d.en), ["chest pain"]);
  assert.deepEqual(s.missing, ["allergies"]); // only asks what is missing
});

test("Telugu: spacing variants, digits and code-mixed Latin BP", () => {
  const s = extractIntake({ problem: { text: "3 రోజుల నుండి జ్వరం తలనొప్పి BP మాత్రలు" } }, lex("te"));
  assert.deepEqual(s.complaints.map((c) => c.en).sort(), ["fever", "headache"]);
  assert.equal(s.duration?.value, 3);
  assert.equal(s.medicines.status, "some");
  assert.equal(s.dangerSigns.length, 0);
});

test("Telugu: fever for three days (Round 1 example) asks medicines and allergies", () => {
  const s = extractIntake({ problem: { text: "మూడు రోజుల నుండి జ్వరం, తల నొప్పి" } }, lex("te"));
  assert.equal(s.duration?.value, 3);
  assert.deepEqual(s.missing, ["medicines", "allergies"]);
});

test("Telugu: negatives mean none; unknown answers stay unknown", () => {
  const s = extractIntake(
    { problem: { text: "దగ్గు" }, duration: { text: "ఒక వారం" }, medicines: { text: "ఏమీ లేదు" }, allergies: { text: "ఏ అలర్జీ లేదు" } },
    lex("te"),
  );
  assert.deepEqual(s.duration && [s.duration.value, s.duration.unit], [1, "week"]);
  assert.equal(s.medicines.status, "none");
  assert.equal(s.allergies.status, "none");
  assert.deepEqual(s.missing, []);
  assert.match(s.englishSummary, /Cough for 1 week\. Current medicines: none reported\. Allergies: none reported\./);
});

test("Telugu: breathlessness phrase containing 'లేదు' is still a danger sign", () => {
  const s = extractIntake({ problem: { text: "ఊపిరి ఆడటం లేదు" } }, lex("te"));
  assert.deepEqual(s.dangerSigns.map((d) => d.en), ["breathlessness"]);
});

test("Hindi and English demo sentences", () => {
  const h = extractIntake({ problem: { text: "दो दिन से सीने में दर्द है, बीपी की गोली लेता हूँ" } }, lex("hi"));
  assert.deepEqual(h.dangerSigns.map((d) => d.en), ["chest pain"]);
  assert.equal(h.duration?.value, 2);
  assert.equal(h.medicines.status, "some");
  const e = extractIntake({ problem: { text: "I have had chest pain for two days. I take BP tablets." } }, lex("en"));
  assert.deepEqual(e.dangerSigns.map((d) => d.en), ["chest pain"]);
  assert.equal(e.duration?.value, 2);
});

test("English 'no' does not match inside words like 'noppi'", () => {
  const s = extractIntake({ problem: { text: "x" }, medicines: { text: "tala noppi" } }, lex("te"));
  assert.notEqual(s.medicines.status, "none");
});

test("Prescription parser: demo dictation", () => {
  const p = parsePrescription(
    "Amlodipine 5 mg once daily in the morning after food for 30 days. Paracetamol 500 milligrams twice a day after food for 3 days. Tests: ECG, lipid profile. Follow up after 2 weeks.",
  );
  assert.deepEqual(p.items, [
    { medicine: "Amlodipine", strength: "5 mg", dose: "1", times: ["morning"], food: "after", days: 30 },
    { medicine: "Paracetamol", strength: "500 mg", dose: "1", times: ["morning", "night"], food: "after", days: 3 },
  ]);
  assert.deepEqual(p.tests, ["ECG", "lipid profile"]);
  assert.equal(p.followUpDays, 14);
});

test("Prescription parser: half tablet, before food, thrice daily", () => {
  const [it] = parsePrescription("Tablet Metformin 500 mg half tablet three times a day before food for one week").items;
  assert.equal(it.medicine, "Metformin");
  assert.equal(it.dose, "0.5");
  assert.deepEqual(it.times, ["morning", "afternoon", "night"]);
  assert.equal(it.food, "before");
  assert.equal(it.days, 7);
});

const NOTE: Note = {
  items: [{ medicine: "Amlodipine", strength: "5 mg", dose: "1", times: ["morning"], food: "after", days: 30 }],
  tests: ["ECG"],
  followUpDays: 14,
};

test("Telugu read-back uses only signed fields and fixed phrases", () => {
  const text = buildRxSegments(NOTE, "te", rx("te")).map((s) => s.text).join(" ");
  assert.equal(text, "డాక్టర్ గారు రాసిన మందులు ఇవి. Amlodipine 5 mg ఒక మాత్ర ఉదయం అన్నం తిన్న తర్వాత ముప్పై రోజులు వేసుకోండి. చేయించుకోవలసిన పరీక్షలు: ECG పద్నాలుగు రోజుల తర్వాత మళ్ళీ రండి.");
});

test("Signature: any one-character change breaks the hash", () => {
  const v = { id: "v1", serial: 14, date: "2026-11-28", lang: "te" };
  const sig = { doctorId: "dr-rao", doctorName: "Dr. K. Rao", department: "General Medicine", registrationNumber: "X", signedAt: "2026-11-28T10:00:00Z" };
  const h = signedContentHash(v, NOTE, sig);
  assert.equal(h, signedContentHash(v, structuredClone(NOTE), sig));
  const tampered = structuredClone(NOTE);
  tampered.items[0].strength = "6 mg";
  assert.notEqual(h, signedContentHash(v, tampered, sig));
  assert.equal(stableStringify({ b: 1, a: [2, { d: 3, c: 4 }] }), '{"a":[2,{"c":4,"d":3}],"b":1}');
});

// --- Problem-specific follow-up questions ---
const lexFu = (l: string) => ({ ...lex(l), followUps: JSON.parse(readFileSync(`locales/${l}/followups.json`, "utf8")) });

test("Follow-ups: questions depend on the problem", () => {
  const chest = extractIntake({ problem: { text: "రెండు రోజుల నుండి ఛాతీ లో నొప్పి, బీపీ మాత్రలు వాడుతున్నాను" } }, lexFu("te"));
  assert.deepEqual(chest.missing, ["fu.chest.spread", "fu.chest.sweat", "allergies"]);
  const fever = extractIntake({ problem: { text: "మూడు రోజుల నుండి జ్వరం" } }, lexFu("te"));
  assert.deepEqual(fever.missing, ["fu.fever.chills", "fu.fever.rash", "medicines", "allergies"]);
  const cold = extractIntake({ problem: { text: "జలుబు" } }, lexFu("te"));
  assert.deepEqual(cold.missing, ["duration", "medicines", "allergies"]); // no extra questions for a cold
});

test("Follow-ups: at most 3, red flags first, each problem gets a turn", () => {
  const s = extractIntake({ problem: { text: "fever and cough and headache" } }, lexFu("en"));
  assert.deepEqual(s.missing, ["duration", "fu.fever.chills", "fu.head.sudden", "fu.cough.blood", "medicines", "allergies"]);
});

test("Follow-ups: yes / no / unclear, alert on a red-flag yes, shown in the summary", () => {
  const s = extractIntake(
    {
      problem: { text: "రెండు రోజుల నుండి దగ్గు" },
      "fu.cough.phlegm": { text: "లేదు" },
      "fu.cough.blood": { text: "అవును, కొంచెం రక్తం కనిపిస్తోంది" },
    },
    lexFu("te"),
  );
  assert.deepEqual(s.followUps?.map((f) => [f.id, f.answer]), [["cough.blood", "yes"], ["cough.phlegm", "no"]]);
  assert.ok(s.dangerSigns.some((d) => d.en === "coughing blood"));
  assert.match(s.englishSummary, /Blood in the phlegm\? Yes\./);
  const unsure = extractIntake({ problem: { text: "दो दिन से खाँसी" }, "fu.cough.blood": { text: "पता नहीं" } }, lexFu("hi"));
  assert.equal(unsure.followUps?.[0]?.answer, "unclear"); // "don't know" is never read as "no"
  assert.equal(unsure.dangerSigns.length, 0);
});

test("Follow-ups: every question belongs to a known symptom in the same language", () => {
  for (const l of ["te", "hi", "en"]) {
    const L = lexFu(l);
    const symptoms = new Set(L.symptoms.map((s: { en: string }) => s.en));
    for (const q of L.followUps.questions) assert.ok(symptoms.has(q.for), `${l}: ${q.id} is for unknown symptom "${q.for}"`);
  }
});

// --- Consultation: no-key reading of a free patient reply ---
import { gistOf } from "../lib/extract";

test("Consultation gist: yes/no, problems, duration and danger words, never a guess", () => {
  assert.equal(gistOf("అవును, మూడు రోజుల నుండి జ్వరం", lexFu("te")), "Yes · fever · 3 days");
  assert.equal(gistOf("లేదు", lexFu("te")), "No");
  assert.match(gistOf("ఛాతీ లో నొప్పి ఉంది", lexFu("te")), /⚠ chest pain/);
  assert.match(gistOf("ఏదో చెప్పాను", lexFu("te")), /Not understood/);
});

// --- Fuzzy matching (speech-recognition spelling errors) ---
import { hasTermFuzzy } from "../lib/extract";

test("Fuzzy: catches recognition errors, not look-alike words", () => {
  assert.ok(hasTermFuzzy("జువరమ్ తో పాటు చలి", "జ్వరం")); // real Whisper output
  assert.ok(hasTermFuzzy("తల నుప్పి వస్తోంది", "తల నొప్పి"));
  assert.ok(hasTermFuzzy("बुकार है", "बुखार"));
  assert.ok(hasTermFuzzy("I have fevar", "fever"));
  assert.ok(!hasTermFuzzy("దగ్గర్లో ఆసుపత్రి ఉందా", "దగ్గు")); // "near", not "cough"
  assert.ok(!hasTermFuzzy("I could not come", "cold"));
  assert.ok(!hasTermFuzzy("my week was busy", "weak"));
  const hi = lex("hi");
  assert.deepEqual(extractIntake({ problem: { text: "सिरदर्द है तीन दिन से" } }, hi).complaints.map((c) => c.en), ["headache"]); // not "cold"
});

test("Accuracy on the evaluation set stays high (tests/eval)", async () => {
  const { score } = await import("./eval/score");
  const s = score(true);
  assert.ok(s.recall >= 0.9, `recall ${s.recall}`);
  assert.ok(s.precision >= 0.97, `precision ${s.precision}`);
  assert.equal(s.falseAlarmRate, 0);
});
