import { extractIntake } from "@/lib/extract";
import { getLexicon, isLangCode } from "@/lib/server/locales";
import { createVisit, listDoctors, listVisits } from "@/lib/server/store";
import { cleanAnswers } from "@/lib/server/validate";

export async function GET() {
  const [visits, doctors] = await Promise.all([listVisits(), listDoctors()]);
  return Response.json({ visits, doctors });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body || !isLangCode(body.lang)) return Response.json({ error: "bad request" }, { status: 400 });
  const answers = cleanAnswers(body.answers);
  if (!answers.problem?.text.trim()) return Response.json({ error: "problem is required" }, { status: 400 });
  const summary = extractIntake(answers, await getLexicon(body.lang));
  const visit = await createVisit({
    lang: body.lang,
    answers,
    summary,
    alert: { active: summary.dangerSigns.length > 0 },
    status: "waiting",
  });
  return Response.json(visit, { status: 201 });
}
