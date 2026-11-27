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
