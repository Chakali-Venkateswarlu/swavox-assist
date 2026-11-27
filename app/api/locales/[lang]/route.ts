import { clipList } from "@/lib/rx";
import { getClientLocale, isLangCode } from "@/lib/server/locales";

export async function GET(_req: Request, { params }: { params: Promise<{ lang: string }> }) {
  const { lang } = await params;
  if (!isLangCode(lang)) return Response.json({ error: "bad language" }, { status: 400 });
  try {
    const locale = await getClientLocale(lang);
    return Response.json({ ...locale, clips: clipList(locale.prompts.speech, locale.rx, locale.followUps) });
  } catch {
    return Response.json({ error: "language not found" }, { status: 404 });
  }
}
