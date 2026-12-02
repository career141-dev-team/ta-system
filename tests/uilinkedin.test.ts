/**
 * AURA's LinkedIn Job fixes (meeting, 1 Dec 2026): both links saved on add, counts
 * read from the applications, experience on each applicant, newest shortlist on top.
 */
import assert from "node:assert/strict";
import fs from "node:fs";

let n = 0;
const ok = (l: string, f: () => void) => { f(); n++; console.log(`  ok   ${l}`); };
const read = (f: string) => fs.readFileSync(f, "utf8");
const posts = read("convex/ui/posts.ts");
const view = read("apps/new-ui/src/app/openings/[id]/LinkedInJobView.tsx");

ok("adding a post saves the public link, checked as on edit", () => {
  const add = posts.split("export const addPost")[1].split("export const updatePost")[0];
  assert.ok(add.includes("publicUrl: publicLink") && add.includes("isPublicJobPage(publicLink)"));
  assert.ok(/doAdd\(\{[^}]*publicLink: p\.publicLink/.test(view));
});
ok("Today and New are counted from applications, scoops left out of Today", () => {
  const list = posts.split("export const list")[1];
  assert.ok(!list.includes("p.cvCountToday") && list.includes("colomboDayStart") && list.includes("scoopReceivedAt"));
});
ok("applicants carry their job history", () => {
  const q = read("convex/ui/opening.ts").split("export const postApplicants")[1].split("export const matches")[0];
  assert.ok(q.includes("candidateResumes") && q.includes("jobs: recent.map"));
});
ok("no Pause button", () => assert.ok(!view.includes('"Pause"') && !view.includes("Pause this post first")));
ok("follow-up shows the newest reply or shortlist first, and marks LinkedIn Jobs people", () => {
  const q = read("convex/ui/pipeline.ts");
  assert.ok(q.includes("a.lastCandidateReplyAt ?? 0, a.shortlistedAt ?? 0") && q.includes("fromLinkedInJobs"));
});

console.log(`\n${n} passed, 0 failed`);
