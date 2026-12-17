/**
 * Every Convex function is internal.
 *
 * A public Convex function can be called by anyone who knows the deployment
 * URL, with no key. The TA functions read candidates' personal data and write
 * any row (ta/commit:apply), and they trust the caller to have checked who is
 * acting — which only holds when the caller is the TA server with the admin
 * key. So a public `query(`, `mutation(` or `action(` in convex/ta fails here.
 *
 * 2 Oct 2026: the same now holds for every module. About 300 of the older
 * functions outside convex/ta were public and checked nobody — one wiped the
 * database, one made every user an admin, others signed links to any CV or
 * messaged candidates. The app calls them with the admin key, which reaches
 * internal functions too, so none needs to be public. httpAction routes are
 * the outside world's way in and check their own signatures (convex/http.ts).
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

let passed = 0;
let failed = 0;
const ok = (name: string, cond: boolean, detail = "") => {
  if (cond) { passed++; console.log(`  ok   ${name}`); }
  else { failed++; console.log(`  FAIL ${name}${detail ? ` — ${detail}` : ""}`); }
};

/**
 * Functions deliberately left public, as "path:name". Each needs its own check
 * of who is calling, and a line here saying what it is. Keep it empty.
 */
const ALLOWED_PUBLIC = new Set<string>([
  // The new UI's door (18 Nov). No actorId: the person is the verified Clerk
  // identity (convex/ui/me.ts uiUser), and every write calls the internal
  // rule with that person's id. tests/uidoor.test.ts holds both.
  "ui/adminAsk:ask",
  "ui/adminHome:today",
  "ui/adminView:people",
  "ui/adminView:report",
  "ui/me:whoAmI",
  "ui/me:setPhone",
  "ui/me:setTimeZone",
  "ui/pipeline:board",
  "ui/pipeline:move",
  "ui/pipeline:shortlist",
  "ui/openings:list",
  "ui/opening:summary",
  "ui/opening:scoops",
  "ui/opening:postApplicants",
  "ui/opening:matches",
  "ui/opening:strategies",
  "ui/opening:setFollowUp",
  "ui/opening:setConfidential",
  "ui/opening:rerunMatching",
  "ui/opening:saveJd",
  "ui/opening:scoopUploadUrl",
  "ui/opening:queueScoop",
  "ui/opening:scoopStatus",
  "ui/opening:retryScoop",
  "ui/manage:setQuestions",
  "ui/manage:acceptStrategies",
  "ui/manage:submitStrategies",
  "ui/manage:removeFromOpening",
  "ui/manage:notForJob",
  "ui/manage:addLinkedin",
  "ui/team:team",
  "ui/team:setTeam",
  "ui/team:setStage",
  "ui/placements:status",
  "ui/placements:setTarget",
  // TA Track for the new UI (21 Nov, R3): admins and TA leads only, read only.
  "ui/track:report",
  // Profile Feedback numbers (30 Nov): own numbers, or any TA's for a lead; read only.
  "ui/feedbackNumbers:month",
  // Master Sheet (2 Dec, stage C): the old lists for the desk; no link or number leaves. Read only.
  "ui/masterSheet:search",
  "ui/masterSheet:list",
  // 3 Dec: the Master Sheet as a chat - totals, people search, and a person's own saved shortcuts.
  "ui/masterSheet:overview",
  "ui/masterSheet:people",
  "ui/masterSheet:saved",
  "ui/masterSheet:save",
  "ui/masterSheet:unsave",
  // Take an old prospect for my opening: the only way their link and phone leave (3 Dec).
  "ui/masterSheet:use",
  // People hunted for a position, and the Idea Hub (3 Dec).
  "ui/masterSheet:hunted",
  "ui/masterSheet:browse",
  // The library laid out like Openings (9 Dec): positions, their CVs, sheets, file links.
  "ui/masterSheet:years",
  "ui/masterSheet:positions",
  "ui/masterSheet:position",
  "ui/masterSheet:files",
  "ui/masterSheet:sheetFile",
  "ui/masterSheet:sheetRowsOf",
  "ui/pastFile:link",
  "ui/masterAsk:read",
  "ui/masterSheet:ideas",
  "ui/masterSheet:addIdea",
  "ui/masterSheet:helped",
  "ui/followUp:chat",
  "ui/followUp:act",
  // The opening page rings (21 Nov, R5): the old Overview targets, read only.
  "ui/opening:targets",
  "ui/opening:setTargets",
  "ui/access:available",
  "ui/access:request",
  "ui/access:pending",
  "ui/access:decide",
  "ui/posts:addPost",
  "ui/posts:updatePost",
  "ui/posts:setPostStatus",
  "ui/posts:deletePost",
  "ui/posts:moveCvs",
  "ui/posts:moveToOpening",
  "ui/posts:list",
  "ui/posts:testSubject",
  "ui/posts:unmatched",
  "ui/day:today",
  // AURA on Today (19 Nov, E5 group 1): the desk it reads and the one AI ask.
  "ui/desk:desk",
  "ui/desk:things",
  "ui/aura:askToday",
  // AURA reads a new opening's brief (20 Nov, D11 item 1).
  "ui/brief:read",
  // AURA on a CV: the green box in the TA's words, and questions (20 Nov, D11 item 4).
  "ui/cvAgent:ask",
  "ui/cvMarks:get",
  "ui/cvMarks:save",
  "ui/eodDraft:notes",
  // The lead/Director/Ops home chat and the Strategy plan chat with Haiku (20 Nov, D11 item 5).
  "ui/homeAsk:home",
  "ui/homeAsk:plan",
  // Voice typing: punctuation and grammar after the mic stops (30 Nov), saves no text.
  "ui/dictation:tidy",
  "ui/lead:desk",
  "ui/homes:director",
  "ui/homes:ops",
  "ui/myDay:today",
  "ui/plan:team",
  "ui/searches:record",
  "ui/searches:recent",
  "ui/searches:remove",
  "ui/searches:turns",
  "ui/searches:projects",
  "ui/searches:saveProject",
  "ui/searches:removeProject",
  "ui/searches:moveChat",
  "ui/linkedinSearch:status",
  "ui/linkedinSearch:start",
  "ui/linkedinSearch:run",
  "ui/linkedinSearch:recent",
  "ui/linkedinSearch:cancel",
  "ui/plan:today",
  "ui/plan:saveDraft",
  "ui/plan:approve",
  "ui/plan:replan",
  "ui/plan:setTask",
  "ui/plan:close",
  "ui/plan:snooze",
  "ui/planTalk:change",
  "ui/opening:saveRequirements",
  "ui/day:refreshChecks",
  "ui/day:start",
  "ui/day:addPosition",
  "ui/day:removePosition",
  "ui/plan:approveChanges",
  "ui/plan:keepPlan",
  "ui/plan:undo",
  "ui/day:setWorkType",
  "ui/day:excuseCheck",
  "ui/day:carry",
  "ui/day:markReviewed",
  "ui/day:finish",
  "ui/day:decide",
  "ui/day:saveCheck",
  "ui/day:setWorkingStage",
  "ui/day:bell",
  "ui/day:markRead",
  "ui/day:markAllRead",
  "ui/email:emails",
  "ui/email:sent",
  "ui/email:addMidday",
  "ui/email:saveDraft",
  "ui/email:preflight",
  "ui/email:settle",
  "ui/email:compose",
  "ui/emailSend:sendMidday",
  "ui/emailSend:openMidday",
]);

const PUBLIC = /export\s+(?:const\s+(\w+)\s*=|(default))\s*(query|mutation|action)\s*\(/g;

const root = join(process.cwd(), "convex");
const walk = (d: string): string[] =>
  readdirSync(d).flatMap((f) => {
    const p = join(d, f);
    if (statSync(p).isDirectory()) return f === "_generated" || f === "node_modules" ? [] : walk(p);
    return p.endsWith(".ts") ? [p] : [];
  });

const files = walk(root);
const publics: string[] = [];
for (const file of files) {
  const src = readFileSync(file, "utf8");
  const path = relative(root, file).split("\\").join("/").replace(/\.ts$/, "");
  for (const m of src.matchAll(PUBLIC)) {
    const name = `${path}:${m[1] ?? m[2]}`;
    if (!ALLOWED_PUBLIC.has(name)) publics.push(`${name} (${m[3]})`);
  }
}
ok("no Convex module exports a public query, mutation or action", publics.length === 0, publics.join(", "));
ok("the scan saw the whole backend", files.length > 150, `${files.length} files`);

// The TA functions keep their own, older checks.
const dir = join(root, "ta");
let defined = 0;
for (const f of readdirSync(dir).filter((f) => f.endsWith(".ts"))) {
  const src = readFileSync(join(dir, f), "utf8");
  defined += [...src.matchAll(/export const \w+\s*=\s*internal(Query|Mutation|Action)\(/g)].length;
  ok(`${f} does not call TA functions through the public api`, !/\bapi\.ta\./.test(src));
}
ok("the TA functions were found", defined > 50, `${defined} internal functions`);

// The test catches what it is meant to.
const sample = 'export const a = query({});\nexport default mutation({});\nexport const b = internalQuery({});';
const found = [...sample.matchAll(PUBLIC)].map((m) => m[1] ?? m[2]).join(",");
ok("the pattern finds public functions and skips internal ones", found === "a,default", found);

console.log(`\n${passed} passed, ${failed} failed`);
if (failed) process.exit(1);
