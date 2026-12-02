import { NextResponse, type NextRequest } from "next/server";
import { primeStore } from "@/data/prime";
import { currentUser } from "@/lib/session";
import { repo } from "@/data/store";
import { serveCv } from "@/lib/cvServe";

/**
 * A candidate's CV file.
 *
 * The profile's "View CV" link and its inline preview both point here.
 * The server streams the file content directly with proper headers, so internal
 * storage loopback URLs (e.g. 127.0.0.1:3210) and cross-origin iframe issues
 * never break inline preview or downloads.
 *
 * `?download=1` asks for the file to be saved under its own name rather than
 * opened.
 *
 * `?app=<applicationId>` opens it from a candidate on an opening — the CV tab.
 * Access is then the opening's (lib/cvAccess).
 *
 * `?view=pdf` shows a Word CV as a PDF, converted on the server
 * (lib/wordToPdf), so it opens in the same viewer. With `?download=1` the
 * original Word file is still what is saved.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ candidateId: string }> }) {
  const { candidateId } = await params;

  const appId = req.nextUrl.searchParams.get("app");
  if (!appId || !repo.application(appId)) {
    await primeStore(appId ? { allApplications: true } : undefined);
  }
  const user = await currentUser();
  if (!user) return new NextResponse("Sign in to open a CV.", { status: 401 });
  return serveCv(user, candidateId, appId, {
    download: req.nextUrl.searchParams.get("download") === "1",
    pdf: req.nextUrl.searchParams.get("view") === "pdf",
  });
}
