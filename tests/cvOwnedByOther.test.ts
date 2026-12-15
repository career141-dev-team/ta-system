// QA 14 Dec 2026: Pipeline card owned by another TA shows a clear explanation
// instead of generic "This CV could not be opened" / "Could not load the saved details".
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(import.meta.dirname, "..");
const read = (rel: string) => fs.readFileSync(path.join(root, rel), "utf8");

// 1. serveCv (used by /api/ui/cv) and /api/ui/cv-box return 403 "Shortlisted by <name>" when another TA owns the application.
const cvServe = read("src/lib/cvServe.ts");
assert.match(cvServe, /cvOwnerOtherTa\(user, appId\)/, "serveCv checks cvOwnerOtherTa");
assert.match(cvServe, /new NextResponse\(`Shortlisted by \$\{owner\}`, \{ status: 403 \}\)/, "serveCv returns 403 with owner name");

const cvBoxRoute = read("src/app/api/ui/cv-box/route.ts");
assert.match(cvBoxRoute, /cvOwnerOtherTa\(user, app\.id\)/, "/api/ui/cv-box checks cvOwnerOtherTa");
assert.match(cvBoxRoute, /message: `Shortlisted by \$\{owner\}` \}, 403\)/, "/api/ui/cv-box returns 403 with owner name");

const cvAccess = read("src/lib/cvAccess.ts");
assert.match(cvAccess, /export function cvOwnerOtherTa/, "cvAccess exports cvOwnerOtherTa");
assert.match(cvAccess, /visibleToSeat\(\[app\], seat\)\.length === 1\) return null;/, "leads/admins still open everything");

// 2. PipelineBoard + CardMenu + CvPreview + CvPages.
const board = read("apps/new-ui/src/app/openings/[id]/PipelineBoard.tsx");
assert.match(board, /Shortlisted by \{p\.lockedBy\}/, "Board and List cards show Shortlisted by <name> chip");
assert.match(board, /lockedBy=\{cvFor\.lockedBy \?\? undefined\}/, "CvPreview receives lockedBy");

const menu = read("apps/new-ui/src/app/openings/[id]/CardMenu.tsx");
assert.match(menu, /Shortlisted by \{lockedBy\} - only they or a TA Lead can work this candidate\./, "CardMenu explains locked card");

const preview = read("apps/new-ui/src/app/openings/[id]/CvPreview.tsx");
assert.match(preview, /if \(!live \|\| !appId \|\| lockedBy\) return;/, "CvPreview skips /api/ui/cv-box when lockedBy is set");
assert.match(preview, /\{name\} was shortlisted by \{lockedBy\}\. Only they or a TA Lead can open this CV\./, "CvPreview shows plain locked message");
assert.match(preview, /\{!auraOpen && !lockedBy && \(/, "CvPreview hides Replace CV / AURA buttons when lockedBy is set");

const pages = read("apps/new-ui/src/app/openings/[id]/CvPages.tsx");
assert.match(pages, /if \(res\.status === 403\)/, "CvPages surfaces 403 text from /api/ui/cv");
assert.match(pages, /\{failReason \|\| "This CV could not be opened\."\}/, "CvPages shows server 403 reason");

const uiRules = read("convex/ui/rules.ts");
assert.match(uiRules, /lockedBy: locked \?/, "toCard only sets lockedBy when locked (never for leads/admins)");

console.log("cvOwnedByOther: all checks passed");
