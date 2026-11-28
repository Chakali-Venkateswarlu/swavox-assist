import { extractIntake } from "@/lib/extract";
import { getLexicon, isLangCode } from "@/lib/server/locales";
import { createVisit, listDoctors, listVisits, storageKind } from "@/lib/server/store";
import { cleanAnswers } from "@/lib/server/validate";

export async function GET() {
  const [visits, doctors] = await Promise.all([listVisits(), listDoctors()]);
  return Response.json({ visits, doctors, storage: storageKind });
}

export async function POST(req: Request) {
  const body = await req.json().catch(() => null);
  if (!body || !isLangCode(body.lang)) {
    console.warn("visit rejected: bad request", body && { lang: body.lang });
    return Response.json({ error: "bad request (language missing)" }, { status: 400 });
  }
  const answers = cleanAnswers(body.answers);
  if (!answers.problem?.text.trim()) {
    console.warn("visit rejected: no problem answer", Object.keys(body.answers ?? {}));
    return Response.json({ error: "the patient's problem was not recorded" }, { status: 400 });
  }
  try {
    return await saveVisit(body.lang, answers);
  } catch (e) {
    console.error("visit save failed:", e);
    return Response.json({ error: `server could not save the visit (${(e as Error).message})` }, { status: 500 });
  }
}

async function saveVisit(lang: string, answers: ReturnType<typeof cleanAnswers>) {
  const summary = extractIntake(answers, await getLexicon(lang));
  const visit = await createVisit({
    lang,
    answers,
    summary,
    alert: { active: summary.dangerSigns.length > 0 },
    status: "waiting",
  });
  return Response.json(visit, { status: 201 });
}
