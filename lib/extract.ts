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
  /** Words that look like a symptom to fuzzy matching but are not (e.g. దగ్గర "near" vs దగ్గు "cough"). */
  fuzzyExclude?: string[];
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

/* ---------- fuzzy matching (speech-recognition spelling errors) ---------- */

// Letters speech recognition often swaps (aspirated/plain, retroflex/dental, ళ/ల …) fold to one.
const FOLD: Record<string, string> = {
  ళ: "ల", ఱ: "ర", ణ: "న", ఛ: "చ", ఖ: "క", ఘ: "గ", ఝ: "జ", ఠ: "త", ట: "త", ఢ: "ద", డ: "ద", థ: "త", ధ: "ద", ఫ: "ప", భ: "బ", శ: "స", ష: "స",
  ఆ: "అ", ఈ: "ఇ", ఊ: "ఉ", ఏ: "ఎ", ఓ: "ఒ",
  ख: "क", घ: "ग", छ: "च", झ: "ज", ठ: "त", ट: "त", ढ: "द", ड: "द", थ: "त", ध: "द", फ: "प", भ: "ब", श: "स", ष: "स", ण: "न",
  आ: "अ", ई: "इ", ऊ: "उ", ऐ: "ए", औ: "ओ",
};
// Vowel signs, virama, anusvara/visarga/candrabindu, nukta: dropped.
const MARKS = /[\u0C00-\u0C03\u0C3C\u0C3E-\u0C56\u0C62\u0C63\u0900-\u0903\u093A-\u094F\u0962\u0963\u200C\u200D]/g;

/** Consonant skeleton of Indic text: no vowel signs, folded letters, doubled letters collapsed. */
export function skeleton(s: string): string {
  const folded = [...squash(s).normalize("NFD").replace(MARKS, "")].map((c) => FOLD[c] ?? c).join("");
  return folded.replace(/(.)\1+/gu, "$1");
}

/** Optimal-string-alignment distance (edits incl. one adjacent swap), capped at 3. */
function editDistance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 2) return 3;
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++)
    for (let j = 1; j <= b.length; j++) {
      d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
  return d[a.length][b.length];
}

/** One heard English word vs one word-list word: short words must be exact (could ≠ cold, week ≠ weak). */
function closeWord(heard: string, want: string): boolean {
  if (heard === want) return true;
  const d = editDistance(heard, want);
  if (want.length >= 9) return d <= 2;
  if (want.length >= 5) return d <= 1;
  // 4 letters: only an adjacent swap (pian → pain)
  return want.length === 4 && heard.length === 4 && d === 1 && [...heard].sort().join("") === [...want].sort().join("");
}

type Hit = { quality: number; start: number; end: number };

/**
 * Best place the term occurs in the tokens, allowing speech-recognition spelling errors.
 * quality 3 = exact, 2 = same skeleton / close spelling, 1 = skeleton plus a short ending.
 */
function matchTerm(tokens: string[], term: string, exclude: string[]): Hit | null {
  const n = normalize(term).split(" ").length;
  let best: Hit | null = null;
  const take = (h: Hit) => {
    if (!best || h.quality > best.quality) best = h;
  };
  if (isLatin(term)) {
    const want = normalize(term).split(" ");
    for (let k = 1; k <= n + 1; k++)
      for (let i = 0; i + k <= tokens.length; i++)
        if (hasTerm(tokens.slice(i, i + k).join(" "), term)) take({ quality: 3, start: i, end: i + k });
    if (best) return best;
    for (let i = 0; i + n <= tokens.length; i++) if (want.every((w, k) => closeWord(tokens[i + k], w))) take({ quality: 2, start: i, end: i + n });
    return best;
  }
  const exact = squash(term);
  const want = skeleton(term);
  for (let k = 1; k <= n + 1; k++) {
    for (let i = 0; i + k <= tokens.length; i++) {
      const raw = tokens.slice(i, i + k).join("");
      if (squash(raw).includes(exact)) {
        take({ quality: 3, start: i, end: i + k });
        continue;
      }
      if (want.length < 2 || exclude.some((x) => squash(raw).startsWith(squash(x)))) continue;
      const got = skeleton(raw);
      // Same skeleton; or (longer terms) the term plus a short ending like తో/లో/గా attached to
      // its last word. An ending is never a separate word, so spanning extra words needs an exact match.
      if (got === want) take({ quality: 2, start: i, end: i + k });
      else if (k <= n && want.length >= 3 && got.startsWith(want) && got.length - want.length <= 2) take({ quality: 1, start: i, end: i + k });
    }
  }
  return best;
}

/** Does the text contain the term, allowing speech-recognition spelling errors? */
export function hasTermFuzzy(text: string, term: string, exclude: string[] = []): boolean {
  return hasTerm(text, term) || matchTerm(normalize(text).split(" ").filter(Boolean), term, exclude) !== null;
}

export function findTerms(text: string, groups: TermGroup[], fuzzy = false, exclude: string[] = []): Match[] {
  if (!fuzzy) {
    const out: Match[] = [];
    for (const g of groups) {
      const t = g.terms.find((term) => hasTerm(text, term));
      if (t && !out.some((m) => m.en === g.en)) out.push({ en: g.en, matched: t });
    }
    return out;
  }
  // Fuzzy: each group's best hit; when two groups claim the same words, the closer match wins
  // (e.g. "सिरदर्द" is headache exactly, not सर्दी "cold" plus an ending).
  const tokens = normalize(text).split(" ").filter(Boolean);
  const hits: (Hit & { en: string; matched: string })[] = [];
  for (const g of groups) {
    let best: (Hit & { matched: string }) | null = null;
    for (const term of g.terms) {
      const h = hasTerm(text, term) ? matchTerm(tokens, term, exclude) ?? { quality: 3, start: -1, end: -1 } : matchTerm(tokens, term, exclude);
      if (h && (!best || h.quality > best.quality)) best = { ...h, matched: term };
    }
    if (best && !hits.some((m) => m.en === g.en)) hits.push({ ...best, en: g.en });
  }
  const overlaps = (a: Hit, b: Hit) => a.start >= 0 && b.start >= 0 && a.start < b.end && b.start < a.end;
  return hits
    .filter((h) => !hits.some((o) => o !== h && o.quality > h.quality && overlaps(o, h)))
    .map(({ en, matched }) => ({ en, matched }));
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
  fuzzy = false,
): { status: ListStatus; items: Match[] } {
  const items = findTerms(text, groups, fuzzy, lex.fuzzyExclude);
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

export function extractIntake(
  answers: Partial<Record<AnswerKey, Answer>>,
  lex: Lexicon,
  { fuzzy = true }: { fuzzy?: boolean } = {},
): Summary {
  const find = (text: string, groups: TermGroup[]) => findTerms(text, groups, fuzzy, lex.fuzzyExclude);
  const problem = answers.problem?.text ?? "";
  const all = Object.values(answers).map((a) => a?.text ?? "").join(" . ");

  const complaints = find(problem + " . " + (answers.duration?.text ?? ""), lex.symptoms);
  const duration = findDuration(problem, lex) ?? findDuration(answers.duration?.text ?? "", lex);

  // The problem answer can already mention medicines ("I take BP tablets").
  const medsFromProblem = find(problem, lex.medicines);
  const medicines = medsFromProblem.length && !answers.medicines
    ? { status: "some" as const, items: medsFromProblem }
    : listStatus(answers.medicines?.text ?? "", lex.medicines, lex, lex.medicineWords, fuzzy);
  const allergies = listStatus(answers.allergies?.text ?? "", lex.allergyTerms, lex, ["allergy", "అలర్జీ", "एलर्जी"], fuzzy);
  // "I have an allergy" with nothing recognisable is still a yes the doctor must see.
  if (allergies.status === "some" && !allergies.items.length) allergies.items.push({ en: "yes (see patient's words)", matched: "" });

  const dangerSigns = find(all, lex.dangerSigns);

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
  const find = (groups: TermGroup[]) => findTerms(text, groups, true, lex.fuzzyExclude);
  for (const c of find(lex.symptoms)) parts.push(c.en);
  const d = findDuration(text, lex);
  if (d) parts.push(plural(d.value, d.unit));
  for (const m of find(lex.medicines)) parts.push(m.en);
  for (const dg of find(lex.dangerSigns)) {
    const i = parts.indexOf(dg.en);
    if (i >= 0) parts[i] = `⚠ ${dg.en}`;
    else parts.push(`⚠ ${dg.en}`);
  }
  return parts.length ? parts.join(" · ") : "Not understood without translation (see the patient's words)";
}
