// Which AI translation is available, in order of preference:
//  1. Local translator (docker compose --profile ai): NLLB-200 on this machine, no key.
//  2. Sarvam AI, if SARVAM_API_KEY is set.
//  3. None: callers show "key not set" and the question list keeps working.
import { aiEnabled as sarvamEnabled, KeyNotSet, translate as sarvamTranslate } from "./sarvam";

const LOCAL = (process.env.TRANSLATOR_URL || "").replace(/\/+$/, "");
let health: { ok: boolean; adapter: boolean; at: number } | null = null;

async function localAvailable(): Promise<boolean> {
  if (!LOCAL) return false;
  if (health && Date.now() - health.at < 15_000) return health.ok;
  const h = await fetch(`${LOCAL}/health`, { signal: AbortSignal.timeout(1500), cache: "no-store" })
    .then((r) => (r.ok ? (r.json() as Promise<{ medical_adapter?: boolean }>) : null))
    .catch(() => null);
  health = { ok: !!h, adapter: !!h?.medical_adapter, at: Date.now() };
  return health.ok;
}

export async function aiStatus() {
  const local = await localAvailable();
  return {
    translation: local || sarvamEnabled(),
    provider: local ? (health?.adapter ? "Local AI: NLLB-200 + SwaVox medical adapter" : "Local AI: NLLB-200") : sarvamEnabled() ? "Sarvam AI" : null,
    // Spoken output for languages without a browser voice needs Sarvam.
    speech: sarvamEnabled(),
  };
}

export async function translateText(text: string, from: string, to: string): Promise<string> {
  if (from === to) return text;
  if (await localAvailable()) {
    try {
      const r = await fetch(`${LOCAL}/translate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text, from, to }),
        signal: AbortSignal.timeout(60_000),
        cache: "no-store",
      });
      if (r.ok) return ((await r.json()) as { text: string }).text;
      console.error("local translator:", r.status, await r.text());
    } catch (e) {
      console.error("local translator unreachable:", e);
    }
    health = { ok: false, adapter: false, at: Date.now() };
  }
  if (sarvamEnabled()) return sarvamTranslate(text, from, to);
  throw new KeyNotSet();
}
