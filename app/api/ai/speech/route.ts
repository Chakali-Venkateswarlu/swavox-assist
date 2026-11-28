import { isLangCode } from "@/lib/server/locales";
import { KeyNotSet, speech } from "@/lib/server/sarvam";

export async function POST(req: Request) {
  const b = await req.json().catch(() => null);
  if (!b || typeof b.text !== "string" || !b.text.trim() || !isLangCode(b.lang)) {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  try {
    return new Response(new Uint8Array(await speech(b.text, b.lang)), { headers: { "Content-Type": "audio/mpeg" } });
  } catch (e) {
    if (e instanceof KeyNotSet) return Response.json({ error: "key not set" }, { status: 503 });
    console.error(e);
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
