// COPIED from lib/rx.ts by scripts/sync-shared.js. Do not edit here.
// Turns the doctor's spoken English prescription into structured items, and turns
// a SIGNED note into patient-language speech using fixed templates (no API keys).
import type { Note, RxItem, RxPhrases, TimeOfDay } from "./types";

const WORD_NUM: Record<string, number> = {
  one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  fourteen: 14, fifteen: 15, twenty: 20, thirty: 30, a: 1,
};
const num = (s: string) => (/^\d+$/.test(s) ? Number(s) : WORD_NUM[s.toLowerCase()] ?? null);

const STOP = new Set(["tablet", "tab", "tabs", "capsule", "cap", "syrup", "injection", "give", "take", "start", "and", "then", "also", "of"]);

function parseItem(chunk: string): RxItem | null {
  const c = chunk.toLowerCase().replace(/milligrams?/g, "mg").replace(/micrograms?/g, "mcg").replace(/millilitres?|milliliters?/g, "ml");
  const strengthM = c.match(/(\d+(?:\.\d+)?)\s*(mg|mcg|ml|g|iu|units?)\b/);
  const freqM = c.match(/\b(once|twice|thrice|three times|two times|od|bd|tds|tid|morning|night|afternoon)\b/);
  if (!strengthM && !freqM) return null;

  const nameEnd = strengthM?.index ?? freqM?.index ?? c.length;
  const words = chunk.slice(0, nameEnd).trim().split(/\s+/).filter((w) => w && !STOP.has(w.toLowerCase()));
  const medicine = words.slice(-3).join(" ").replace(/[^\p{L}\p{N} -]/gu, "");
  if (!medicine) return null;

  const doseM = c.match(/\b(half|one|two|1|2|½)\s*(tablet|tab|capsule|cap)/);
  const dose = !doseM ? "1" : ["half", "½"].includes(doseM[1]) ? "0.5" : String(num(doseM[1]) ?? 1);

  const times: TimeOfDay[] = [];
  if (/\bmorning\b|breakfast/.test(c)) times.push("morning");
  if (/\bafternoon\b|\bnoon\b|lunch/.test(c)) times.push("afternoon");
  if (/\bnight\b|evening|bedtime|dinner/.test(c)) times.push("night");
  if (!times.length) {
    if (/\b(thrice|three times|tds|tid)\b/.test(c)) times.push("morning", "afternoon", "night");
    else if (/\b(twice|two times|bd)\b/.test(c)) times.push("morning", "night");
    else if (/\b(once|od)\b/.test(c)) times.push("morning");
  }

  const food: RxItem["food"] = /\bbefore (food|meals?|eating|breakfast|lunch|dinner)|empty stomach/.test(c)
    ? "before"
    : /\bafter (food|meals?|eating|breakfast|lunch|dinner)/.test(c) ? "after" : "";

  const daysM = c.match(/\bfor (\w+) (day|week|month)s?\b/);
  const n = daysM ? num(daysM[1]) : null;
  const days = n === null ? null : n * (daysM![2] === "week" ? 7 : daysM![2] === "month" ? 30 : 1);

  return {
    medicine: medicine[0].toUpperCase() + medicine.slice(1),
    strength: strengthM ? `${strengthM[1]} ${strengthM[2]}` : "",
    dose,
    times,
    food,
    days,
  };
}

export function parsePrescription(text: string): { items: RxItem[]; tests: string[]; followUpDays: number | null } {
  const lower = text.toLowerCase();
  const tests: string[] = [];
  const testM = text.match(/\b(?:tests?|investigations?)\s*(?:are|is|:)?\s*([^.]+)/i);
  if (testM) tests.push(...testM[1].split(/,| and /i).map((t) => t.trim().replace(/^(an?|the)\s+/i, "")).filter(Boolean));
  const fuM = lower.match(/\b(?:follow[- ]?up|review|come back)\b[^.]*?\b(?:after|in)\s+(\w+)\s+(day|week|month)s?/);
  const fuN = fuM ? num(fuM[1]) : null;
  const followUpDays = fuN === null ? null : fuN * (fuM![2] === "week" ? 7 : fuM![2] === "month" ? 30 : 1);

  const items = text
    .split(/[.;\n]|\bthen\b|\bnext\b|\bsecond\b|\bthird\b/i)
    .filter((s) => !/\b(tests?|investigations?|follow[- ]?up|review|come back)\b/i.test(s))
    .map(parseItem)
    .filter((x): x is RxItem => x !== null);
  return { items, tests, followUpDays };
}

/** One piece of speech: a recorded clip if the team recorded one, else browser TTS. */
export interface Seg {
  text: string;
  lang: string;
  clip?: string;
  audioUrl?: string;
}

export function numberSegs(n: number, lang: string, rx: RxPhrases): Seg[] {
  const k = String(n);
  if (rx.numbers[k]) return [{ text: rx.numbers[k], lang, clip: `num.${k}` }];
  if (!Object.keys(rx.numbers).length) return [{ text: k, lang }];
  // Unknown number word: say it digit by digit ("1 7").
  return k.split("").map((d) => ({ text: rx.numbers[d] ?? d, lang, clip: `num.${d}` }));
}

/** Patient-language speech built ONLY from the signed structured note. */
export function buildRxSegments(note: Note, lang: string, rx: RxPhrases): Seg[] {
  const segs: Seg[] = [{ text: rx.intro, lang, clip: "rx.intro" }];
  for (const it of note.items) {
    segs.push({ text: `${it.medicine} ${it.strength}`.trim(), lang: "en" });
    if (rx.dose[it.dose]) segs.push({ text: rx.dose[it.dose], lang, clip: `rx.dose.${it.dose}` });
    for (const t of it.times) segs.push({ text: rx.times[t], lang, clip: `rx.time.${t}` });
    if (it.food) segs.push({ text: rx.food[it.food], lang, clip: `rx.food.${it.food}` });
    if (it.days) segs.push(...numberSegs(it.days, lang, rx), { text: rx.daysSuffix, lang, clip: "rx.daysSuffix" });
    segs.push({ text: rx.take, lang, clip: "rx.take" });
  }
  if (note.tests.length) {
    segs.push({ text: rx.tests, lang, clip: "rx.tests" }, { text: note.tests.join(", "), lang: "en" });
  }
  if (note.followUpDays) {
    segs.push(...numberSegs(note.followUpDays, lang, rx), { text: rx.followUpSuffix, lang, clip: "rx.followUpSuffix" });
  }
  return segs.filter((s) => s.text.trim() && s.text.trim() !== ".");
}

/** Every fixed phrase a team member can record, so Telugu plays on PCs with no Telugu voice. */
export function clipList(speech: Record<string, string>, rx: RxPhrases, followUps: { id: string; ask: string }[] = []): { key: string; text: string }[] {
  const out = Object.entries(speech).map(([k, text]) => ({ key: `p.${k}`, text }));
  out.push({ key: "rx.intro", text: rx.intro });
  for (const [k, t] of Object.entries(rx.dose)) out.push({ key: `rx.dose.${k}`, text: t });
  for (const [k, t] of Object.entries(rx.times)) out.push({ key: `rx.time.${k}`, text: t });
  for (const [k, t] of Object.entries(rx.food)) out.push({ key: `rx.food.${k}`, text: t });
  for (const k of ["daysSuffix", "take", "tests", "followUpSuffix"] as const) out.push({ key: `rx.${k}`, text: rx[k] });
  for (const [k, t] of Object.entries(rx.numbers)) out.push({ key: `num.${k}`, text: t });
  // Last, so adding questions never shifts the order of clips already recorded.
  for (const q of followUps) out.push({ key: `fu.${q.id}`, text: q.ask });
  return out.filter((c) => c.text.trim() && c.text.trim() !== ".");
}
