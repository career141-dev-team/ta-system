/**
 * Add or replace a candidate's CV from the new UI's CV popup (11 Dec 2026; QA 9 Dec:
 * "need a CV for candidate detail update" - the new UI had no way to put a CV on a
 * candidate). The old route (src/app/api/cv/upload) with its own rules - sign-in, the
 * collision lock, the workday, 10 MB, PDF or Word - answered with CORS for
 * new.career141.com. The Clerk session token (Bearer) is read like the old page's cookie.
 */
import { NextResponse, type NextRequest } from "next/server";
import { POST as oldPost } from "@/app/api/cv/upload/route";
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
