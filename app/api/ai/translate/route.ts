import { isLangCode } from "@/lib/server/locales";
import { translateText } from "@/lib/server/ai";
import { KeyNotSet } from "@/lib/server/sarvam";

export async function POST(req: Request) {
  const b = await req.json().catch(() => null);
  if (!b || typeof b.text !== "string" || !b.text.trim() || !isLangCode(b.from) || !isLangCode(b.to)) {
    return Response.json({ error: "bad request" }, { status: 400 });
  }
  try {
    return Response.json({ text: await translateText(b.text, b.from, b.to) });
  } catch (e) {
    if (e instanceof KeyNotSet) return Response.json({ error: "key not set" }, { status: 503 });
    console.error(e);
    return Response.json({ error: (e as Error).message }, { status: 502 });
  }
}
