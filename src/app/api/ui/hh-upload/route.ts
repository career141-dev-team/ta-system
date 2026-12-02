/**
 * "Upload headhunted CV" for the new UI's Excel Tables (2 Dec 2026): the old route
 * (src/app/api/hh/upload) with its own rules - sign-in, the opening, the workday, 10 MB -
 * answered with CORS for new.career141.com. The person's Clerk session token (Bearer) is
 * read by Clerk exactly like the old page's cookie.
 */
import { NextResponse, type NextRequest } from "next/server";
import { GET as oldGet, POST as oldPost } from "@/app/api/hh/upload/route";
import { uiCors } from "@/lib/uiCors";

export const dynamic = "force-dynamic";

const withCors = (req: Request, res: Response) => {
  const headers = new Headers(res.headers);
  for (const [k, v] of Object.entries(uiCors(req.headers.get("origin"), "GET, POST, OPTIONS"))) headers.set(k, v);
  return new NextResponse(res.body, { status: res.status, headers });
};

export function OPTIONS(req: Request) {
  return withCors(req, new Response(null, { status: 204 }));
}

export async function GET(req: NextRequest) {
  return withCors(req, await oldGet(req));
}

export async function POST(req: NextRequest) {
  return withCors(req, await oldPost(req));
}
