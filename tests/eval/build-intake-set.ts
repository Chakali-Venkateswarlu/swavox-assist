// Builds tests/eval/intake-set.json: realistic patient answers with the correct reading.
// Symptom spellings are HAND-WRITTEN, including the kinds of errors speech recognition makes
// (several seen in real transcripts of the team's recordings). "none" sentences contain no
// symptom but look like one (e.g. దగ్గర "near" vs దగ్గు "cough") to measure false alarms.
// Run: npx tsx tests/eval/build-intake-set.ts
import { writeFileSync } from "node:fs";

type Case = { lang: string; kind: "clean" | "noisy" | "none" | "real"; text: string; complaints: string[]; duration: [number, string] | null };
const cases: Case[] = [];

// symptom → [clean spellings, noisy spellings]
const TE: Record<string, [string[], string[]]> = {
  fever: [["జ్వరం", "జ్వరము"], ["జువరం", "జ్వరమ్", "జొరమ్", "జ్వారం"]],
  headache: [["తల నొప్పి", "తలనొప్పి"], ["తలనోప్పి", "తల నుప్పి", "తల నొపి", "తలనొప్పీ"]],
  "chest pain": [["ఛాతీ నొప్పి", "ఛాతీ లో నొప్పి"], ["చాతీ నొప్పి", "చాతి లో నుప్పి", "ఛాతీలొ నొప్పి"]],
  breathlessness: [["ఆయాసం"], ["ఆయసం", "ఆయాసమ్", "ఆయసమ్"]],
  cough: [["దగ్గు"], ["డగ్గు", "దగు", "దగ్గూ"]],
  cold: [["జలుబు"], ["జలుబూ", "జలబు"]],
  "stomach pain": [["కడుపు నొప్పి", "కడుపులో నొప్పి"], ["కడుపు నుప్పి", "కడుపులొ నొప్పి", "కడపు నొప్పి"]],
  vomiting: [["వాంతులు"], ["వాంతిలు", "వామ్తులు", "వాంతులూ"]],
  "loose motions": [["విరేచనాలు"], ["విరేచనలు", "విరోచనాలు", "విరేచనాల"]],
  dizziness: [["కళ్ళు తిరుగుతున్నాయి", "తల తిరుగుతోంది"], ["కల్లు తిరుగుతున్నాయి", "కళ్లు తిరుగుతున్నాయ్"]],
  weakness: [["నీరసం"], ["నీరసమ్", "నిరసం"]],
  "back pain": [["నడుము నొప్పి"], ["నడుం నొప్పి", "నడుము నుప్పి", "నడమ నొప్పి"]],
  "body pains": [["ఒళ్ళు నొప్పులు"], ["ఒల్లు నొప్పులు", "ఒళ్ళు నొప్పులూ"]],
  "burning urination": [["మూత్రంలో మంట"], ["మూత్రం లో మంట", "మూత్రంలొ మంట"]],
};
const TE_DUR: [string, number, string][] = [["రెండు రోజుల నుండి", 2, "day"], ["మూడు రోజుల నుండి", 3, "day"], ["ఒక వారం నుండి", 1, "week"], ["నాలుగు రోజిల నుండి", 4, "day"]];
const TE_TPL = [(s: string, d: string) => `${d} ${s} ఉంది`, (s: string, d: string) => `నాకు ${s}, ${d}`, (s: string, d: string) => `${s} వస్తోంది ${d}`];

const HI: Record<string, [string[], string[]]> = {
  fever: [["बुखार"], ["बुकार", "बूखार", "बुखर"]],
  headache: [["सिर दर्द", "सिरदर्द"], ["सिर दरद", "सिरदरद", "सर दर्द"]],
  "chest pain": [["सीने में दर्द", "छाती में दर्द"], ["सीने मे दर्द", "छाती मे दरद"]],
  breathlessness: [["सांस फूल"], ["सास फूल", "साँस फुल"]],
  cough: [["खांसी", "खाँसी"], ["खासी", "खाशी"]],
  cold: [["जुकाम"], ["जुखाम", "जूकाम"]],
  "stomach pain": [["पेट में दर्द", "पेट दर्द"], ["पेट मे दर्द", "पेट दरद"]],
  vomiting: [["उल्टी"], ["उल्टियां", "उलती"]],
  "loose motions": [["दस्त"], ["दसत"]],
  dizziness: [["चक्कर"], ["चकर", "चक्कर्"]],
  weakness: [["कमजोरी"], ["कमज़ोरि", "कमजोरि"]],
  "body pains": [["बदन दर्द"], ["बदन दरद"]],
};
const HI_DUR: [string, number, string][] = [["दो दिन से", 2, "day"], ["तीन दिन से", 3, "day"], ["एक हफ्ते से", 1, "week"], ["चार दिन से", 4, "day"]];
const HI_TPL = [(s: string, d: string) => `${d} ${s} है`, (s: string, d: string) => `मुझे ${d} ${s} हो रहा है`, (s: string, d: string) => `${s} है ${d}`];

const EN: Record<string, [string[], string[]]> = {
  fever: [["fever"], ["fevar", "feaver", "fver"]],
  headache: [["headache", "head ache"], ["hedache", "headach", "headeache"]],
  "chest pain": [["chest pain"], ["chest pane", "chest paain", "chets pain"]],
  breathlessness: [["breathless", "short of breath"], ["breathles", "breathlessnes"]],
  cough: [["cough"], ["cogh", "caugh"]],
  cold: [["cold"], []],
  "stomach pain": [["stomach pain", "stomach ache"], ["stomache pain", "stomac pain", "stomach pian"]],
  vomiting: [["vomiting"], ["vommiting", "vomitting", "vomting"]],
  "loose motions": [["loose motions", "diarrhea"], ["lose motions", "diarhea", "diarrhoea"]],
  dizziness: [["dizziness", "dizzy"], ["dizzyness", "dizines"]],
  weakness: [["weakness"], ["weekness", "weaknes"]],
};
const EN_DUR: [string, number, string][] = [["for two days", 2, "day"], ["for three days", 3, "day"], ["for a week", 1, "week"], ["for 4 days", 4, "day"]];
const EN_TPL = [(s: string, d: string) => `I have ${s} ${d}`, (s: string, d: string) => `${s} ${d}`, (s: string, d: string) => `I am having ${s} ${d} now`];

function expand(lang: string, table: Record<string, [string[], string[]]>, durs: [string, number, string][], tpls: ((s: string, d: string) => string)[]) {
  let i = 0;
  for (const [sym, [clean, noisy]] of Object.entries(table)) {
    for (const [kind, list] of [["clean", clean], ["noisy", noisy]] as const) {
      for (const s of list) {
        const [d, v, u] = durs[i % durs.length];
        const tpl = tpls[i % tpls.length];
        i++;
        cases.push({ lang, kind, text: tpl(s, d), complaints: [sym], duration: [v, u] });
      }
    }
  }
}
expand("te", TE, TE_DUR, TE_TPL);
expand("hi", HI, HI_DUR, HI_TPL);
expand("en", EN, EN_DUR, EN_TPL);

// Two complaints at once.
cases.push(
  { lang: "te", kind: "clean", text: "మూడు రోజుల నుండి జ్వరం, తల నొప్పి", complaints: ["fever", "headache"], duration: [3, "day"] },
  { lang: "te", kind: "noisy", text: "రెండు రోజుల నుండి జువరం దగ్గూ", complaints: ["fever", "cough"], duration: [2, "day"] },
  { lang: "te", kind: "noisy", text: "వాంతిలు, విరేచనలు నిన్నటి నుండి", complaints: ["vomiting", "loose motions"], duration: [1, "day"] },
  { lang: "hi", kind: "clean", text: "दो दिन से बुखार और खांसी है", complaints: ["fever", "cough"], duration: [2, "day"] },
  { lang: "hi", kind: "noisy", text: "तीन दिन से बुकार और सिर दरद", complaints: ["fever", "headache"], duration: [3, "day"] },
  { lang: "en", kind: "noisy", text: "fevar and cogh for three days", complaints: ["fever", "cough"], duration: [3, "day"] },
);

// Real speech-recognition output (Whisper on the team's recordings, and phrasing patients use).
cases.push(
  { lang: "te", kind: "real", text: "జువరమ్ తో పాటు చలి వనుకు వస్తోంది", complaints: ["fever"], duration: null },
  { lang: "te", kind: "real", text: "తలనోప్పి ఒకసారిగా చాలా ఏకువగా వచ్చింది", complaints: ["headache"], duration: null },
  { lang: "te", kind: "real", text: "కల్లు మసగభారు తున్నాయి", complaints: [], duration: null },
  { lang: "te", kind: "real", text: "రెండు రోజిల నుండి ఛాతి లో నొప్పి బీపీ మాత్రలు వాడుతునాను", complaints: ["chest pain"], duration: [2, "day"] },
);

// No symptom, but looks like one: every complaint found here is a false alarm.
const NONE: [string, string][] = [
  ["te", "దగ్గర్లో ఆసుపత్రి ఉందా"], ["te", "నాకు ఏమీ ఇబ్బంది లేదు"], ["te", "రిపోర్టులు చూపించడానికి వచ్చాను"],
  ["te", "ఛాతీ ఎక్స్‌రే కోసం వచ్చాను"], ["te", "కడుపు నిండా తిన్నాను"], ["te", "నా కళ్ళు బాగానే ఉన్నాయి"],
  ["te", "జలపాతం చూడడానికి వెళ్ళాను"], ["te", "మందులు అయిపోయాయి మళ్ళీ రాయించుకోవాలి"], ["te", "తలకు దెబ్బ తగిలింది"],
  ["te", "దగ్గరి బంధువు తో వచ్చాను"], ["te", "నడుస్తూ వచ్చాను"], ["te", "వారం రోజుల తర్వాత మళ్ళీ రమ్మన్నారు"],
  ["hi", "मुझे कोई तकलीफ नहीं है"], ["hi", "रिपोर्ट दिखाने आया हूँ"], ["hi", "दवाई खत्म हो गई"], ["hi", "सिर पर चोट लगी है"],
  ["hi", "पेट भर खाना खाया"], ["hi", "दस रुपये दिए"], ["hi", "बदन पर कपड़े हैं"], ["hi", "चाचा के साथ आया हूँ"],
  ["en", "I came to show my reports"], ["en", "I need a refill of my tablets"], ["en", "I could not come yesterday"],
  ["en", "the weather is hot today"], ["en", "I fell and hurt my knee"], ["en", "my week was busy"], ["en", "I feel fine"],
];
for (const [lang, text] of NONE) cases.push({ lang, kind: "none", text, complaints: [], duration: null });

writeFileSync(new URL("./intake-set.json", import.meta.url), JSON.stringify(cases, null, 1) + "\n");
console.log(`wrote ${cases.length} cases`, Object.fromEntries(["te", "hi", "en"].map((l) => [l, cases.filter((c) => c.lang === l).length])));
