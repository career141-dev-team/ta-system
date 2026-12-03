/**
 * The new UI's CV popup (D6, 19 Nov): a candidate's CV as a PDF, by the
 * application (?app=) or, for a database match, by the candidate (?candidate=).
 * Access, the Word -> PDF step and the headers are the old CV route's own
 * (lib/cvServe, shared with /api/cv/[candidateId]).
 * Who is asking: the Clerk session token, read like the old page's cookie.
 *
 * 2 Dec 2026 (new AURA speed): a database match no longer waits for a copy of the
 * whole desk - without an application the access test reads only the person's own
 * rights. Each step's time goes out in a Server-Timing header (DevTools > Network >
 * Timing), so a slow CV says which step was slow.
 */
import { NextRequest, NextResponse } from "next/server";
import { primeApplication } from "@/lib/primeApplication";
import { repo } from "@/data/store";
import { currentUser } from "@/lib/session";
import { serveCv } from "@/lib/cvServe";
import { uiCors, withCors } from "@/lib/uiCors";

export function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: uiCors(req.headers.get("origin"), "GET, OPTIONS") });
}

export async function GET(req: NextRequest) {
  const origin = req.headers.get("origin");
  const timing: string[] = [];
  let last = performance.now();
  const step = (name: string) => {
    const now = performance.now();
    timing.push(`${name};dur=${Math.round(now - last)}`);
    last = now;
  };
  const done = (res: NextResponse) => {
    res.headers.set("server-timing", timing.join(", "));
    // The new UI is another address: without this the browser hides the timings from it.
    if (origin) res.headers.set("timing-allow-origin", origin);
    return withCors(res, origin);
  };
  const appId = req.nextUrl.searchParams.get("app");
  let candidateId = req.nextUrl.searchParams.get("candidate");
  // Who is asking comes first (19 Nov): a signed-out call must not make the
  // server load every application just to be refused.
  const user = await currentUser();
  step("signin");
  if (!user) return done(new NextResponse("Sign in to open a CV.", { status: 401 }));
  if (appId) {
    await primeApplication(appId, user.id);
    candidateId = repo.application(appId)?.candidateId ?? null;
    step("opening");
  }
  if (!candidateId) return done(new NextResponse("Not found.", { status: 404 }));
  const res = await serveCv(user, candidateId, appId, {
    download: req.nextUrl.searchParams.get("download") === "1",
    pdf: true,
    stream: true,
    link: req.nextUrl.searchParams.get("link") === "1",
    step,
  });
  return done(res);
}
