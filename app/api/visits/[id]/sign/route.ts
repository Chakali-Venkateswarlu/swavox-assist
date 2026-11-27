import { getDoctor, sha256, signVisit } from "@/lib/server/store";
import { cleanNote } from "@/lib/server/validate";

export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const body = await req.json().catch(() => null);
  const note = cleanNote(body?.note);
  if (!note || !note.items.length) return Response.json({ error: "Add at least one medicine before signing." }, { status: 400 });
  const doctor = await getDoctor(String(body?.doctorId ?? ""));
  if (!doctor || sha256(`${doctor.id}:${String(body?.pin ?? "")}`) !== doctor.pinHash) {
    return Response.json({ error: "Wrong PIN." }, { status: 403 });
  }
  const result = await signVisit(id, note, doctor);
  if (!result) return Response.json({ error: "not found" }, { status: 404 });
  if (result === "already-signed") return Response.json({ error: "Already signed. Signed notes are read-only." }, { status: 409 });
  return Response.json(result);
}
