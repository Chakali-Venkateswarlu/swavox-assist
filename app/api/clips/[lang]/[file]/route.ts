import { promises as fs } from "fs";
import path from "path";
import { CLIPS_DIR, EXT_TYPES, isClipKey } from "@/lib/server/clips";
import { isLangCode } from "@/lib/server/locales";

// Served through a route (not /public directly) so clips recorded while running appear at once.
export async function GET(_req: Request, { params }: { params: Promise<{ lang: string; file: string }> }) {
  const { lang, file } = await params;
  const ext = file.split(".").pop() ?? "";
  if (!isLangCode(lang) || !EXT_TYPES[ext] || !isClipKey(file)) return new Response("bad request", { status: 400 });
  try {
    const data = await fs.readFile(path.join(CLIPS_DIR, lang, file));
    return new Response(data, { headers: { "Content-Type": EXT_TYPES[ext], "Cache-Control": "no-cache" } });
  } catch {
    return new Response("not found", { status: 404 });
  }
}
