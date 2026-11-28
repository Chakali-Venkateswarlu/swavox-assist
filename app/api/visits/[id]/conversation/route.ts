import { gistOf } from "@/lib/extract";
import { getLexicon, isLangCode } from "@/lib/server/locales";
import { aiStatus, translateText } from "@/lib/server/ai";
import { addTurn, getVisit } from "@/lib/server/store";

// Adds one turn of the doctor–patient consultation to the visit.
// Patient replies always get a no-key gist; with a Sarvam key they are also translated.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const visit = await getVisit(id);
  if (!visit) return Response.json({ error: "not found" }, { status: 404 });
  const b = await req.json().catch(() => null);
  const text = typeof b?.text === "string" ? b.text.trim().slice(0, 1000) : "";
  const who = b?.who === "doctor" || b?.who === "patient" ? b.who : null;
  const lang = isLangCode(b?.lang) ? b.lang : null;
  if (!text || !who || !lang) return Response.json({ error: "bad request" }, { status: 400 });

  let translation = typeof b.translation === "string" ? b.translation.slice(0, 1000) : undefined;
  let gist: string | undefined;
  if (who === "patient") {
    gist = gistOf(text, await getLexicon(lang));
    if (!translation && lang !== "en" && (await aiStatus()).translation) {
      translation = await translateText(text, lang, "en").catch((e) => (console.error(e), undefined));
    }
  }
  const turn = await addTurn(id, { who, lang, text, translation, gist, source: b.source === "bank" ? "bank" : "speech" });
  return Response.json(turn, { status: 201 });
}
