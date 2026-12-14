// QA 14 Dec 2026: regression checks for A6 (Scoops upload & L sheets),
// A7 (LinkedIn post delete), and A8 (EOD duplicate & ChatGPT share link).
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { validateResearchLink } from "../src/lib/eod-format";

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

// A6: Scoops upload queue, empty-file guard, "Could not be read" badge, 50-ID status cap, L sheets upsert.
const scoopsView = read("apps/new-ui/src/app/openings/[id]/ScoopsView.tsx");
assert.match(scoopsView, /const MAX_FILES = 30;/, "Scoops allows 30 CVs at once");
assert.match(scoopsView, /const UPLOAD_CONCURRENCY = 3;/, "Scoops queues uploads with 3 workers");
assert.match(scoopsView, /f\.size > 0 && f\.size <= MAX_BYTES/, "Scoops refuses 0-byte files before upload");
assert.match(scoopsView, /Waiting to upload…/, "Queued files show waiting status");
assert.match(scoopsView, />Could not be read<\/span>/, "Failed/scanned CV badge reads 'Could not be read'");

const scoopUpload = read("convex/ta/scoopUpload.ts");
assert.match(scoopUpload, /cvUploadIds\.slice\(0, 50\)/, "scoopUpload.status tracks up to 50 uploads");
assert.match(scoopUpload, /ctx\.db\.insert\("linkVault"/, "fileScoop adds scoop CVs to linkVault (L sheets)");
assert.match(scoopUpload, /sourcingChannel: "SCOOP"/, "linkVault row marks SCOOP channel");
assert.match(scoopUpload, /workLocationId: upload\.workLocationId/, "fileScoop sets workLocationId on linkVault row");

// A6 review: SCOOP rows in linkVault must NOT count as LinkedIn work.
const targetsSrc = read("convex/ta/targets.ts");
assert.match(targetsSrc, /linksToday: links\.filter\(\(l\) => l\.sourcingChannel !== "SCOOP"\)\.length/, "targets.linksToday excludes SCOOP rows");

const eodComposeSrc = read("convex/lib/eodCompose.ts");
assert.match(eodComposeSrc, /const scouted = vault\.filter\(\s*\(v\) =>\s*v\.sourcingChannel !== "SCOOP"/, "eodCompose scouted excludes SCOOP rows");

const workdayChecksSrc = read("convex/lib/workdayChecks.ts");
assert.match(workdayChecksSrc, /links\.filter\(l => l\.sourcingChannel !== "SCOOP" && !!linkKey\(l\.linkedinUrl\)\)/, "workdayChecks excel_profiles excludes SCOOP rows");

// JD review auto-confirmation when opening an approved JD.
const jdViewSrc = read("apps/new-ui/src/app/openings/[id]/JobDescriptionView.tsx");
assert.match(jdViewSrc, /saveCheck\(\{ jobId: live\.job, kind: "jd" \}\)/, "JobDescriptionView auto-confirms approved JD review");

const uiOpening = read("convex/ui/opening.ts");
assert.match(uiOpening, /cvUploadIds\.slice\(0, 50\)/, "ui/opening:scoopStatus tracks up to 50 uploads");

// A7: LinkedIn post delete uses bounded batch + background detach, and UI handles rejections safely.
const uiPosts = read("convex/ui/posts.ts");
const deleteBlock = uiPosts.slice(uiPosts.indexOf("export const deletePost"), uiPosts.indexOf("export const moveCvs"));
assert.doesNotMatch(deleteBlock, /\.collect\(\)/, "deletePost must not call unbounded .collect()");
assert.match(deleteBlock, /\.take\(DELETE_DETACH_BATCH\)/, "deletePost bounds application reads");
assert.match(deleteBlock, /detachDeletedPostApps/, "deletePost schedules background detach for large posts");

const linkedinView = read("apps/new-ui/src/app/openings/[id]/LinkedInJobView.tsx");
assert.match(linkedinView, /try \{\s*const d = \(await call\)/, "LinkedInJobView saved() catches rejected mutations");
assert.match(linkedinView, /if \(ok\) setChosen\(ALL\)/, "LinkedInJobView remove() only switches view after delete succeeds");

// A8: ChatGPT share link only (both backend validator and New UI).
const dailyEmailView = read("apps/new-ui/src/app/openings/[id]/DailyEmailView.tsx");
assert.match(dailyEmailView, /\/\^\\\/share\\\/\(e\\\/\)\?\[\\w-\]\{8,\}\\\/\?\$\//, "DailyEmailView anchors share link path");
assert.equal(validateResearchLink("https://chatgpt.com/share/abcd1234efgh").ok, true, "share link passes");
assert.equal(validateResearchLink("https://chatgpt.com/c/12345678-aaaa-bbbb").ok, false, "private /c/ link refused");
assert.equal(validateResearchLink("https://chatgpt.com/share/abcd1234efgh/extra").ok, false, "trailing junk refused");

console.log("qaA6A7A8: all checks passed");
