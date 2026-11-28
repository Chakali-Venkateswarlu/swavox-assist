// Optional AI layer: Sarvam AI for free-form translation and Indian-language speech.
// Everything else in SwaVox works without it; with no SARVAM_API_KEY these return "key not set".
const BASE = "https://api.sarvam.ai";
const key = () => process.env.SARVAM_API_KEY?.trim() || "";

export const aiEnabled = () => key().length > 0;

export class KeyNotSet extends Error {
  constructor() {
    super("key not set");
  }
}

const code = (lang: string) => `${lang}-IN`;

async function call<T>(path: string, body: unknown): Promise<T> {
  if (!aiEnabled()) throw new KeyNotSet();
  const res = await fetch(`${BASE}${path}`, {
    method: "POST",
    headers: { "api-subscription-key": key(), "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) throw new Error(`Sarvam ${path} failed (${res.status}): ${(await res.text()).slice(0, 200)}`);
  return (await res.json()) as T;
}

/** Translate between two app languages (codes like "te", "en", "hi"). */
export async function translate(text: string, from: string, to: string): Promise<string> {
  if (from === to) return text;
  const r = await call<{ translated_text: string }>("/translate", {
    input: text.slice(0, 1000),
    source_language_code: code(from),
    target_language_code: code(to),
    model: "mayura:v1",
    mode: "modern-colloquial",
  });
  return r.translated_text;
}

/** Speak text in an Indian language; returns MP3 bytes. */
export async function speech(text: string, lang: string): Promise<Buffer> {
  const r = await call<{ audios: string[] }>("/text-to-speech", {
    text: text.slice(0, 2500),
    language_code: code(lang),
    output_audio_codec: "mp3",
  });
  return Buffer.from(r.audios.join(""), "base64");
}
