import { promises as fs } from "fs";
import path from "path";

// Recorded voice clips live in public/audio/<lang>/<key>.<ext> and are committed to the repo.
export const CLIPS_DIR = path.join(process.cwd(), "public", "audio");
export const EXT_TYPES: Record<string, string> = { webm: "audio/webm", mp3: "audio/mpeg", wav: "audio/wav", ogg: "audio/ogg", m4a: "audio/mp4" };
export const isClipKey = (k: string) => /^[a-z0-9][a-zA-Z0-9._-]{0,60}$/.test(k) && !k.includes("..");

/** key → file name, for the clips that exist for this language. */
export async function clipManifest(lang: string): Promise<Record<string, string>> {
  const files = await fs.readdir(path.join(CLIPS_DIR, lang)).catch(() => [] as string[]);
  const out: Record<string, string> = {};
  for (const f of files) {
    const ext = f.split(".").pop() ?? "";
    if (EXT_TYPES[ext]) out[f.slice(0, -(ext.length + 1))] = f;
  }
  return out;
}
