import "server-only";
import { after, NextResponse } from "next/server";
import { cvPdfInfo, keepCvPdf } from "@/data/convex/backend";
import type { User } from "@/data/types";
import { isConvex } from "@/data/mode";
import { cvBytes, cvDirectLink, cvOwnerOtherTa, cvStream, mayOpenCv } from "@/lib/cvAccess";
import { isWordFile, wordToPdf } from "@/lib/wordToPdf";

/**
 * A candidate's CV file as a response, after the one access test (lib/cvAccess).
 * Shared by the old CV route (api/cv/[candidateId]) and the new UI's (api/ui/cv), so
 * access, Word -> PDF and the headers stay in one place (2 Dec 2026: the new UI's
 * Database CVs went through the old route only to reach this, and that route first
 * waits for a copy of the whole desk it does not need without an application).
 * The caller has the application loaded when there is one.
 */
export async function serveCv(
  user: User,
  candidateId: string,
  appId: string | null,
  opts: { download: boolean; pdf: boolean; stream?: boolean; link?: boolean; step?: (name: string) => void },
): Promise<NextResponse> {
  if (!mayOpenCv(user, candidateId, appId)) {
    const owner = cvOwnerOtherTa(user, appId);
    if (owner) return new NextResponse(`Shortlisted by ${owner}`, { status: 403 });
    return new NextResponse("Not found.", { status: 404 });
  }

  if (!isConvex()) {
    return new NextResponse("CV files are held by the candidate database, which this build is not connected to.", {
      status: 404,
    });
  }

  const { download } = opts;
  // The new UI asks for the storage link first and reads the file from R2 itself (3 Dec 2026).
  if (opts.link) {
    const url = await cvDirectLink(candidateId);
    opts.step?.("link");
    return NextResponse.json({ url }, { headers: { "Cache-Control": "private, no-store" } });
  }
  if (opts.stream && !download) {
    const live = await cvStream(candidateId);
    opts.step?.("first-byte");
    if (live) {
      const filename = (live.fileName ?? "cv.pdf").replace(/["\r\n]/g, "");
      return new NextResponse(live.body, {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="${filename}"`,
          ...(live.length ? { "Content-Length": live.length } : {}),
          "Cache-Control": "private, no-store",
        },
      });
    }
  }
  // Which upload these bytes are, read BEFORE the file (16 Dec 2026, owner: a replaced CV
  // went back to the old one after a refresh). The PDF used to be kept under whatever
  // upload the candidate pointed at AFTER the conversion: a Replace CV during those
  // seconds stored the OLD CV's PDF on the NEW upload, and every later view showed it.
  const keepAt = opts.stream && !download && opts.pdf ? await cvPdfInfo(candidateId).catch(() => null) : null;
  const cv = await cvBytes(candidateId, download);
  opts.step?.("fetch");
  if (cv.ok && !download && opts.pdf && isWordFile(cv.fileName)) {
    try {
      const pdf = await wordToPdf(cv.bytes, cv.fileName ?? "cv.docx");
      opts.step?.("word");
      // Kept in R2 after this answer goes out (new UI, 2 Dec 2026), so the next view of
      // this CV - anyone's, after any release - streams it with no conversion (cvStream).
      if (keepAt?.uploadId && keepAt.from && !keepAt.link) {
        const at = { uploadId: keepAt.uploadId, from: keepAt.from };
        after(async () => {
          try {
            await keepCvPdf(at.uploadId, at.from, pdf);
          } catch (err) {
            console.warn("[cv word→pdf] could not keep the PDF:", (err as Error).message);
          }
        });
      }
      const name = (cv.fileName ?? "cv").replace(/\.[a-z]+$/i, ".pdf").replace(/["\r\n]/g, "");
      return new NextResponse(new Uint8Array(pdf), {
        status: 200,
        headers: {
          "Content-Type": "application/pdf",
          "Content-Disposition": `inline; filename="${name}"`,
          "Cache-Control": "private, no-store",
        },
      });
    } catch (err) {
      console.warn("[cv word→pdf]", (err as Error).message);
      return new NextResponse("Could not show this Word file here — use Download to open it.", {
        status: 415,
        headers: { "content-type": "text/plain; charset=utf-8" },
      });
    }
  }
  if (cv.ok) {
    const filename = (cv.fileName ?? (cv.isPdf ? "cv.pdf" : "cv")).replace(/["\r\n]/g, "");
    return new NextResponse(new Uint8Array(cv.bytes), {
      status: 200,
      headers: {
        "Content-Type": cv.contentType,
        "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`,
        // A CV is one candidate's, behind this route's own access test. "public"
        // would let any proxy between here and the browser keep a copy and hand
        // it to the next person who asked (review, 23 Sep).
        "Cache-Control": "private, no-store",
      },
    });
  }
  if (cv.url === undefined) {
    return new NextResponse(cv.detail, { status: cv.status, headers: { "content-type": "text/plain; charset=utf-8" } });
  }
  return NextResponse.redirect(cv.url, { status: 302, headers: { "Cache-Control": "private, no-store" } });
}
