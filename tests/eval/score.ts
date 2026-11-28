// Scores intake extraction on tests/eval/intake-set.json.
// Scoring used by the eval CLI (run-intake-eval.ts) and the tests.
import { readFileSync } from "node:fs";
import { extractIntake, type Lexicon } from "../../lib/extract";

export type Case = { lang: string; kind: string; text: string; complaints: string[]; duration: [number, string] | null };
export const cases = JSON.parse(readFileSync(new URL("./intake-set.json", import.meta.url), "utf8")) as Case[];
const lex = (l: string) => JSON.parse(readFileSync(new URL(`../../locales/${l}/lexicon.json`, import.meta.url), "utf8")) as Lexicon;
const LEX = { te: lex("te"), hi: lex("hi"), en: lex("en") } as Record<string, Lexicon>;

export function score(fuzzy: boolean, filter: (c: Case) => boolean = () => true) {
  let tp = 0, fp = 0, fn = 0, durOk = 0, durN = 0, noneN = 0, noneFalse = 0;
  const misses: string[] = [];
  for (const c of cases.filter(filter)) {
    const s = extractIntake({ problem: { text: c.text } }, LEX[c.lang], { fuzzy });
    const got = new Set(s.complaints.map((m) => m.en));
    const want = new Set(c.complaints);
    for (const g of got) want.has(g) ? tp++ : fp++;
    for (const w of want) if (!got.has(w)) { fn++; misses.push(`${c.lang} ${c.kind}: "${c.text}" missed ${w}`); }
    if (c.kind === "none") { noneN++; if (got.size) { noneFalse++; misses.push(`${c.lang} none: "${c.text}" falsely found ${[...got]}`); } }
    if (c.duration) { durN++; if (s.duration && s.duration.value === c.duration[0] && s.duration.unit === c.duration[1]) durOk++; }
  }
  const p = tp + fp ? tp / (tp + fp) : 1, r = tp + fn ? tp / (tp + fn) : 1;
  return { recall: r, precision: p, f1: p + r ? (2 * p * r) / (p + r) : 0, falseAlarmRate: noneN ? noneFalse / noneN : 0, noneN, durationAcc: durN ? durOk / durN : 1, n: cases.filter(filter).length, misses };
}

