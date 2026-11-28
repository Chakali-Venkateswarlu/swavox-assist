// Scores intake extraction on tests/eval/intake-set.json.
// Run: npm run eval   (npm run eval -- --write updates tests/eval/RESULTS.md)
import { writeFileSync } from "node:fs";
import { cases, score, type Case } from "./score";

const pct = (x: number) => `${(x * 100).toFixed(0)}%`;
const groups: [string, (c: Case) => boolean][] = [
  ["All (177)", () => true],
  ["Telugu", (c) => c.lang === "te"],
  ["Hindi", (c) => c.lang === "hi"],
  ["English", (c) => c.lang === "en"],
  ["Clean spelling", (c) => c.kind === "clean"],
  ["Speech-recognition style errors", (c) => c.kind === "noisy"],
  ["Real transcripts", (c) => c.kind === "real"],
];
const rows = groups.map(([name, f]) => {
  const b = score(false, f), a = score(true, f);
  return `| ${name.replace("177", String(b.n))} | ${pct(b.recall)} → **${pct(a.recall)}** | ${pct(b.precision)} → **${pct(a.precision)}** | ${b.noneN ? `${pct(b.falseAlarmRate)} → **${pct(a.falseAlarmRate)}**` : "–"} | ${pct(b.durationAcc)} → **${pct(a.durationAcc)}** |`;
});
const table = `| Set | Symptoms found (recall) | Correct when found (precision) | False alarms on no-symptom sentences | Duration correct |\n|---|---|---|---|---|\n${rows.join("\n")}`;
console.log("Exact matching → with fuzzy matching\n");
console.log(table);
const after = score(true);
console.log(`\nStill wrong with fuzzy matching (${after.misses.length}):\n` + after.misses.map((m) => `  - ${m}`).join("\n"));

if (process.argv.includes("--write")) {
  writeFileSync(new URL("./RESULTS.md", import.meta.url), `# Intake accuracy\n\nTest set: \`tests/eval/intake-set.json\` (${cases.length} patient answers in Telugu, Hindi and English, hand-written: clean spelling, speech-recognition style spelling errors, real transcripts of our recordings, and no-symptom sentences that look like symptoms). Regenerate with \`npm run eval\`.\n\nExact word-list matching → with fuzzy matching:\n\n${table}\n\nStill wrong with fuzzy matching:\n\n${after.misses.map((m) => `- ${m}`).join("\n") || "- none"}\n`);
  console.log("\nwrote tests/eval/RESULTS.md");
}
