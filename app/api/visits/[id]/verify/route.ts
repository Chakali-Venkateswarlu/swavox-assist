import { getVisit, verifyVisit } from "@/lib/server/store";

// Recomputes the SHA-256 of the signed content. Any edit after signing → NOT VALID.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const visit = await getVisit((await params).id);
  if (!visit) return Response.json({ error: "not found" }, { status: 404 });
  return Response.json({ valid: verifyVisit(visit), signed: visit.status === "signed", signature: visit.signature ?? null });
}
