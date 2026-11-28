// Rule-based intake extraction. Works with no API keys, using the word lists in
// locales/<lang>/lexicon.json. It never infers anything that was not said.
import type { Answer, AnswerKey, FollowUpAnswer, ListStatus, Match, Summary } from "./types";

export interface TermGroup {
  en: string;
  terms: string[];
}

export interface Lexicon {
  symptoms: TermGroup[];
  dangerSigns: TermGroup[];
  medicines: TermGroup[];
  medicineWords: string[];
  allergyTerms: TermGroup[];
  negatives: string[];
  durationUnits: { unit: string; prefixes: string[] }[];
  numbers: Record<string, number>;
  relativeDurations: { terms: string[]; value: number; unit: string }[];
  /** From locales/<lang>/followups.json, when present. */
  followUps?: FollowUps;
}

export interface FollowUpQuestion {
  id: string;
  /** The symptom ("en" in lexicon.json) this question belongs to. */
  for: string;
  /** What the patient hears. */
  ask: string;
  /** What the doctor reads. */
  en: string;
  /** A "yes" raises the doctor's danger alert with this label. Alert only, never advice. */
  alertIfYes?: string;
}

export interface FollowUps {
  yes: string[];
  no: string[];
  unsure: string[];
  questions: FollowUpQuestion[];
}

/** Keep the visit short for elderly patients. */
export const MAX_FOLLOW_UPS_PER_COMPLAINT = 2;
export const MAX_FOLLOW_UPS = 3;

const EN_NUMBERS: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, fifteen: 15, twenty: 20, thirty: 30, a: 1, an: 1,
};

// Telugu (౦-౯) and Devanagari (०-९) digits → ASCII
function asciiDigits(s: string): string {
  return s
    .replace(/[౦-౯]/g, (d) => String(d.charCodeAt(0) - 0x0c66))
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966));
}

export function normalize(s: string): string {
  return asciiDigits(s.normalize("NFC").toLowerCase())
    .replace(/[.,!?;:'"()\-–—।॥]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const isLatin = (t: string) => /^[\x00-\x7f]+$/.test(t);
const squash = (s: string) => normalize(s).replace(/\s/g, "");
const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** Indic terms match anywhere (spaces ignored); Latin terms match whole words only. */
export function hasTerm(text: string, term: string): boolean {
  const n = normalize(text);
  if (isLatin(term)) {
    const words = normalize(term).split(" ").map(escapeRe).join("\\s*");
    return new RegExp(`(^|[^a-z0-9])${words}($|[^a-z0-9])`).test(n);
  }
  return squash(text).includes(squash(term));
}

export function findTerms(text: string, groups: TermGroup[]): Match[] {
  const out: Match[] = [];
  for (const g of groups) {
    const t = g.terms.find((term) => hasTerm(text, term));
    if (t && !out.some((m) => m.en === g.en)) out.push({ en: g.en, matched: t });
  }
  return out;
}

function parseNumber(token: string, lex: Lexicon): number | null {
  if (/^\d+(\.\d+)?$/.test(token)) return Number(token);
  return lex.numbers[token] ?? EN_NUMBERS[token] ?? null;
}

export function findDuration(text: string, lex: Lexicon): Summary["duration"] {
  const tokens = normalize(text).split(" ");
  for (let i = 0; i < tokens.length; i++) {
    // A digit glued to the unit, e.g. "2రోజుల" or "2days"
    const glued = tokens[i].match(/^(\d+)(.+)$/);
    const word = glued ? glued[2] : tokens[i];
    const unit = lex.durationUnits.find((u) => u.prefixes.some((p) => word.startsWith(p.toLowerCase())));
    if (!unit) continue;
    let value: number | null = glued ? Number(glued[1]) : null;
    for (let j = i - 1; value === null && j >= Math.max(0, i - 2); j--) value = parseNumber(tokens[j], lex);
    const start = glued ? i : Math.max(0, i - 2);
    return { value: value ?? 1, unit: unit.unit, matched: tokens.slice(start, i + 1).join(" ") };
  }
  for (const r of lex.relativeDurations) {
    const t = r.terms.find((term) => hasTerm(text, term));
    if (t) return { value: r.value, unit: r.unit, matched: t };
  }
  return null;
}

function listStatus(
  text: string,
  groups: TermGroup[],
  lex: Lexicon,
  genericWords: string[],
): { status: ListStatus; items: Match[] } {
  const items = findTerms(text, groups);
  if (items.length) return { status: "some", items };
  if (!text.trim()) return { status: "unknown", items };
  if (lex.negatives.some((n) => hasTerm(text, n))) return { status: "none", items };
  if (genericWords.some((w) => hasTerm(text, w))) {
    return { status: "some", items: [{ en: "yes (see patient's words)", matched: "" }] };
  }
  return { status: "unknown", items };
}

/** Reads a spoken yes/no answer. Anything not clearly yes or no stays "unclear": never guess. */
export function readYesNo(text: string, fu: FollowUps): FollowUpAnswer["answer"] {
  if (!text.trim()) return "unclear";
  if (fu.unsure.some((t) => hasTerm(text, t))) return "unclear";
  if (fu.no.some((t) => hasTerm(text, t))) return "no";
  if (fu.yes.some((t) => hasTerm(text, t))) return "yes";
  return "unclear";
}

/**
 * Problem-specific questions for these complaints. Each complaint's red-flag questions
 * come first, and complaints take turns, so with several complaints each gets asked about.
 */
export function followUpsFor(complaints: Match[], fu: FollowUps | undefined): FollowUpQuestion[] {
  if (!fu) return [];
  const perComplaint = complaints.map((c) => {
    const qs = fu.questions.filter((q) => q.for === c.en);
    return [...qs.filter((q) => q.alertIfYes), ...qs.filter((q) => !q.alertIfYes)].slice(0, MAX_FOLLOW_UPS_PER_COMPLAINT);
  });
  const out: FollowUpQuestion[] = [];
  for (let round = 0; round < MAX_FOLLOW_UPS_PER_COMPLAINT; round++) {
    for (const qs of perComplaint) if (qs[round]) out.push(qs[round]);
  }
  return out.slice(0, MAX_FOLLOW_UPS);
}

const plural = (v: number, unit: string) => `${v} ${unit}${v === 1 ? "" : "s"}`;

function describeList(label: string, l: { status: ListStatus; items: Match[] }): string {
  if (l.status === "none") return `${label}: none reported.`;
  if (l.status === "some") return `${label}: ${l.items.map((i) => i.en).join(", ")}.`;
  return `${label}: not stated.`;
}

export function extractIntake(answers: Partial<Record<AnswerKey, Answer>>, lex: Lexicon): Summary {
  const problem = answers.problem?.text ?? "";
  const all = Object.values(answers).map((a) => a?.text ?? "").join(" . ");

  const complaints = findTerms(problem + " . " + (answers.duration?.text ?? ""), lex.symptoms);
  const duration = findDuration(problem, lex) ?? findDuration(answers.duration?.text ?? "", lex);

  // The problem answer can already mention medicines ("I take BP tablets").
  const medsFromProblem = findTerms(problem, lex.medicines);
  const medicines = medsFromProblem.length && !answers.medicines
    ? { status: "some" as const, items: medsFromProblem }
    : listStatus(answers.medicines?.text ?? "", lex.medicines, lex, lex.medicineWords);
  const allergies = listStatus(answers.allergies?.text ?? "", lex.allergyTerms, lex, ["allergy", "అలర్జీ", "एलर्जी"]);
  // "I have an allergy" with nothing recognisable is still a yes the doctor must see.
  if (allergies.status === "some" && !allergies.items.length) allergies.items.push({ en: "yes (see patient's words)", matched: "" });

  const dangerSigns = findTerms(all, lex.dangerSigns);

  const questions = followUpsFor(complaints, lex.followUps);
  const followUps: FollowUpAnswer[] = [];
  for (const q of questions) {
    const a = answers[`fu.${q.id}`];
    if (!a) continue;
    const answer = readYesNo(a.text, lex.followUps!);
    followUps.push({ id: q.id, question: q.en, answer, words: a.text });
    if (answer === "yes" && q.alertIfYes && !dangerSigns.some((d) => d.en === q.alertIfYes)) {
      dangerSigns.push({ en: q.alertIfYes, matched: a.text });
    }
  }

  // Order: how long, then the problem-specific questions, then medicines and allergies.
  const missing: AnswerKey[] = [];
  if (!duration && !answers.duration) missing.push("duration");
  for (const q of questions) if (!answers[`fu.${q.id}`]) missing.push(`fu.${q.id}`);
  if (medicines.status === "unknown" && !answers.medicines) missing.push("medicines");
  if (allergies.status === "unknown" && !answers.allergies) missing.push("allergies");

  const complaintText = complaints.length
    ? complaints.map((c) => c.en).join(", ")
    : "Complaint not recognised (see patient's words)";
  const englishSummary = [
    `${complaintText[0].toUpperCase()}${complaintText.slice(1)}${duration ? ` for ${plural(duration.value, duration.unit)}` : ""}.`,
    ...followUps.map((f) => `${f.question} ${f.answer === "yes" ? "Yes" : f.answer === "no" ? "No" : "Unclear (see patient's words)"}.`),
    describeList("Current medicines", medicines),
    describeList("Allergies", allergies),
  ].join(" ");

  return { complaints, duration, medicines, allergies, dangerSigns, followUps, missing, englishSummary };
}

/**
 * No-key reading of one free answer in a consultation: yes/no, problems, how long and
 * danger words, in English for the doctor. Says only what was matched; never guesses.
 */
export function gistOf(text: string, lex: Lexicon): string {
  const parts: string[] = [];
  if (lex.followUps) {
    const yn = readYesNo(text, lex.followUps);
    if (yn !== "unclear") parts.push(yn === "yes" ? "Yes" : "No");
  }
  for (const c of findTerms(text, lex.symptoms)) parts.push(c.en);
  const d = findDuration(text, lex);
  if (d) parts.push(plural(d.value, d.unit));
  for (const m of findTerms(text, lex.medicines)) parts.push(m.en);
  for (const dg of findTerms(text, lex.dangerSigns)) {
    const i = parts.indexOf(dg.en);
    if (i >= 0) parts[i] = `⚠ ${dg.en}`;
    else parts.push(`⚠ ${dg.en}`);
  }
  return parts.length ? parts.join(" · ") : "Not understood without translation (see the patient's words)";
}
