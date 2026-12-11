/**
 * A strategy proof picture from the new UI (11 Dec 2026; QA 9 Dec: pictures were
 * only kept in the browser and never reached the lead). The old route
 * (src/app/api/strategy-proof) with its own rules - sign-in, strategy.work, 5 MB,
 * PNG/JPEG/WebP, 5 at most - answered with CORS for
 * new.career141.com. The Clerk session token (Bearer) is read like the old page's cookie.
 */
import { NextResponse, type NextRequest } from "next/server";
import { POST as oldPost } from "@/app/api/strategy-proof/route";
import { uiCors } from "@/lib/uiCors";

export const dynamic = "force-dynamic";

const withCors = (req: Request, res: Response) => {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(uiCors(req.headers.get("origin"), "POST, OPTIONS"))) headers.set(k, v);
  return new NextResponse(res.body, { status: res.status, headers });
};

export function OPTIONS(req: Request) {
  return withCors(req, new Response(null, { status: 204 }));
}

export async function POST(req: NextRequest) {
  return withCors(req, await oldPost(req));
}
