import { extractIntake } from "@/lib/extract";
import { getLexicon, isLangCode } from "@/lib/server/locales";
import { cleanAnswers } from "@/lib/server/validate";

// Runs the rule-based extractor so the kiosk knows which follow-up questions to ask.
export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body || !isLangCode(body.lang)) return Response.json({ error: "bad request" }, { status: 400 });
  const summary = extractIntake(cleanAnswers(body.answers), await getLexicon(body.lang));
  return Response.json(summary);
}
