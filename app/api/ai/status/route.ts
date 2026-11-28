import { aiStatus } from "@/lib/server/ai";

export async function GET() {
  return Response.json(await aiStatus());
}
