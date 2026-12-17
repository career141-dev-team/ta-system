/**
 * The Ops System's read API (ops docs/15 Part E).
 *
 * What is tested here is the contract, not Convex: the shapes the Ops client
 * already declares in `ops-system/src/lib/ta.ts`, the honest gaps where we
 * have nothing to give, and the routing - because the Ops side keys
 * everything on these field names and would fail silently if one were
 * renamed.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { hasPartnerBearerToken } from "../convex/lib/partnerReadAuth";
import { toOpsClient, toOpsOpening, toOpsPerson, toOpsPipeline, toOpsShortlistApplication } from "../convex/integrations/opsRead";

/* ── The shapes are the Ops client's ───────────────────────────── */

const person = toOpsPerson({
  _id: "u1",
  fullName: "A Recruiter",
  email: "ta@career141.test",
  role: "recruiter",
  isActive: true,
} as never);
assert.deepEqual(person, {
  id: "u1",
  fullName: "A Recruiter",
  email: "ta@career141.test",
  taRole: "recruiter",
  isActive: true,
});

const client = toOpsClient({
  _id: "c1",
  name: "SAMPLE CLIENT",
  nameKey: "sampleclient",
  industry: "Manufacturing",
  contacts: [
    { name: "Their HR", title: "HR Manager", email: "hr@example.test", isPrimary: true },
    { name: "Their MD", title: "Managing Director", email: "md@example.test", isPrimary: false },
  ],
  esaSignedAt: 1_762_000_000_000,
  status: "active",
} as never);
assert.equal(client.id, "c1");
assert.equal(client.nameKey, "sampleclient");
assert.equal(client.esaSignedAt, 1_762_000_000_000);
// The primary contact is who a client set goes to, which is what Ops reads as
// "hr". Everyone else keeps their own title rather than being invented a role.
assert.deepEqual(client.contacts, [
  { name: "Their HR", email: "hr@example.test", role: "hr", phone: null },
  { name: "Their MD", email: "md@example.test", role: "Managing Director", phone: null },
]);
// We hold no ops owner: who owns a client on the Ops side is their record.
assert.equal(client.opsOwnerId, null);

// An industry nobody filled in comes back as null, not an empty string: Ops
// shows "not known" for one and an empty box for the other.
assert.equal(
  toOpsClient({ _id: "c2", name: "X", nameKey: "x", industry: "", contacts: [], status: "active" } as never).industry,
  null,
);

const opening = toOpsOpening({
  _id: "j1",
  title: "Head of finance",
  clientId: "c1",
  status: "active",
  positionStatus: "searching",
  primaryRecruiterId: "u1",
  taLeadId: "u2",
  headcount: 2,
  assignedAt: 1_762_100_000_000,
} as never);
assert.deepEqual(opening, {
  id: "j1",
  title: "Head of finance",
  clientId: "c1",
  // The Master Sheet column wins where it is set, because it is the one the
  // desk keeps true.
  status: "searching",
  primaryRecruiterId: "u1",
  taLeadId: "u2",
  headcount: 2,
  assignedAt: 1_762_100_000_000,
});

// An older job has no normalised client and no headcount. It is still
// returned - a position Ops cannot match is a question for a person, not a
// silent gap - with one head, which is what one opening means.
const old = toOpsOpening({ _id: "j2", title: "Old role", status: "closed" } as never);
assert.equal(old.clientId, "");
assert.equal(old.headcount, 1);
assert.equal(old.taLeadId, null);

const pipeline = toOpsPipeline([
  { _id: "a1", candidateName: "One", currentStage: "client_review", setNumber: 1, backupForApplicationId: null },
  { _id: "a2", candidateName: "Two", currentStage: "client_review", setNumber: 1 },
  { _id: "a3", currentStage: "interview", setNumber: null, backupForApplicationId: "a1" },
] as never);
assert.equal(pipeline.applications.length, 3);
assert.deepEqual(pipeline.counts, { client_review: 2, interview: 1 });
assert.equal(pipeline.applications[1].backupForApplicationId, null);
assert.equal(pipeline.applications[2].candidateName, "", "a nameless row is empty, never undefined");

/* ── The door ──────────────────────────────────────────────────── */

const token = "o".repeat(43);
assert.equal(await hasPartnerBearerToken(`Bearer ${token}`, token), true);
assert.equal(await hasPartnerBearerToken(`Bearer ${"x".repeat(43)}`, token), false);
assert.equal(await hasPartnerBearerToken(`Bearer ${token}`, undefined), false, "no key set is not a way in");

const http = readFileSync(path.resolve("convex/http.ts"), "utf8");
for (const route of [
  '{ path: "/integrations/v1/people", method: "GET", handler: opsReadPeople }',
  '{ path: "/integrations/v1/clients", method: "GET", handler: opsReadClients }',
  '{ path: "/integrations/v1/openings", method: "GET", handler: opsReadOpenings }',
  '{ pathPrefix: "/integrations/v1/openings/", method: "GET", handler: opsReadOpening }',
]) {
  assert.ok(http.includes(route), "Missing route: " + route);
}

// The Ops endpoints have their own key. If this ever reads the planner's
// token, one integration's key silently unlocks the other's data.
const handlers = readFileSync(path.resolve("convex/integrations/opsReadHttp.ts"), "utf8");
assert.ok(handlers.includes("process.env.OPS_API_TOKEN"), "Ops reads must use their own token");
assert.equal(handlers.includes("CAPACITY_PLANNER_READ_TOKEN"), false, "and never the planner's");
// Read-only, and provably so: nothing that changes a row.
for (const word of ["runMutation", "ctx.db.insert", "ctx.db.patch", "ctx.db.delete"]) {
  assert.equal(handlers.includes(word), false, "The Ops read API must not " + word);
}
// There is exactly one action, and it is the partner API's own CV download -
// a read that has to sign a URL. Any other action here would need its own
// reason, so the test names this one rather than allowing actions in general.
const actions = [...handlers.matchAll(/ctx\.runAction\((\w+)/g)].map((m) => m[1]);
assert.deepEqual(actions, ["cvDownloadRef"], "The only action is the signed CV download");
assert.ok(
  handlers.includes('"integrations/partnerRead:getCvDownload"'),
  "and it is the partner API's own, not a second copy of it",
);

/* ── The Director's shortlist (17 Dec) ─────────────────────────── */

const shortlisted = toOpsShortlistApplication({
  _id: "app1",
  candidateId: "cand1",
  candidateName: "A Candidate",
  candidateEmail: "a@example.test",
  candidatePhone: "",
  candidateTitle: "Accountant",
  candidateExperience: 6,
  candidateCurrentSalary: 150000,
  candidateExpectedSalary: 200000,
  candidateNoticePeriodDays: 30,
  cvFileId: "cv1",
  currentStage: "director_shortlist",
  lastStageChangedAt: 5,
  stageHistory: [
    { stage: "director_shortlist", enteredAt: "2026-12-01T00:00:00.000Z", changedBy: "system" },
    { stage: "follow_up", enteredAt: "2026-12-02T00:00:00.000Z", changedBy: "system" },
    { stage: "director_shortlist", enteredAt: "2026-12-03T00:00:00.000Z", changedBy: "system" },
  ],
} as never);
assert.deepEqual(shortlisted, {
  id: "app1",
  candidateId: "cand1",
  candidateName: "A Candidate",
  candidateEmail: "a@example.test",
  // An empty phone is "not known", not an empty box.
  candidatePhone: null,
  candidateTitle: "Accountant",
  candidateExperience: 6,
  currentSalary: 150000,
  expectedSalary: 200000,
  noticePeriodDays: 30,
  noticePeriodText: null,
  // The latest time they reached the Director's shortlist, not the first.
  shortlistedAt: Date.parse("2026-12-03T00:00:00.000Z"),
  hasCv: true,
  cvPath: "/integrations/v1/applications/app1/cv",
});
// No CV on record: no path to a file that is not there.
const noCv = toOpsShortlistApplication({ _id: "app2", candidateId: "c2", currentStage: "director_shortlist", lastStageChangedAt: 7 } as never);
assert.equal(noCv.hasCv, false);
assert.equal(noCv.cvPath, null);
assert.equal(noCv.shortlistedAt, 7);
// Found by moving a person on a local stack: the application's own copies were empty, the candidate record
// had everything (and the board showed it). The API reads the candidate when the copy is missing.
const bare = toOpsShortlistApplication(
  { _id: "app3", candidateId: "cand3", currentStage: "director_shortlist", lastStageChangedAt: 9 } as never,
  {
    fullName: "  Sanduni Fernando ",
    email: "candidate8@example.test",
    phone: "0700010007",
    currentJobTitle: "Finance Manager",
    totalExperienceYears: 9,
    currentSalary: 300000,
    expectedSalary: 400000,
    noticePeriodDays: 28,
    noticePeriod: " 1 month ",
    cvUploadId: "cvu1",
  } as never,
);
assert.equal(bare.candidateName, "Sanduni Fernando");
assert.deepEqual(
  [bare.candidateEmail, bare.candidatePhone, bare.candidateTitle, bare.candidateExperience, bare.currentSalary, bare.expectedSalary, bare.noticePeriodDays],
  ["candidate8@example.test", "0700010007", "Finance Manager", 9, 300000, 400000, 28],
);
assert.equal(bare.noticePeriodText, "1 month", "the notice as said, trimmed, beside the day count");
assert.equal(bare.hasCv, true, "a CV on the candidate counts, as it does for Director Review");
assert.equal(bare.cvPath, "/integrations/v1/applications/app3/cv");
// The application's own copy still wins when it has one.
const both = toOpsShortlistApplication(
  { _id: "app4", candidateId: "c4", candidateName: "Copy Name", candidateEmail: "copy@example.test", currentStage: "director_shortlist", lastStageChangedAt: 1 } as never,
  { fullName: "Record Name", email: "record@example.test" } as never,
);
assert.deepEqual([both.candidateName, both.candidateEmail], ["Copy Name", "copy@example.test"]);
// A candidate that cannot be read leaves the same nulls as before, not a crash.
assert.equal(toOpsShortlistApplication({ _id: "app5", candidateId: "c5", currentStage: "director_shortlist", lastStageChangedAt: 1 } as never, null).candidateName, "");
assert.ok(handlers.includes('"integrations/opsRead:opsShortlistCvId"'), "/cv asks for the candidate-aware CV lookup");
assert.ok(handlers.includes('"integrations/opsRead:opsPreparedCvId"'), "and /prepared-cv keeps its own, unchanged");
assert.ok(handlers.includes('parts[1] === "shortlist"'), "The shortlist is served under /openings/{id}/shortlist");
assert.ok(handlers.includes('parts[1] !== "cv"'), "and its cvPath is a route that exists");

console.log("  ok  ops read API: shapes, honest gaps, routes, its own key, read-only, shortlist");
