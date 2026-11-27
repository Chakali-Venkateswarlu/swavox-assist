import { resetDemo } from "@/lib/server/store";

export async function POST() {
  await resetDemo();
  return Response.json({ ok: true });
}
