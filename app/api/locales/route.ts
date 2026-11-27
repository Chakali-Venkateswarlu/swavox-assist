import { listLocales } from "@/lib/server/locales";

export async function GET() {
  return Response.json(await listLocales());
}
