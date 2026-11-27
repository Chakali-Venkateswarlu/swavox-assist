import { acknowledgeAlert } from "@/lib/server/store";

export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const visit = await acknowledgeAlert((await params).id);
  if (!visit) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json(visit);
}
