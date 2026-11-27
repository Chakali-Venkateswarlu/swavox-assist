import type { Answer, AnswerKey, CoreKey, Note, RxItem, TimeOfDay } from "../types";

const KEYS: CoreKey[] = ["problem", "duration", "medicines", "allergies"];
const FOLLOW_UP_KEY = /^fu\.[a-z0-9]+(\.[a-zA-Z0-9]+){0,2}$/;
const TIMES: TimeOfDay[] = ["morning", "afternoon", "night"];
const str = (x: unknown, max = 500) => (typeof x === "string" ? x.slice(0, max) : "");
const intOrNull = (x: unknown) => (Number.isInteger(x) && (x as number) > 0 && (x as number) < 1000 ? (x as number) : null);

export function cleanAnswers(x: unknown): Partial<Record<AnswerKey, Answer>> {
  const out: Partial<Record<AnswerKey, Answer>> = {};
  if (!x || typeof x !== "object") return out;
  const keys: AnswerKey[] = [...KEYS, ...Object.keys(x).filter((k): k is AnswerKey => FOLLOW_UP_KEY.test(k)).slice(0, 8)];
  for (const k of keys) {
    const a = (x as Record<string, unknown>)[k] as { text?: unknown; confidence?: unknown } | undefined;
    if (a && typeof a.text === "string") {
      out[k] = { text: str(a.text, 2000), confidence: typeof a.confidence === "number" ? a.confidence : undefined };
    }
  }
  return out;
}

export function cleanNote(x: unknown): Note | null {
  if (!x || typeof x !== "object") return null;
  const n = x as Record<string, unknown>;
  if (!Array.isArray(n.items)) return null;
  const items: RxItem[] = n.items.slice(0, 20).map((raw): RxItem => {
    const i = (raw ?? {}) as Record<string, unknown>;
    return {
      medicine: str(i.medicine, 100).trim(),
      strength: str(i.strength, 40).trim(),
      dose: ["0.5", "1", "2"].includes(i.dose as string) ? (i.dose as string) : "1",
      times: Array.isArray(i.times) ? TIMES.filter((t) => (i.times as unknown[]).includes(t)) : [],
      food: i.food === "after" || i.food === "before" ? i.food : "",
      days: intOrNull(i.days),
    };
  }).filter((i) => i.medicine);
  const tests = Array.isArray(n.tests) ? n.tests.map((t) => str(t, 100).trim()).filter(Boolean).slice(0, 20) : [];
  return { items, tests, followUpDays: intOrNull(n.followUpDays) };
}
