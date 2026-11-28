import { promises as fs } from "fs";
import path from "path";
import type { ClientLocale, LocaleMeta } from "../types";
import type { FollowUps, Lexicon } from "../extract";

// Languages are discovered from the folders in /locales, so adding one needs no code change.
const ROOT = path.join(process.cwd(), "locales");

const readJson = async <T>(lang: string, file: string): Promise<T> =>
  JSON.parse(await fs.readFile(path.join(ROOT, lang, file), "utf8")) as T;

export const isLangCode = (s: string) => /^[a-z]{2,3}$/.test(s);

export async function listLocales(): Promise<LocaleMeta[]> {
  const dirs = await fs.readdir(ROOT, { withFileTypes: true });
  const metas = await Promise.all(
    dirs.filter((d) => d.isDirectory() && isLangCode(d.name)).map((d) => readJson<LocaleMeta>(d.name, "meta.json")),
  );
  // Telugu leads, then the rest alphabetically with English last.
  const rank = (c: string) => (c === "te" ? 0 : c === "en" ? 2 : 1);
  return metas.sort((a, b) => rank(a.code) - rank(b.code) || a.code.localeCompare(b.code));
}

/** Problem-specific follow-up questions; a language without the file simply has none. */
const getFollowUps = (lang: string) => readJson<FollowUps>(lang, "followups.json").catch(() => undefined);

export async function getClientLocale(lang: string): Promise<ClientLocale> {
  if (!isLangCode(lang)) throw new Error("bad language code");
  const [meta, prompts, rx, demo, fu] = await Promise.all([
    readJson<ClientLocale["meta"]>(lang, "meta.json"),
    readJson<ClientLocale["prompts"]>(lang, "prompts.json"),
    readJson<ClientLocale["rx"]>(lang, "rx.json"),
    readJson<ClientLocale["demo"]>(lang, "demo.json"),
    getFollowUps(lang),
  ]);
  return { meta, prompts, rx, demo, followUps: (fu?.questions ?? []).map((q) => ({ id: q.id, ask: q.ask, en: q.en, for: q.for })) };
}

export async function getLexicon(lang: string): Promise<Lexicon> {
  if (!isLangCode(lang)) throw new Error("bad language code");
  const [lex, followUps] = await Promise.all([readJson<Lexicon>(lang, "lexicon.json"), getFollowUps(lang)]);
  return { ...lex, followUps };
}
