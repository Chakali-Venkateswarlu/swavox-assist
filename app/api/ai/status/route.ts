import { aiEnabled } from "@/lib/server/sarvam";

export function GET() {
  return Response.json({ translation: aiEnabled(), provider: aiEnabled() ? "Sarvam AI" : null });
}
