import { promises as fs } from "fs";
import path from "path";
import { clipManifest, CLIPS_DIR, EXT_TYPES, isClipKey } from "@/lib/server/clips";
import { isLangCode } from "@/lib/server/locales";

export async function GET(req: Request) {
  const lang = new URL(req.url).searchParams.get("lang") ?? "";
  if (!isLangCode(lang)) return Response.json({ error: "bad language" }, { status: 400 });
  return Response.json(await clipManifest(lang));
}

// Saving clips is for the team while developing (npm run dev), then they are committed.
const uploadsAllowed = () => process.env.NODE_ENV !== "production" || process.env.ALLOW_CLIP_UPLOAD === "1";

export async function POST(req: Request) {
  console.log("clip upload request");
  if (!uploadsAllowed()) return Response.json({ error: "Recording clips is only enabled in development (npm run dev)." }, { status: 403 });
  const form = await req.formData();
  const lang = String(form.get("lang") ?? "");
  const key = String(form.get("key") ?? "");
  const file = form.get("file");
  if (!isLangCode(lang) || !isClipKey(key) || !(file instanceof File)) return Response.json({ error: "bad request" }, { status: 400 });
  if (file.size > 2_000_000) return Response.json({ error: "clip too large" }, { status: 413 });
  const dir = path.join(CLIPS_DIR, lang);
  await fs.mkdir(dir, { recursive: true });
  // One file per key: remove older recordings of this key in any format.
  for (const f of await fs.readdir(dir)) if (f.startsWith(`${key}.`) && EXT_TYPES[f.slice(key.length + 1)]) await fs.unlink(path.join(dir, f));
  await fs.writeFile(path.join(dir, `${key}.webm`), Buffer.from(await file.arrayBuffer()));
  console.log(`clip saved: ${lang}/${key}.webm (${file.size} bytes)`);
  return Response.json({ ok: true });
}
