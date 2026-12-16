/**
 * The new UI's CV routes on the old server (D6, 19 Nov): the CV file, the Prepared
 * CV and the box position. Each runs the old route or action itself, so access,
 * Word -> PDF, stamping and the position checks stay in one place; only the new
 * UI's own address may call them from a browser.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { uiCors, withCors } from "../src/lib/uiCors";

let n = 0;
const ok = (l: string, f: () => void) => { f(); n++; console.log(`  ok   ${l}`); };
const read = (p: string) => fs.readFileSync(p, "utf8");

ok("CORS only for new.career141.com", () => {
  assert.equal(uiCors("https://new.career141.com")["access-control-allow-origin"], "https://new.career141.com");
  assert.deepEqual(uiCors("https://evil.example"), {});
  assert.deepEqual(uiCors(null), {});
});
ok("withCors adds the header to a response", () => {
  const r = withCors(new Response("x"), "https://new.career141.com");
  assert.equal(r.headers.get("access-control-allow-origin"), "https://new.career141.com");
});
ok("CV file shares the old CV route's access, Word -> PDF and headers (lib/cvServe)", () => {
  const s = read("src/app/api/ui/cv/route.ts");
  const old = read("src/app/api/cv/[candidateId]/route.ts");
  assert.ok(s.includes("serveCv(") && old.includes("serveCv("));
  assert.ok(s.includes("pdf: true"));
  assert.ok(!/cvBytes\(|mayOpenCv\(|wordToPdf\(/.test(s + old), "access stays in one place");
  assert.ok(read("src/lib/cvServe.ts").includes("mayOpenCv(user, candidateId, appId)"));
});
ok("the CV route asks who is signed in before loading anything", () => {
  const s = read("src/app/api/ui/cv/route.ts");
  assert.ok(s.indexOf("currentUser()") > 0 && s.indexOf("currentUser()") < s.indexOf("primeApplication("));
});
ok("a database CV (no application) never waits for the whole desk", () => {
  const s = read("src/app/api/ui/cv/route.ts");
  assert.ok(!s.includes("primeStore"));
});
ok("the new UI's PDF CVs stream as they arrive; the old route keeps the whole-file path", () => {
  assert.ok(read("src/app/api/ui/cv/route.ts").includes("stream: true"));
  assert.ok(!read("src/app/api/cv/[candidateId]/route.ts").includes("stream:"));
  const serve = read("src/lib/cvServe.ts");
  assert.ok(serve.indexOf("cvStream(") < serve.indexOf("cvBytes(candidateId"), "stream first, whole file as the fallback");
  assert.ok(/\.pdf\$\/i\.test/.test(read("src/lib/cvAccess.ts")), "only a plain PDF streams; Word is converted whole");
});
ok("an R2 link is signed on this server first, the backend action is the fallback", () => {
  const b = read("src/data/convex/backend.ts");
  const fn = b.slice(b.indexOf("export async function cvLink"), b.indexOf("export async function cvFile"));
  assert.ok(fn.indexOf("signR2Here(") > 0 && fn.indexOf("signR2Here(") < fn.indexOf('"storage/r2:generateDownloadUrl"'));
});
ok("a Word CV's PDF is made once, kept in R2 and served only while made from the file on record", () => {
  const c = read("convex/candidates/candidates.ts");
  assert.ok(c.includes("pdfKey: upload.pdfKey && upload.pdfFrom === cvSourceOf(upload) ? upload.pdfKey : null"));
  const set = c.slice(c.indexOf("export const setCvPdf"), c.indexOf("export const fetchBatchForDeletion"));
  assert.ok(set.includes("cvSourceOf(upload) !== args.from) return { saved: false }"), "a replaced file is never given an old PDF");
  const serve = read("src/lib/cvServe.ts");
  // New UI only (keepAt is read only for the stream), kept after the answer; the upload is
  // read BEFORE the file (16 Dec 2026: a Replace CV in between put the old PDF on the new upload).
  assert.ok(/const keepAt = opts\.stream && !download/.test(serve) && serve.indexOf("after(") > serve.indexOf("wordToPdf("), "kept after the answer, new UI only");
  assert.ok(serve.indexOf("const keepAt = ") < serve.indexOf("await cvBytes("), "the upload is read before the file");
  assert.ok(read("src/lib/cvAccess.ts").includes("backend.cvPdfInfo(candidateId)"), "a later view streams the kept PDF");
});
ok("the new UI may read a CV straight from storage, after the same access test", () => {
  const serve = read("src/lib/cvServe.ts");
  assert.ok(serve.indexOf("mayOpenCv(") < serve.indexOf("cvDirectLink("), "access first");
  assert.ok(read("src/app/api/ui/cv/route.ts").includes('link: req.nextUrl.searchParams.get("link") === "1"'));
  assert.ok(read("src/lib/cvAccess.ts").includes("internalUploadUrl(at.url) === at.url"), "never an address only the server can reach");
  const pages = read("apps/new-ui/src/app/openings/[id]/CvPages.tsx");
  assert.ok(pages.includes("direct = false") && pages.includes("disableRange: true, disableStream: true"), "storage refusing falls back to the streamed route");
});
ok("the CV route says how long each step took, readable by the new UI", () => {
  const s = read("src/app/api/ui/cv/route.ts");
  assert.ok(s.includes('"server-timing"') && s.includes('"timing-allow-origin"'));
});
ok("the CV routes load one opening, not every application on the desk", () => {
  for (const f of ["src/app/api/ui/cv/route.ts", "src/app/api/ui/cv-box/route.ts"]) assert.ok(!read(f).includes("allApplications"), f);
  const p = read("src/lib/primeApplication.ts");
  assert.ok(p.includes("{ openingId: row.openingId }"));
});
ok("a row newer than the opening held makes that opening be read again", () => {
  const p = read("src/lib/primeApplication.ts");
  assert.ok(p.includes("!repo.application(appId)") && p.includes("staleOpening(row.openingId)"));
});

ok("Prepared CV runs the old prepared-cv route", () => {
  assert.ok(read("src/app/api/ui/prepared-cv/route.ts").includes('from "@/app/api/prepared-cv/[appId]/route"'));
});
ok("box position runs the old action, only its own fields", () => {
  const s = read("src/app/api/ui/prepared-cv-box/route.ts");
  assert.ok(s.includes("savePreparedCvBox(form)") && s.includes('["appId", "openingId", "x", "y", "width", "reset"]'));
  assert.ok(!/repo\.setPreparedCvBox/.test(s));
});

console.log(`\n${n} passed, 0 failed`);
