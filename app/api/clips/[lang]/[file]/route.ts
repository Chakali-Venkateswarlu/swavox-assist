import { promises as fs } from "fs";
import path from "path";
import { CLIPS_DIR, EXT_TYPES, isClipKey } from "@/lib/server/clips";
import { isLangCode } from "@/lib/server/locales";

// Served through a route (not /public directly) so clips recorded while running appear at once.
// Sends Content-Length and supports Range requests, which browsers' audio players expect.
export async function GET(req: Request, { params }: { params: Promise<{ lang: string; file: string }> }) {
  const { lang, file } = await params;
  const ext = file.split(".").pop() ?? "";
  if (!isLangCode(lang) || !EXT_TYPES[ext] || !isClipKey(file)) return new Response("bad request", { status: 400 });
  let data: Buffer;
  try {
    data = await fs.readFile(path.join(CLIPS_DIR, lang, file));
  } catch {
    return new Response("not found", { status: 404 });
  }
  const headers = { "Content-Type": EXT_TYPES[ext], "Cache-Control": "no-cache", "Accept-Ranges": "bytes" };
  const range = req.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/);
  if (range && (range[1] || range[2])) {
    const size = data.length;
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start >= size || start > end) {
      return new Response(null, { status: 416, headers: { ...headers, "Content-Range": `bytes */${size}` } });
    }
    return new Response(new Uint8Array(data.subarray(start, end + 1)), {
      status: 206,
      headers: { ...headers, "Content-Range": `bytes ${start}-${end}/${size}`, "Content-Length": String(end - start + 1) },
    });
  }
  return new Response(new Uint8Array(data), { headers: { ...headers, "Content-Length": String(data.length) } });
}
