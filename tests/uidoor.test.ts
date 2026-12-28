/**
 * The new UI's door (convex/ui, 18 Nov): the only public functions in the TA
 * backend. They must take the person from the signed-in Clerk identity and
 * nowhere else, reach the same internal rules the old app uses, and answer a
 * refusal in words instead of throwing.
 */
import fs from "node:fs";
import { cleanDictation } from "../convex/ui/dictationRules";
import path from "node:path";
import { cardLimit, inWords, scoopFileRefusal, uploadFault, recentJobs, normalizeQuestions, strategyRowsToSubmit, matchableEmail, moveRefusal, toCard, openingCard, withEdits, BOARD_STAGES, BACKEND_STAGES, daysOpen, columnCount } from "../convex/ui/rules";
import { fillDecision, targetOf } from "../convex/lib/placementCount";
import { isEodCandidateEligible } from "../src/lib/eodEligibility";
import { datesBetween, peopleOf } from "../convex/ui/trackRules";

let pass = 0, fail = 0;
const eq = (l: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log(`${ok ? "  ok  " : "  FAIL"} ${l}${ok ? "" : `  got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`);
};
const read = (p: string) => fs.readFileSync(path.join(process.cwd(), p), "utf8");

// ── Who is asking ──────────────────────────────────────────────────────────
const dir = "convex/ui";
const files = fs.readdirSync(dir).filter((f) => f.endsWith(".ts"));
for (const f of files) {
  const src = read(`${dir}/${f}`);
  eq(`${f}: no actorId argument (the person is the Clerk identity only)`, /actorId\s*:\s*v\./.test(src), false);
  const publicFns = (src.match(/=\s*(query|mutation|action)\(\{/g) ?? []).length;
  // `act(ctx` (ui/day.ts) runs `who(ctx)` before anything else; an action
  // (ui/aura.ts) asks ui/me:whoAmI, which is uiUser, as its first read.
  const checked = (src.match(/await (uiUser|openFor|forOpening|manager|postFor|who)\(ctx|=> act\(ctx|ctx\.runQuery\(api\.ui\.me\.whoAmI/g) ?? []).length;
  if (publicFns) eq(`${f}: every public function asks uiUser first`, checked >= publicFns, true);
}
eq("dictation: punctuation and a grammar fix are kept", cleanDictation("hello i needs a finance manager in colombo", { text: "Hello, I need a finance manager in Colombo." }), "Hello, I need a finance manager in Colombo.");
eq("dictation: an answer to the words is thrown away", cleanDictation("what is the salary for this role", { text: "The salary for this role depends on experience and is usually negotiated." }), null);
eq("dictation: a changed figure is thrown away", cleanDictation("offer 150000 with 30 days notice", { text: "Offer 160,000 with 30 days notice." }), null);
eq("dictation: a thousands comma is not a change", cleanDictation("offer 150000 with 30 days notice", { text: "Offer 150,000 with 30 days notice." }), "Offer 150,000 with 30 days notice.");
eq("dictation: no answer at all", cleanDictation("hello there", null), null);
eq("unverified email is never matched", matchableEmail({ tokenIdentifier: "t", subject: "s", email: "a@b.com", emailVerified: false }), null);
eq("email matched lower-cased", matchableEmail({ tokenIdentifier: "t", subject: "s", email: " Asma@Career141.com " }), "asma@career141.com");

// ── The same rules as the old app ──────────────────────────────────────────
const pipeline = read("convex/ui/pipeline.ts");
eq("move goes through the old app's own moveStage", pipeline.includes("internal.ta.applications.moveStage"), true);
eq("shortlist goes through the old app's own shortlist (collision lock)", pipeline.includes("internal.ta.applications.shortlist"), true);
eq("the door never moves a stage itself", /executeStageTransition|currentStage:\s/.test(pipeline), false);
eq("reject needs a reason", moveRefusal("rejected", " "), "Say why they were rejected.");
eq("drop-out needs a reason", moveRefusal("dropped_out", undefined), "Say why they dropped out.");
eq("reject with a reason is fine", moveRefusal("rejected", "Salary too high"), null);
eq("nobody moved into AI Follow-Up by hand", moveRefusal("ai_follow_up", "")?.startsWith("Nobody is moved"), true);
eq("an unknown stage is refused", moveRefusal("new_cv", ""), "That stage does not exist. Reload the page.");

// ── Bounded reads ──────────────────────────────────────────────────────────
eq("cards per column default", cardLimit(undefined), 25);
eq("cards per column capped", cardLimit(10_000), 200);
eq("every column maps to backend stages", BOARD_STAGES.every((s) => BACKEND_STAGES[s].length > 0), true);
eq("the board reads through the job+stage index", pipeline.includes('withIndex("by_job_stage"'), true);
eq("the board never collects a whole table", /\.collect\(\)/.test(pipeline), false);

// ── Refusals in words ──────────────────────────────────────────────────────
eq("Convex wrapping stripped", inWords(new Error("[CONVEX M(ui/pipeline:move)] Uncaught Error: Another recruiter has claimed this candidate.\n    at handler (x.js:1)"), "x"), "Another recruiter has claimed this candidate.");
eq("empty error falls back", inWords(null, "That move could not be made. Try again."), "That move could not be made. Try again.");

// ── A card carries only what it draws ──────────────────────────────────────
const card = toCard(
  { id: "a1", stage: "ta_follow_up", ownerTaId: "u2", isAddOn: false, backupForApplicationId: null, sourcingChannel: "L", setNumber: 1 },
  { fullName: "Nimali Perera", currentJobTitle: "Accountant" },
  ["expected salary"],
  "u1",
  "Hasini Fernando",
);
eq("locked by the other TA's first name", card.lockedBy, "Hasini");
eq("not mine", card.mine, false);
eq("missing details carried", card.missing, ["expected salary"]);
// Another TA's claim locks contact for a TA; a lead or admin still sees it (30 Nov 2026).
const contact = { fullName: "Nimali Perera", phone: "+94 77 123 4567", email: "n@example.com", gender: "Female", educationDegree: "BSc", certifications: ["NDT Level 2"] };
const claimed = { id: "a2", stage: "ta_follow_up", ownerTaId: "u2", isAddOn: false, backupForApplicationId: null, sourcingChannel: "L", setNumber: 1, lastCandidateReplyAt: 5 };
const asTa = toCard(claimed, contact, [], "u1", "Hasini Fernando");
eq("a TA does not see another TA's claimed candidate's phone", asTa.phone, null);
eq("...or email", asTa.email, null);
const asLead = toCard(claimed, contact, [], "u1", "Hasini Fernando", true);
eq("a lead or admin still sees the phone", asLead.phone, "+94 77 123 4567");
eq("...and the email", asLead.email, "n@example.com");
eq("your own claim shows contact", toCard({ ...claimed, ownerTaId: "u1" }, contact, [], "u1", null).phone, "+94 77 123 4567");
eq("a reply on file reads as replied", asTa.replied, true);
eq("filters get gender and education", [asTa.gender, asTa.qualification, asTa.certifications[0]], ["Female", "BSc", "NDT Level 2"]);
eq("the board passes the reply time to the card", /lastCandidateReplyAt: a\.lastCandidateReplyAt/.test(read("convex/ui/pipeline.ts")), true);
eq("no CV text or scores on a card", Object.keys(card).some((k) => /cvText|explanation|embedding/i.test(k)), false);
// Rejection and drop-out reasons stay on the card and are saved by the state machine (28 Dec).
const rejCard = toCard({ ...claimed, stage: "rejected", rejectReason: "Salary too high", droppedOutReason: "Old drop" }, contact, [], "u1", null);
eq("rejected card carries rejectReason only", [rejCard.rejectReason, rejCard.droppedOutReason], ["Salary too high", null]);
const dropCard = toCard({ ...claimed, stage: "dropped_out", rejectReason: "Old reject", droppedOutReason: "No reply" }, contact, [], "u1", null);
eq("dropped out card carries droppedOutReason only", [dropCard.rejectReason, dropCard.droppedOutReason], [null, "No reply"]);
const sm = read("convex/pipeline/pipelineStateMachine.ts");
eq("state machine writes rejectReason, rejectedAt and rejectedBy", /patch\.rejectReason = reason/.test(sm) && /patch\.rejectedAt = now/.test(sm) && /patch\.rejectedBy = actorUserId/.test(sm), true);
eq("ExcelTablesView renders clickable LeadNotesButton", read("apps/new-ui/src/app/openings/[id]/ExcelTablesView.tsx").includes("<LeadNotesButton "), true);
// Email & website campaign tracking: cv@ unmatched rows, testSubject mailbox switch, sourceChannel on applicants (28 Dec).
eq("unmatched scans cv@career141.com as well as linkedin@", read("convex/ta/unmatched.ts").includes('"cv@career141.com"'), true);
eq("testSubject supports cv@ mode (not only linkedinOnly)", /linkedinOnly:\s*!emailMode/.test(read("convex/ui/posts.ts")), true);
eq("postApplicants returns sourceChannel", /sourceChannel:/.test(read("convex/ui/opening.ts")), true);

// ── Only writes whose rules live in the backend ───────────────────────────
const opening = read("convex/ui/opening.ts");
eq("the door never calls the generic save (its rules live in the old app)", /commit\.apply|commit:apply/.test(opening + pipeline), false);
eq("approve JD is not in the door (Research and Suggestions start in the old app)", /approveJd/.test(opening.replace(/\/\/.*$/gm, "")), false);
eq("scoop size is read from storage, not the browser", opening.includes("ctx.db.system.get(args.storageId)"), true);
eq("scoop: empty file", scoopFileRefusal("a.pdf", 0, "application/pdf"), "Choose a CV file first.");
eq("upload fault: a scan is the sender's to fix", uploadFault("Could not recover enough text").who, "you");
eq("upload fault: a model failure is ours", uploadFault("LLM failed to extract candidate data: DeepSeek failed").who, "us");
eq("upload fault: a timeout is ours", uploadFault("timed out after 90 s").who, "us");
eq("upload fault: nothing recorded is ours", uploadFault(undefined).who, "us");
eq("scoops: the old definition (scoopReceivedAt or sent-by), never the database-match label", (() => { const b = read("convex/ui/opening.ts").split("export const scoops = query")[1].split("export const postApplicants")[0]; return b.includes("a.scoopReceivedAt || a.scoopFromUserId") && !b.includes("taSourcingChannel") && !b.includes("a.scoopAt"); })(), true);
eq("search history: delete takes own rows only", (() => { const b = read("convex/ui/searches.ts").split("export const remove")[1].split("export const recent")[0]; return b.includes("by_user") && b.includes("w.user._id") && b.includes("startsWith"); })(), true);
eq("search history: a chat with its own id is deleted only by that id", read("convex/ui/searches.ts").split("export const remove")[1].split("export const recent")[0].includes("r.chatId ? r.chatId === chatId"), true);
eq("search history: the list sends no saved turns", read("convex/ui/searches.ts").split("export const recent")[1].split("export const turns")[0].includes("turnsJson:"), false);
eq("search projects: only the person's own project is ever used", (() => { const b = read("convex/ui/searches.ts").split("async function ownProject")[1].split("\n}")[0]; return b.includes("normalizeId") && b.includes("p.userId === userId"); })(), true);
eq("search projects: list, save, delete and move all go through ownProject or by_user", ["export const projects", "export const saveProject", "export const removeProject", "export const moveChat"].every((k) => { const b = read("convex/ui/searches.ts").split(k)[1].split("\nexport const")[0]; return b.includes("who(ctx)") && (b.includes("ownProject") || b.includes("by_user")); }), true);
eq("search projects: deleting a project keeps its chats", read("convex/ui/searches.ts").split("export const removeProject")[1].split("\nexport const")[0].includes("projectId: undefined"), true);
eq("admin home: desk-wide people only, read only", (() => { const b = read("convex/ui/adminHome.ts"); return b.includes("isDeskWideUser(me)") && !/ctx\.db\.(insert|patch|replace|delete)/.test(b) && !b.includes("mutation("); })(), true);
eq("recent jobs: the running job first, then the latest end year, three at most", recentJobs([
  { startDate: "2010", endDate: "2014" }, { startDate: "2019", endDate: "Present" }, { startDate: "2014", endDate: "2019" }, { startDate: "2005", endDate: "2009" },
]).map((j) => j.startDate), ["2019", "2014", "2010"]);
eq("recent jobs: none is none", recentJobs(undefined), []);
eq("matches: the career is read from candidateResumes too", read("convex/ui/opening.ts").split("export const matches")[1].includes("candidateResumes"), true);
eq("filter tags come from the record (industries, school, nationality, country)", ["industries:", "recentSchool(c)", "c?.nationality", "country:"].every((k) => read("convex/ui/opening.ts").split("const filterTags")[1].split("export const matches")[0].includes(k)), true);
eq("filter tags go out on Database CVs, Scoops and LinkedIn Job", (read("convex/ui/opening.ts").match(/\.\.\.filterTags\(c\)/g) ?? []).length, 3);
eq("scoop status: own uploads only, the reader's own stage", read("convex/ui/opening.ts").includes("up.scoopedBy === user._id") && read("convex/ui/opening.ts").includes("internal.ta.scoopUpload.status"), true);
eq("scoop upload: the screen gets the upload's id, which its status read matches", read("convex/ui/opening.ts").includes("cvUploadId: queued.cvUploadId"), true);
eq("scoop: over 10 MB", scoopFileRefusal("a.pdf", 11 * 1024 * 1024, "application/pdf"), "a.pdf is over 10 MB. Save a smaller PDF and try again.");
eq("scoop: rtf refused", scoopFileRefusal("a.rtf", 100, "application/rtf"), "a.rtf is not a PDF or a Word document.");
eq("scoop: docx fine", scoopFileRefusal("a.docx", 100, ""), null);

// ── PR 1b: rules moved out of the old app ──────────────────────────────────
const manage = read("convex/ui/manage.ts");
eq("setQuestions also writes customFollowUpQuestions (the sender reads it)", /customFollowUpQuestions: questionLabels\(next\.questions\)/.test(manage), true);
// Headhunting from the new UI (11 Dec 2026, QA 9 Dec): learning rounds + CV match start from its reads.
const hhRoute = read("src/app/api/ui/hh/route.ts");
eq("ui/hh GET starts learnFromPicks", /await learnFromPicks\(openingId\)/.test(hhRoute), true);
eq("ui/hh GET matches pasted rows", /matchUnchecked\(openingId/.test(hhRoute), true);
eq("ui/links GET matches pasted rows", /matchUnchecked\(openingId/.test(read("src/app/api/ui/links/route.ts")), true);
// Candidate and opening edits from the new UI go through old AURA's own actions (11 Dec 2026).
eq("ui/candidate: contact runs updateCandidateContact", /contact: updateCandidateContact/.test(read("src/app/api/ui/candidate/route.ts")), true);
eq("ui/openings: status + details run the old actions", /status: setOpeningStatus, details: updateOpening/.test(read("src/app/api/ui/openings/route.ts")), true);
// Today's numbers (11 Dec 2026, QA 9 Dec): new CVs = post applicants without scoops, "yesterday" = last worked day.
const myDay = read("convex/ui/myDay.ts");
eq("myDay: new CVs only post applicants, no scoops", /cvsToday: cvs\.filter\(\(a\) => a\.jobPostId && !a\.scoopReceivedAt/.test(myDay), true);
eq("myDay: yesterday is the last worked day", /lt\("date", date\)/.test(myDay), true);
// LinkedIn Job (11 Dec 2026, QA 9 Dec): All posts reads the whole pool, new CVs with no post too,
// under the old TA scope; the subject test uses the mail reader's own rule and posts.
const pool = read("convex/ui/opening.ts").split("export const postApplicants")[1].split("export const")[0];
eq("All posts: postId optional, post-less new CVs kept", /postId: v\.optional/.test(pool) && /currentStage === "new_cvs"/.test(pool), true);
eq("All posts: a TA sees the old scope (own, own posts, others' shortlisted)", /isDeskWideUser/.test(pool) && /shortlistedAt/.test(pool), true);
const subj = read("convex/ui/posts.ts").split("export const testSubject")[1] ?? "";
// 11 Dec 2026 (owner): no LinkedIn post without its Recruiter link - not on add, not cleared
// later, and an old post without one cannot go live.
const postsSrc = read("convex/ui/posts.ts");
const addBody = postsSrc.split("export const addPost")[1].split("export const updatePost")[0];
eq("addPost refuses a LinkedIn post with no Recruiter link", /if \(needsLink\(channel, link\)\) return refused\(NO_LINK\)/.test(addBody), true);
eq("updatePost refuses clearing the link", /needsLink\(p\.post\.channel, url\)/.test(postsSrc.split("export const updatePost")[1].split("export const setPostStatus")[0]), true);
eq("setPostStatus refuses live with no link", /needsLink\(p\.post\.channel, p\.post\.externalUrl\)\) return refused\(NO_LINK\)/.test(postsSrc.split("export const setPostStatus")[1].split("export const deletePost")[0]), true);
eq("subject test: livePosts + routeShared", /livePosts/.test(subj) && /routeShared/.test(subj), true);
// LinkedIn missed applicants (11 Dec 2026): the unmatched list reads the shared rows, signed in,
// for this opening; "all" only for desk-wide people; the place button runs the old placeUnmatched.
const unm = read("convex/ui/posts.ts").split("export const unmatched")[1] ?? "";
eq("unmatched: signed in, opening read, all only desk-wide", /uiUser/.test(unm) && /mayReadOpening/.test(unm) && /args\.all && deskWide/.test(unm), true);
eq("unmatched: no-CV LinkedIn applicants are listed too", /mailIntakeMessages/.test(read("convex/ta/unmatched.ts")) && /noteUnrouted/.test(read("convex/communications/emailAgent.ts")), true);
eq("place an unmatched applicant = the old placeUnmatched", /placeUnmatched,/.test(read("src/app/api/ui/candidate/route.ts")), true);
eq("questions: only the opening's recruiters or a lead (opening.manage)", manage.includes('"opening.manage"'), true);
eq("strategies: the old app's strategy.work rule", (manage.match(/"strategy\.work"/g) ?? []).length, 2);
// QA 9 Dec (11 Dec 2026): a scoop is taken off with opening.act like the old Scoops tab, and a TA
// listed on the opening with no jobAssignments row is on it (assertJobAccess reads it so too).
const removeBody = manage.split("export const removeFromOpening")[1].split("export const addLinkedin")[0];
eq("scoop delete: opening.act with the collision lock", /scoop[\s\S]*"opening\.act"[\s\S]*ownerTaId/.test(removeBody), true);
eq("forOpening: assignedTaIds counts as a seat", /assignedTaIds/.test(manage.split("async function forOpening")[1].split("export const")[0]), true);
eq("scoops answer real senders (isScoopSender)", /senders[\s\S]*isScoopSender/.test(read("convex/ui/opening.ts").split("export const scoops")[1].split("export const postApplicants")[0]), true);
const cvUp = read("src/app/api/ui/cv-upload/route.ts");
eq("CV upload for the new UI runs the old route with CORS", cvUp.includes('from "@/app/api/cv/upload/route"') && cvUp.includes("uiCors"), true);
let n = 0;
const nid = () => `q${++n}`;
eq("questions: wording kept keeps the id, blanks dropped",
  normalizeQuestions([{ id: "qa", label: "Can you start in a month?" }], ["Can you start in a month?", "  ", "Do you drive?"], nid),
  { ok: true, questions: [{ id: "qa", label: "Can you start in a month?" }, { id: "q1", label: "Do you drive?" }] });
eq("questions: a repeat refused", normalizeQuestions([], ["Do you drive?", "do you drive?"], nid).ok, false);
eq("questions: over 200 characters refused", normalizeQuestions([], ["x".repeat(201)], nid).ok, false);
eq("questions: 13 refused", normalizeQuestions([], Array.from({ length: 13 }, (_, i) => `Q ${i}`), nid).ok, false);
const srows = new Map([
  ["r1", { id: "r1", name: "Referrals", notApplicable: false, onIt: true, ticked: true }],
  ["r2", { id: "r2", name: "Groups", notApplicable: false, onIt: false, ticked: false }],
  ["r3", { id: "r3", name: "Struck", notApplicable: true, onIt: true, ticked: true }],
]);
const day = (t: string) => (t === "2026-11-18" ? 100 : null);
eq("submit: nothing given", strategyRowsToSubmit(srows, [], day, 1).ok, false);
eq("submit: a bad date refused", strategyRowsToSubmit(srows, [{ rowId: "r1", used: true, date: "soon", note: "" }], day, 1), { ok: false, message: "That is not a date (Referrals)." });
eq("submit: used with no date = today", strategyRowsToSubmit(srows, [{ rowId: "r1", used: true, date: "", note: "Posted" }], day, 7), { ok: true, rows: [{ rowId: "r1", doneAt: 7, note: "Posted" }] });
eq("submit: not mine and not ticked, or struck = none of yours", strategyRowsToSubmit(srows, [{ rowId: "r2", used: true, date: "", note: "" }, { rowId: "r3", used: true, date: "", note: "" }], day, 1), { ok: false, message: "None of those strategies are yours to update." });
eq("submit: note over 500 refused", strategyRowsToSubmit(srows, [{ rowId: "r1", used: false, date: "", note: "x".repeat(501) }], day, 1).ok, false);

const posts = read("convex/ui/posts.ts");
eq("posts: opening.manage, as the old actions", posts.includes('"opening.manage"'), true);
eq("posts: going live needs the JD approved (add and status)", (posts.match(/JD_NOT_APPROVED\)/g) ?? []).length, 2);
eq("posts: the old link check is reused", posts.includes("linkedinPostUrl(link)") && posts.includes("linkedinPostUrl(url)"), true);
eq("posts: the same post twice refused", posts.includes("There is already a post called"), true);
eq("posts: a rename keeps the old title", posts.includes("previousTitles"), true);
eq("posts: workday checks refreshed like the old save", (posts.match(/refreshWorkdayChecks\(/g) ?? []).length >= 4, true);
eq("posts: a new link re-reads the mailbox", posts.includes("queueRescanForLink"), true);
eq("posts: moving CVs stays inside one opening", posts.includes("That record belongs to a different opening."), true);
const moveOut = posts.split("export const moveToOpening")[1].split("export const list")[0];
eq("posts: moving to another opening needs the right to manage both", moveOut.includes("postFor(ctx, args.fromPostId)") && moveOut.includes("postFor(ctx, args.toPostId)"), true);
eq("posts: someone already worked on never changes opening", moveOut.includes("a.ownerTaId || !MOVABLE.has(a.currentStage)"), true);
eq("posts: nobody is put on an opening twice", moveOut.includes("by_candidate_job"), true);
eq("posts: a copied CV says where it came from", moveOut.includes("movedFrom:"), true);
eq("posts: copying to another opening leaves the original alone", moveOut.includes('ctx.db.insert("applications"') && !/ctx\.db\.(patch|delete|replace)\(/.test(moveOut), true);

const addLink = read("convex/ui/manage.ts").split("export const addLinkedin")[1].split("export const notForJob")[0];
eq("linkedin: needs opening.act and respects another TA's claim", addLink.includes('"opening.act"') && addLink.includes("app.ownerTaId !== o.user._id"), true);
eq("scoops: a claim hides contact from a TA, never from desk-wide roles", (() => { const b = read("convex/ui/opening.ts").split("export const scoops = query")[1].split("export const postApplicants")[0]; return b.includes("openFor(ctx") && b.includes("a.ownerTaId !== o.user._id && !isDeskWideUser(o.user)") && b.includes("phone: claimLocked ? null") && b.includes("email: claimLocked ? null"); })(), true);
eq("linkedin: post applicants carry the JD match score", read("convex/ui/opening.ts").split("export const postApplicants")[1].split("export const matches")[0].includes("score: a.aiMatchScore ?? a.taMatchScore ?? null"), true);
eq("linkedin: post applicants carry the profile link", read("convex/ui/opening.ts").split("export const postApplicants")[1].split("export const matches")[0].includes("linkedinUrl: c?.linkedinUrl ?? null"), true);
eq("linkedin: only a profile link, never over one already there", addLink.includes("if (!slug) return refused") && addLink.includes("if (profileSlug(c.linkedinUrl)) return refused"), true);

// The Openings list (ui/openings:list).
const oc = openingCard.of({ id: "j", client: "C", title: "T", status: "cancelled", priorityTier: "P1", days: 3, team: ["Ann"], made: 1, website: true, confidential: true });
eq("openings: a confidential opening says so on its card", oc.confidential, true);
eq("openings: cancelled reads as lost", oc.status, "lost");
eq("openings: P1 is priority 1", oc.priority, 1);
eq("openings: draft is still open work", openingCard.status("draft"), "active");
eq("openings: no tier is P3", openingCard.of({ ...oc, status: "on_hold", priorityTier: null }).priority, 3);
const openingsSrc = fs.readFileSync(path.join("convex", "ui", "openings.ts"), "utf8");
eq("openings: each status through its index", openingsSrc.includes('withIndex("by_status"'), true);
eq("openings: never the whole table", /query\("jobs"\)\.collect\(\)/.test(openingsSrc), false);
eq("openings: a TA sees only their own", openingsSrc.includes("by_userId_isActive"), true);

// 19 Nov, fast reads. Day N as the old app counts it (map.ts): assignedAt, else created.
{
  const now = Date.parse("2026-11-19T10:00:00+05:30");
  eq("days open: from assignedAt", daysOpen({ assignedAt: Date.parse("2026-11-09T09:00:00+05:30"), createdAt: "2026-10-01T00:00:00Z" }, now), 10);
  eq("days open: no assignedAt reads the created day (it read 0 on every card)", daysOpen({ createdAt: "2026-11-05T08:00:00+05:30" }, now), 14);
  eq("days open: nothing on record is 0", daysOpen({}, now), 0);
  eq("board count: under the cap is exact", columnCount(12), { count: 12, capped: false });
  eq("board count: exactly the cap is not capped", columnCount(500), { count: 500, capped: false });
  eq("board count: past the cap says so", columnCount(1002), { count: 500, capped: true });
  for (const [f, src] of [["openings", openingsSrc], ["lead", read("convex/ui/lead.ts")], ["desk", read("convex/ui/desk.ts")]] as const)
    eq(`${f}: day N never from assignedAt alone`, /j\.assignedAt \?/.test(src), false);
  eq("today: own day only, never the reviewers' panel", read("convex/ui/day.ts").includes("ownOnly: true"), true);
  // 23 Nov: the scan also waits for withFilters, and ownOnly turns teamView off.
  eq("dashboard: ownOnly skips the desk-wide assignment scan", read("convex/ta/workdays.ts").includes('const filters = teamView && !!args.withFilters;') && read("convex/ta/workdays.ts").includes('filters ? await ctx.db.query("jobAssignments").collect()'), true);
  eq("emails: the door asks for the last 31 days without the HTML", read("convex/ui/email.ts").includes("recent: true"), true);
  const lead = read("convex/ui/lead.ts");
  eq("lead: a TA's own candidates from their index, not every role's newest", lead.includes('"by_workday_owner"'), true);
  // 20 Nov: CVs today reads a role's applications by job, but only since midnight (bounded).
  eq("lead: a role's applications by job only from today", lead.split('query("applications").withIndex("by_jobId"').slice(1).every((rest) => rest.slice(0, 80).includes('.gte("_creationTime", dayStart)')), true);
  eq("homes: open roles' stages only, never desk-wide by stage", read("convex/ui/homes.ts").includes('withIndex("by_stage"'), false);
  const compose = read("convex/lib/eodCompose.ts");
  eq("compose: only Director Review is read for the roster", compose.includes('eq("currentStage", "second_shortlist")') && !compose.includes('withIndex("by_jobId"'), true);
  eq("compose: that is the only stage the rule lets through", ["new_cvs", "ta_shortlist", "follow_up", "director_shortlist", "client_review", "rejected"].some((stage) => isEodCandidateEligible({ stage, lastStageChangedAt: 0 }, { taId: null, workType: "100%" })), false);
}

// The TA's day (ui/day, D4): thin wrappers over the workday's own rules.
const daySrc = fs.readFileSync(path.join("convex", "ui", "day.ts"), "utf8");
eq("day: no actorId argument anywhere", /args:\s*\{[^}]*actorId/.test(daySrc), false);
eq("day: every write goes through the workday's own rule", ["workdays.start", "workdays.addPosition", "workdays.setWorkType", "workdays.taskException", "workdays.carry", "workdays.finish", "workdays.decide", "workdays.saveCheck"].every((f) => daySrc.includes(`internal.ta.${f}`)), true);
eq("day: the ChatGPT link keeps its confirm rule", daySrc.includes("checkResearchSubmission"), true);
eq("day: refresh only on your own workday", daySrc.includes("That workday is not yours."), true);
eq("day: the bell reads only your own", daySrc.includes("userId: w.user._id"), true);

// The email screen before the send (ui/email, D5a): no door may send mail yet.
const emailSrc = fs.readFileSync(path.join("convex", "ui", "email.ts"), "utf8");
eq("email: nothing here sends (no begin, no eodMail)", /dailyEmails\.begin|eodMail/.test(emailSrc.replace(/\/\/.*$/gm, "")), false);
eq("email: the browser never names the scoop-only exemption", /scoopsOnly/.test(emailSrc.replace(/\/\/.*$|\*.*$/gm, "")), false);
eq("email: settling an uncertain send uses the backend's rule", emailSrc.includes("internal.ta.dailyEmails.reconcile"), true);

// The email built in the backend (D5 step 1): one roster rule for the screen and the send.
const dailySrc = fs.readFileSync(path.join("convex", "ta", "dailyEmails.ts"), "utf8");
const beginSrc = dailySrc.slice(dailySrc.indexOf("export const begin"), dailySrc.indexOf("export const", dailySrc.indexOf("export const begin") + 10));
eq("compose: begin uses the shared roster rule", beginSrc.includes("eligibleApplications(ctx"), true);
eq("compose: begin keeps no second copy of the rule", beginSrc.includes("isEodCandidateEligible"), false);
const composeSrc = dailySrc.slice(dailySrc.indexOf("export const compose"));
eq("compose: the same roster rule", composeSrc.includes("eligibleApplications(ctx"), true);
eq("compose: takes no recipients, subject or HTML from the caller", /args:\s*\{[^}]*\b(to|cc|html|subject)\b/.test(composeSrc), false);
eq("compose door: no recipients from the browser", /compose = query\(\{\s*args:\s*\{[^}]*\b(to|cc|html)\b/.test(emailSrc), false);

// The Midday send (D5 step 2): built on the server; the browser only edits cells.
const base = [{ no: 1, name: "Ann", age: "30", notice: "1 month", notes: [">a"], currentCompany: "X", currentDesignation: "Y", currentRemuneration: "1", expectedRemuneration: "2", applicationId: "a1" }];
const edited = withEdits(base as never, [
  { applicationId: "a1", field: "notice", value: " 2 months " },
  { applicationId: "a1", field: "applicationId", value: "evil" },
  { applicationId: "a1", field: "notes", value: "one\n\ntwo" },
  { applicationId: "zz", field: "name", value: "Not here" },
  { applicationId: "a1", field: "name", value: "  " },
]);
eq("send: a cell edit is applied", edited[0].notice, "2 months");
eq("send: only table-1 cells can change", edited[0].applicationId, "a1");
eq("send: notes split into lines", edited[0].notes, ["one", "two"]);
eq("send: an edit for someone not in the email is ignored", edited.length, 1);
eq("send: a blank name keeps the record's", edited[0].name, "Ann");
const sendSrc = fs.readFileSync(path.join("convex", "ui", "emailSend.ts"), "utf8");
const sendArgs = sendSrc.slice(sendSrc.indexOf("const form = {"), sendSrc.indexOf("};", sendSrc.indexOf("const form = {")));
eq("send: the browser cannot give HTML, a sender, To/Cc lists or rows", /(html|from|to|cc|rows|snapshot|applicationIds)\s*:/.test(sendArgs), false);
eq("send: the HTML is built on the server", sendSrc.includes("eodEmailHtml({ rows"), true);
eq("send: through the old reservation and its guards", sendSrc.includes("internal.ta.dailyEmails.begin"), true);
eq("send: through the old sender (test mode, outbound lock)", sendSrc.includes("internal.ta.eodMail.send"), true);
eq("send: only a Midday, and without attachments", sendSrc.includes('submissionType: "midday"') && sendSrc.includes("attachments: [], savedIds: []") && !/submissionType:\s*"eod"/.test(sendSrc), true);
eq("send: the ChatGPT rule is kept", sendSrc.includes("checkResearchSubmission"), true);

// ── AURA on Today (E5 group 1, 19 Nov) ────────────────────────────────────
{
  const { AI_DAY_LIMIT_USD, cleanReply, costOf, trimHistory } = await import("../convex/ui/auraRules");
  const ids = new Set(["j1"]);
  eq("aura: daily limit is $5", AI_DAY_LIMIT_USD, 5);
  eq("aura: Haiku 5.5 price (1M in + 1M out = $0.60)", Math.round(costOf(1_000_000, 1_000_000) * 100) / 100, 0.6);
  eq("aura: a plan keeps its steps", cleanReply({ kind: "plan", headline: "Close SAP by lunch", steps: [{ at: "9:00", what: "Review", where: "j1", tone: "brand" }] }, ids), { kind: "plan", headline: "Close SAP by lunch", steps: [{ at: "9 AM", start: 540, minutes: 30, what: "Review", tone: "brand", where: "j1" }] });
  // Plan my day (D11 item 2, 20 Nov): every step carries a start and a length the saved
  // plan uses - before, a live plan was saved with every task at midnight.
  const { clockMin } = await import("../convex/ui/auraRules");
  eq("plan time: 24-hour, 12-hour, pm and a bare afternoon hour", ["14:30", "9:00", "2:30 pm", "2:30", "12:30", "9.15", "noon"].map(clockMin), [870, 540, 870, 870, 750, 555, null]);
  const dayPlan = cleanReply({ kind: "plan", headline: "h", steps: [
    { at: "14:30", minutes: 60, what: "Interview", tone: "info" },
    { at: "9:00", minutes: 400, what: "Review six suggestions", tone: "brand" },
    { at: "soon", what: "Has no time", tone: "none" },
    { at: "10:00", minutes: 20, what: "Chase two candidates", tone: "warn" },
  ] }, ids) as { steps: { at: string; start: number; minutes: number; what: string }[] };
  eq("plan: steps in time order, a step without a time dropped", dayPlan.steps.map((s) => [s.at, s.start]), [["9 AM", 540], ["10 AM", 600], ["2:30 PM", 870]]);
  eq("plan: a length never runs into the next step; the last keeps its own", dayPlan.steps.map((s) => s.minutes), [60, 20, 60]);
  eq("aura: a tomorrow plan is marked", (cleanReply({ kind: "plan", day: "tomorrow", headline: "h", steps: [{ at: "9:00", what: "Review" }] }, ids) as { day?: string }).day, "tomorrow");
  eq("aura: a change keeps its words", cleanReply({ kind: "change", say: "Moved.", change: { op: "move" } }, ids), { kind: "change", say: "Moved.", change: { op: "move" } });
  eq("aura: a change with nothing to change is dropped", cleanReply({ kind: "change", say: "x" }, ids), null);
  eq("aura: an unknown position id is dropped, not trusted", (cleanReply({ kind: "answer", say: "x", rows: [{ main: "a", where: "evil" }] }, ids) as { rows: { where?: string }[] }).rows[0].where, undefined);
  eq("aura: a bad tone becomes none", (cleanReply({ kind: "plan", headline: "h", steps: [{ at: "9", what: "w", tone: "<b>" }] }, ids) as { steps: { tone: string }[] }).steps[0].tone, "none");
  eq("aura: an answer without words is refused", cleanReply({ kind: "answer", say: " " }, ids), null);
  eq("aura: an unknown shape is refused", cleanReply({ kind: "send_email" }, ids), null);
  // 16 Dec 2026: AURA adds or takes off a position itself, only one on the desk.
  eq("aura: add a position keeps it, Follow-up by default", cleanReply({ kind: "day", op: "add", where: "j1", say: "Adding." }, ids), { kind: "day", op: "add", where: "j1", workType: "Follow-up", say: "Adding." });
  eq("aura: add at 100% keeps the work type", (cleanReply({ kind: "day", op: "add", where: "j1", workType: "100%", say: "" }, ids) as { workType?: string }).workType, "100%");
  eq("aura: remove carries no work type", cleanReply({ kind: "day", op: "remove", where: "j1", workType: "100%", say: "Off." }, ids), { kind: "day", op: "remove", where: "j1", say: "Off." });
  eq("aura: a day change on an unknown position is refused", cleanReply({ kind: "day", op: "add", where: "evil", say: "x" }, ids), null);
  eq("aura: a day change with no op is refused", cleanReply({ kind: "day", op: "delete_all", where: "j1", say: "x" }, ids), null);
  {
    const { SYSTEM } = await import("../convex/ui/auraRules");
    eq("aura: never tells a TA to wait or that they cannot add a position", /Never tell them to wait/.test(SYSTEM) && /add a position or take one off at any time/.test(SYSTEM), true);
    eq("aura: re-plans over an approved plan when asked", /plan the day again/.test(SYSTEM) && !/Never write a new plan for today over an approved one/.test(SYSTEM), true);
    eq("aura: asks which when two positions share a name", /never guess: answer asking which/.test(SYSTEM), true);
    const auraSrc = fs.readFileSync(path.join(process.cwd(), "convex/ui/aura.ts"), "utf8");
    eq("aura: a plan over an approved one is offered, not kept away", /replace: true/.test(auraSrc) && !/already approved, so I kept it/.test(auraSrc), true);
    eq("aura: a refused day change says the reason", /was not added: \$\{r\.message\}/.test(auraSrc) && /stays on today: \$\{r\.message\}/.test(auraSrc), true);
  }
  {
    // 16 Dec 2026: a replaced CV went back to the old one after a refresh.
    const serve = fs.readFileSync(path.join(process.cwd(), "src/lib/cvServe.ts"), "utf8");
    eq("cv: the Word PDF is kept under the upload read BEFORE the file, not after", serve.indexOf("const keepAt = ") > -1 && serve.indexOf("const keepAt = ") < serve.indexOf("await cvBytes(") && !/after\(async \(\) => \{\s*try \{\s*const at = await cvPdfInfo/.test(serve), true);
    const ext = fs.readFileSync(path.join(process.cwd(), "convex/cvs/cvExtraction.ts"), "utf8");
    eq("cv: a Replace CV is read into the person the TA chose, not a record holding the same file", /namedElsewhere = [^;]*keepDetails[^;]*heldByHash\._id !== cvUpload\.candidateId/.test(ext) && /unreadHolder \|\| namedElsewhere \? null : heldByHash/.test(ext), true);
    const ui = (f: string) => fs.readFileSync(path.join(process.cwd(), "apps/new-ui/src/app/openings/[id]", f), "utf8");
    eq("cv: every upload in the new UI drops the old CV kept for the visit", ["CvPreview.tsx", "PipelineBoard.tsx", "BulkCvUpload.tsx"].every((f) => /forgetCv\(/.test(ui(f))), true);
  }
  {
    const { replanTasks } = await import("../convex/ui/planRules");
    const fin = 17 * 60;
    const kept = [{ key: "t1", kind: "sourcing" }, { key: "midday", kind: "midday_email" }];
    const fresh = replanTasks(kept, [
      { key: "t1", title: "New job sourcing", kind: "sourcing", jobId: "j2", startMin: 14 * 60, minutes: 60, priority: "high" },
      { key: "t2", title: "Chase two", kind: "follow_up", startMin: 15 * 60, minutes: 30, priority: "normal", dependsOn: "t1" },
    ], fin);
    eq("replan: a done Midday is not planned again", fresh.some((t) => t.kind === "midday_email"), false);
    eq("replan: the EOD is planned", fresh.filter((t) => t.kind === "eod_email").length, 1);
    eq("replan: a key an old task holds gets its own", fresh.find((t) => t.title === "New job sourcing")?.key, "t1-r2");
    eq("replan: dependsOn follows the renamed key", fresh.find((t) => t.key === "t2")?.dependsOn, "t1-r2");
    eq("replan: keys are unique", new Set([...kept.map((k) => k.key), ...fresh.map((t) => t.key)]).size, kept.length + fresh.length);
  }
  eq("aura: rows capped at 6", (cleanReply({ kind: "answer", say: "x", rows: Array.from({ length: 20 }, () => ({ main: "r" })) }, ids) as { rows: unknown[] }).rows.length, 6);
  eq("aura: history keeps the last 6 turns", trimHistory(Array.from({ length: 10 }, (_, i) => ({ role: "user" as const, text: `t${i}` }))).length, 6);
  const aura = read("convex/ui/aura.ts");
  eq("aura: asks who first, then checks the key and the daily limit", aura.indexOf("api.ui.me.whoAmI") < aura.indexOf("aiOn()") && aura.includes("spentToday"), true);
  eq("aura: every call is written to the ledger", aura.includes("internal.ui.auraLedger.record"), true);
  eq("aura: a hard time limit", /TIMEOUT_MS = 20_000/.test(aura), true);
  // 11 Dec 2026: AURA also changes the TA's own plan and saves tomorrow's draft; 16 Dec 2026:
  // and the TA's own day (add / take off a position, through the signed-in ui/day doors) - nothing else.
  eq("aura: writes only the ledger, the TA's own plan and own day", /runMutation\((?!internal\.ui\.auraLedger\.record|applyRef|tomorrowRef|api\.ui\.day\.(?:addPosition|removePosition|start)\b)/.test(aura), false);
  eq("desk: bounded reads only", /\.collect\(\)/.test(read("convex/ui/desk.ts")), false);

  // Today's "things" (item 3): only what is on record, the board's own Director Review rule.
  const { readyLine } = await import("../convex/ui/auraRules");
  eq("things: line with salary and notice", readyLine("SAP Lead", 850_000, 30), "SAP Lead · expects LKR 850k · notice 1 month");
  eq("things: nothing invented when unknown", readyLine("SAP Lead", null, null), "SAP Lead");
  eq("things: notice 0 = can start now", readyLine("X", null, 0), "X · can start now");
  eq("things: odd notice in days", readyLine("X", null, 45), "X · notice 45 days");
  const deskSrc = read("convex/ui/desk.ts");
  eq("things: ready uses the board's own blockers rule", deskSrc.includes("directorReviewBlockers(a, c)"), true);
  eq("things: only this TA's own candidates", deskSrc.includes("a.ownerTaId as string | undefined) !== me"), true);
  eq("things: read only", /ctx\.db\.(insert|patch|replace|delete)/.test(deskSrc), false);

  // The lead's desk (19 Nov): the old lead dashboard's rules, for AURA on the lead's Today.
  const { decisionOf, tally, clock, IN_PIPELINE } = await import("../convex/ui/leadRules");
  const role = { title: "SAP Lead", client: "PGP", tas: 1, jdPending: false, day: 3, target: 14, tier: "P1" };
  eq("lead: nobody on a role is a red decision", decisionOf({ ...role, tas: 0 }), { title: "SAP Lead", client: "PGP", why: "Nobody assigned", red: true });
  eq("lead: a JD waiting is a decision", decisionOf({ ...role, jdPending: true })?.why, "JD waiting for approval");
  eq("lead: past its target is a decision", decisionOf({ ...role, day: 20 })?.why, "Day 20 against a P1 target of 14 — close it or reassign");
  eq("lead: within target and staffed is no decision", decisionOf(role), null);
  const check = (status: "complete" | "incomplete", key: string, exception?: { reason: string; at: number; by: string }) => ({ key, status, exception }) as never;
  eq("lead: done = complete or excused", tally({ checks: [check("complete", "jd"), check("incomplete", "research", { reason: "x", at: 1, by: "u" }), check("incomplete", "daily_email")] }, "100%"), { done: 2, of: 3 });
  eq("lead: no checklist yet = nothing counted", tally(null, "100%"), { done: 0, of: 0 });
  eq("lead: Colombo clock, 12-hour", clock(Date.UTC(2026, 10, 19, 3, 35)), "9:05 AM");
  eq("lead: the reader's own zone", clock(Date.UTC(2026, 10, 19, 3, 35), "Asia/Karachi"), "8:35 AM");
  eq("lead: pipeline excludes new and closed", IN_PIPELINE.has("new_cvs") || IN_PIPELINE.has("placed"), false);
  const leadSrc = read("convex/ui/lead.ts");
  eq("lead: signed in and desk-wide only", leadSrc.includes("uiUser(ctx)") && leadSrc.includes("isDeskWideUser(user)"), true);
  eq("lead: bounded reads only", /\.collect\(\)/.test(leadSrc), false);
  eq("lead: read only", /ctx\.db\.(insert|patch|replace|delete)/.test(leadSrc), false);

  // The Director's and Ops's desks (19 Nov).
  const { chaseOf, interviewWhen, STAGE_WORDS } = await import("../convex/ui/leadRules");
  const at = Date.UTC(2026, 10, 17, 5, 0); // Tue 17 Nov, 10:30 Colombo
  eq("homes: interview time in Colombo", interviewWhen(at), "Tue 17 Nov, 10:30 AM");
  eq("homes: Director Review in the old words", STAGE_WORDS.director_review, "Director Review");
  const chase = chaseOf(
    [
      { who: "Ruwan J", client: "Dialog", days: 4 },
      { who: "Tharu B", client: "JKH", days: 1 },
    ],
    [
      { who: "Pasindu Silva", at: at, confirmed: false },
      { who: "Hiruni F", at: at, confirmed: true },
      { who: "Later P", at: at + 5 * 86_400_000, confirmed: false },
    ],
    at - 86_400_000,
  );
  eq("homes: chase a client quiet 3+ days, then an unconfirmed interview within 2 days", chase.map((c) => c.action), ["Chase the client", "Call Pasindu"]);
  const homesSrc = read("convex/ui/homes.ts");
  eq("homes: signed in and desk-wide only", homesSrc.includes("uiUser(ctx)") && homesSrc.includes("isDeskWideUser(user)"), true);
  eq("homes: bounded reads only", /\.collect\(\)/.test(homesSrc), false);
  eq("homes: read only", /ctx\.db\.(insert|patch|replace|delete)/.test(homesSrc), false);

  // AURA's day plan, phase 1 (19 Nov): draft -> approved -> closed, nothing deleted after approval.
  const { draftRefusal, taskMoveRefusal, planTally, hm } = await import("../convex/ui/planRules");
  const t = (o: Partial<{ key: string; title: string; kind: string; startMin: number; minutes: number; priority: string; jobId: string; dependsOn: string }> = {}) =>
    ({ key: "a", title: "Review suggestions", kind: "cv_review", startMin: 540, minutes: 30, priority: "normal", ...o });
  const jobs = new Set(["j1"]);
  eq("plan: a good draft saves", draftRefusal([t(), t({ key: "b", jobId: "j1", dependsOn: "a" })], 1020, jobs), null);
  eq("plan: a task needs a name", draftRefusal([t({ title: "  " })], 1020, jobs), "Every task needs a name.");
  eq("plan: 5 minutes at least", draftRefusal([t({ minutes: 2 })], 1020, jobs), "“Review suggestions” must take between 5 minutes and 8 hours.");
  eq("plan: only your own positions", draftRefusal([t({ jobId: "other" })], 1020, jobs), "“Review suggestions” is on a position you are not assigned to.");
  eq("plan: a dependency must be in the plan", draftRefusal([t({ dependsOn: "zzz" })], 1020, jobs), "“Review suggestions” waits on a task that is not in the plan.");
  eq("plan: finish between 6:00 and 23:59", draftRefusal([t()], 5 * 60, jobs), "The finish time must be between 6:00 and 23:59.");
  eq("plan: tick a planned task", taskMoveRefusal("planned", "done", "approved"), null);
  eq("plan: undo a tick", taskMoveRefusal("done", "planned", "approved"), null);
  eq("plan: skipping needs a reason", taskMoveRefusal("planned", "skipped", "approved", " "), "Say why it is skipped.");
  eq("plan: a closed plan does not change", taskMoveRefusal("planned", "done", "closed"), "Today's plan is closed.");
  eq("plan: a carried task stays carried", taskMoveRefusal("carried", "done", "approved"), "That task cannot change like that.");
  eq("plan: skipped tasks are not counted", planTally([{ state: "done" }, { state: "planned" }, { state: "skipped" }]), { done: 1, of: 2, open: 1 });
  eq("plan: clock, 12-hour (3 Dec 2026)", [hm(545), hm(900), hm(0), hm(720), hm(1350)], ["9:05 AM", "3 PM", "12 AM", "12 PM", "10:30 PM"]);
  // Time zones (3 Dec 2026): the plan's minutes are the TA's own; unset = Colombo.
  const { dayStartOf: zoneStart, dateIn, minuteIn, validZone, eveningDue, nextEvening, eveningText, closeWish, closeCheck } = await import("../convex/ui/planRules");
  eq("zone: Colombo midnight", zoneStart("2026-12-03"), Date.parse("2026-12-03T00:00:00+05:30"));
  eq("zone: Karachi midnight", zoneStart("2026-12-03", "Asia/Karachi"), Date.parse("2026-12-03T00:00:00+05:00"));
  eq("zone: Kolkata = Colombo time", zoneStart("2026-12-03", "Asia/Kolkata"), Date.parse("2026-12-03T00:00:00+05:30"));
  eq("zone: an unknown zone reads as Colombo", zoneStart("2026-12-03", "Mars/Base"), Date.parse("2026-12-03T00:00:00+05:30"));
  eq("zone: the date where the TA is", [dateIn(Date.parse("2026-12-03T19:10:00Z"), "Asia/Colombo"), dateIn(Date.parse("2026-12-03T19:10:00Z"), "Asia/Karachi")], ["2026-12-04", "2026-12-04"]);
  eq("zone: minutes after the TA's midnight", minuteIn(Date.parse("2026-12-03T13:00:00Z"), "Asia/Karachi"), 18 * 60);
  eq("zone: names checked", [validZone("Asia/Karachi"), validZone("nope/x"), validZone("")], [true, false, false]);
  // Evening checks at 6, 8 and 9 PM the TA's time, each once, only fresh ones said.
  const k0 = zoneStart("2026-12-03", "Asia/Karachi");
  const H = 3_600_000;
  eq("evening: nothing before 6 PM", eveningDue(k0, k0 + 17 * H, []), { say: null, mark: [] });
  eq("evening: 6 PM said", eveningDue(k0, k0 + 18 * H + 60_000, []), { say: 18, mark: ["18"] });
  eq("evening: approved at 8:05 PM - 6 PM marked, 8 PM said", eveningDue(k0, k0 + 20 * H + 5 * 60_000, []), { say: 20, mark: ["18", "20"] });
  eq("evening: never twice", eveningDue(k0, k0 + 18 * H + 60_000, ["18"]), { say: null, mark: [] });
  eq("evening: next wake is 8 PM after 6 PM handled", nextEvening(k0, k0 + 19 * H, ["18"]), k0 + 20 * H);
  eq("evening: none left after 9 PM", nextEvening(k0, k0 + 22 * H, ["18", "20", "21"]), null);
  eq("evening: quiet when all is done", eveningText(18, [], []), null);
  eq("evening: names what is open", eveningText(20, ["Chase Nimali"], ["SAP Lead"]), "It's 8 PM. 1 planned task is still open (Chase Nimali), and the EOD for SAP Lead is not sent yet. Tick what is done, move what is left, or send the EOD when you finish.");
  // Closing through the chat: a check first, never a block.
  eq("close: words", ["close my day", "I'm done for today", "close anyway", "finish my day at 9pm", "close the SAP role"].map(closeWish), ["close", "close", "anyway", null, null]);
  eq("close: nothing open closes at once", closeCheck([]), null);
  eq("close: open tasks are named, with a way to close anyway", closeCheck([{ title: "EOD", kind: "eod_email" }])?.options, ["Close anyway", "Keep working"]);
  eq("close: live AURA's unfinished checks are named too", /Today's Checks not done: LinkedIn job post \(SAP\)/.test(closeCheck([], ["LinkedIn job post (SAP)"])?.ask ?? ""), true);
  const mailSrc = read("apps/new-ui/src/app/openings/[id]/DailyEmailView.tsx");
  eq("eod screen: the link and the midday follow live AURA's rules", mailSrc.includes("built?.scoopsOnly || researchExcused") && mailSrc.includes("built?.middayRequired"), true);
  // 10 Dec 2026: begin refuses a Midday without its draft row and takes a correction without its
  // original for a second EOD - the new UI sent neither, so no Midday and no REVISED could go.
  eq("eod screen: a Midday names its draft", mailSrc.includes("openMidday({") && mailSrc.includes("dailyDraftId: d.id") && mailSrc.includes("dailyDraftRevision"), true);
  eq("eod screen: a correction names its original", mailSrc.includes("dailyParentId: mail.revisedOf") && mailSrc.includes('previewConfirmed: "on"'), true);
  eq("eod screen: typed L-sheet numbers are sent", mailSrc.includes("cells[`effort_${k}`]") && mailSrc.includes("cells[`target_${k}`]"), true);
  eq("midday draft: reused or made by the old rule", sendSrc.includes("openDraft(ctx, await uiUser(ctx), a)"), true);
  const planSrc = read("convex/ui/plan.ts");
  eq("plan: approve only after Start workday", planSrc.includes("Start your workday first, then approve the plan."), true);
  eq("plan: tasks are deleted only while the plan is a draft", planSrc.indexOf('plan.state !== "draft"') > 0 && planSrc.indexOf('plan.state !== "draft"') < planSrc.indexOf("ctx.db.delete"), true);
  eq("plan: closing carries open tasks, never marks them done", /state: "carried"/.test(read("convex/ui/planRemind.ts")) && !/state: "done", history: historyOf\(t\.history, \{ at: now, by, what: "Carried/.test(read("convex/ui/planRemind.ts")), true);
  eq("plan: bounded reads only", /\.collect\(\)/.test(planSrc), false);

  // Phase 2, reminders (19 Nov): four moments per task, each once, one at a time, no old burst.
  const { momentsOf, dueNow, nextWake, dayStartOf, reminderText } = await import("../convex/ui/planRules");
  const d0 = dayStartOf("2026-11-19");
  const M = 60_000;
  const task = (o: Record<string, unknown> = {}) => ({ key: "a", title: "SAP review", kind: "cv_review", startMin: 540, minutes: 30, state: "planned" as const, ...o });
  eq("remind: Colombo midnight", new Date(d0).toISOString(), "2026-11-18T18:30:00.000Z");
  // 11 Dec 2026 (owner): every task reminds when it starts, 10 min before its end (20+ min
  // tasks), when it ran over and when still open 35 minutes later.
  const email = (o: Record<string, unknown> = {}) => task({ kind: "midday_email", ...o });
  eq("remind: a work task: ran over, still open", momentsOf(task(), d0).map((m) => [m.moment, (m.at - d0) / M]), [["start", 540], ["near", 560], ["over", 575], ["still", 605]]);
  eq("remind: a short task has no 'near'", momentsOf(task({ minutes: 15 }), d0).map((m) => m.moment), ["start", "over", "still"]);
  eq("remind: an email also gets 'starting'", momentsOf(email(), d0).map((m) => [m.moment, (m.at - d0) / M]), [["start", 540], ["near", 560], ["over", 575], ["still", 605]]);
  eq("remind: a started email gets no 'starting'", momentsOf(email({ state: "doing" }), d0)[0].moment, "near");
  eq("remind: done tasks are quiet", momentsOf(task({ state: "done" }), d0), []);
  const atStart = dueNow([email()], d0, d0 + 540 * M + 30_000);
  eq("remind: at the start, the Midday", atStart.deliver?.text, "Time for the Midday email.");
  eq("remind: sent once", dueNow([email({ reminded: ["a:start"] })], d0, d0 + 541 * M).deliver, null);
  const late = dueNow([email()], d0, d0 + 576 * M);
  eq("remind: overdue wins over older moments", late.deliver?.moment, "over");
  eq("remind: and marks the older ones too", late.mark.get("a"), ["start", "near", "over"]);
  const midday = dueNow([task(), email({ key: "b", title: "x", startMin: 700 })], d0, d0 + 702 * M);
  eq("remind: old moments are marked, not sent (no burst after approving late)", midday.deliver?.key, "b");
  eq("remind: the old task's moments are only marked", (midday.mark.get("a") ?? []).length, 4);
  eq("remind: quiet plan sends nothing", dueNow([email()], d0, d0 + 540 * M, d0 + 600 * M).deliver, null);
  eq("remind: a snoozed task waits", dueNow([email({ snoozedUntil: d0 + 560 * M })], d0, d0 + 545 * M).deliver, null);
  eq("remind: next wake for a work task is its start", (nextWake([task()], d0, d0 + 500 * M)! - d0) / M, 540);
  eq("remind: then 10 min before its end", (nextWake([task({ reminded: ["a:start"] })], d0, d0 + 545 * M)! - d0) / M, 560);
  eq("remind: start words", reminderText(task(), "start", d0, d0), "Time for SAP review - 30 min. Let's go!");
  eq("remind: next wake respects snooze", (nextWake([email({ snoozedUntil: d0 + 550 * M })], d0, d0 + 541 * M)! - d0) / M, 550);
  eq("remind: nothing left, no wake", nextWake([task({ state: "done" })], d0, d0 + 500 * M), null);
  eq("remind: midday wording", reminderText(task({ kind: "midday_email" }), "start", d0, d0), "Time for the Midday email.");
  const remindSrc = read("convex/ui/planRemind.ts");
  eq("remind: one wake-up per plan (the old one is cancelled)", remindSrc.includes("ctx.scheduler.cancel(plan.wakeJobId)"), true);
  eq("remind: an older plan's wake-up does nothing", remindSrc.includes("plan.version !== args.version"), true);
  eq("remind: every plan change re-arms", (read("convex/ui/plan.ts").match(/await arm\(ctx, plan\._id\)/g) ?? []).length >= 5, true);

  // Phase 3, changing the plan by talking (19 Nov): the doc's seven sentences, read with no model.
  const { readChange, applyChange, timeOf, minutesOf } = await import("../convex/ui/planRules");
  const day = [
    { key: "t1", title: "Review SAP suggestions", startMin: 540, minutes: 30, state: "doing" as const },
    { key: "t2", title: "Chase Finance candidates", startMin: 570, minutes: 30, state: "planned" as const },
    { key: "t3", title: "Midday email", startMin: 750, minutes: 30, state: "planned" as const },
  ];
  const now = 555; // 9:15, in the SAP review
  eq("talk: time words", [timeOf("move it to 2:30"), timeOf("at 14:30"), timeOf("by 4pm"), timeOf("till 10 pm")], [870, 870, 960, 1320]);
  eq("talk: minutes words", [minutesOf("another 15 minutes"), minutesOf("half an hour"), minutesOf("1.5 hours")], [15, 30, 90]);
  eq("talk: 'another 15 minutes' extends the task in hand", readChange("I need another 15 minutes to complete this task.", day, now), { change: { op: "extend", key: "t1", minutes: 15 } });
  // 30 Nov 2026 (owner): naming the Midday or End of day email with a time moves the plan's own one.
  const withEmails = [...day.slice(0, 2), { ...day[2], kind: "midday_email" }, { key: "eod", title: "Send the end-of-day email", startMin: 990, minutes: 30, state: "planned" as const, kind: "eod_email" }];
  eq("talk: 'add the mid day email at 12:00pm' moves the Midday", readChange("add the mid day email at 12:00pm", withEmails, now), { change: { op: "move", key: "t3", atMin: 720 } });
  eq("talk: 'put the EOD at 5:30' moves the EOD", readChange("put the EOD at 5:30", withEmails, now), { change: { op: "move", key: "eod", atMin: 1050 } });
  eq("talk: a plain add still adds", (readChange("add review the JD at 4:30", withEmails, now) as { change: { op: string } }).change.op, "add");
  const { userTurn } = await import("../convex/ui/auraRules");
  eq("today chat: AURA is sent each position's open checks", userTurn([], [{ jobId: "j1", workType: "100%", open: ["Job description reviewed: Read the approved JD (on Job Description)"] }], "Mon 9:00", "plan my day").includes("Job description reviewed"), true);
  eq("talk: 'move this task to 2:30 PM'", readChange("Move this task to 2:30 PM.", day, now), { change: { op: "move", key: "t1", atMin: 870 } });
  eq("talk: 'I will complete this task by 4:00 PM'", readChange("I will complete this task by 4:00 PM.", day, now), { change: { op: "set_end", key: "t1", atMin: 960 } });
  eq("talk: 'stop reminding me ... 30 minutes'", readChange("Stop reminding me about this task for the next 30 minutes.", day, now), { change: { op: "snooze", key: "t1", minutes: 30 } });
  eq("talk: 'move my pending tasks to the afternoon'", readChange("Move my pending tasks to the afternoon.", day, now), { change: { op: "shift_pending", atMin: 780 } });
  eq("talk: 'urgent recruitment activity' adds a task now", (readChange("Update my schedule because I have an urgent recruitment activity.", day, now) as { change: { op: string } }).change.op, "add");
  eq("talk: 'I will work till 10 tonight'", readChange("I'll work till 10 tonight", day, now), { change: { op: "set_finish", atMin: 1320 } });
  eq("talk: a task named by its words", readChange("move the finance chase to 11", day, now), { change: { op: "move", key: "t2", atMin: 660 } });
  eq("talk: something it cannot read goes to the model", readChange("hmm what about it", day, now), null);
  // 3 Dec 2026: more sentences read without the model.
  eq("talk: '30 more minutes on the finance chase'", readChange("give me 30 more minutes on the finance chase", day, now), { change: { op: "extend", key: "t2", minutes: 30 } });
  eq("talk: 'pause all reminders for an hour'", readChange("pause all reminders for an hour", day, now), { change: { op: "snooze", minutes: 60, all: true } });
  eq("talk: 'leave early' with no time asks for it", (readChange("I have to leave early today", day, now) as { ask?: string }).ask, "What time will you finish today?");
  eq("talk: 'I'm on leave from 1pm' sets the finish", readChange("I'm on leave from 1pm", day, now), { change: { op: "set_finish", atMin: 780 } });
  eq("talk: 'lunch 1 to 2' adds lunch", readChange("lunch 1 to 2", day, now), { change: { op: "add", title: "Lunch", atMin: 780, minutes: 60 } });
  eq("talk: 'interview at 2' adds it", readChange("I have an interview at 2", day, now), { change: { op: "add", title: "Interview", atMin: 840, minutes: 60 } });
  eq("talk: 'swap the SAP review and the finance chase'", readChange("swap the SAP review and the finance chase", day, now), { change: { op: "swap", key: "t1", with: "t2" } });
  eq("talk: 'finance first' moves it to the first open start", readChange("Finance first", [{ ...day[0], state: "planned" as const }, day[1]], now), { change: { op: "move", key: "t2", atMin: 555 } });
  eq("talk: 'push the finance chase to after lunch' is a move, not lunch", readChange("push the finance chase to after lunch", day, now), { change: { op: "move", key: "t2", atMin: 840 } });
  eq("talk: 'do the finance chase tomorrow'", readChange("do the finance chase tomorrow", day, now), { change: { op: "tomorrow", key: "t2" } });
  // 11 Dec 2026: "plan tomorrow" is not a change to today (it used to push the task in hand).
  eq("talk: 'plan my tomorrow' is not a change", readChange("plan my tomorrow", day, now), null);
  eq("talk: 'what about tomorrow' names no task", readChange("what about tomorrow", day, now), null);
  eq("talk: 'push this to tomorrow' moves the task in hand", readChange("push this to tomorrow", day, now), { change: { op: "tomorrow", key: "t1" } });
  const { checkChange } = await import("../convex/ui/planRules");
  eq("check: a model change with a real key", checkChange({ op: "move", key: "t2", atMin: 870 }, new Set(["t2"])), { op: "move", key: "t2", minutes: undefined, atMin: 870, title: undefined, reason: undefined, all: undefined, with: undefined });
  eq("check: an unknown key is refused", checkChange({ op: "move", key: "zz", atMin: 870 }, new Set(["t2"])), null);
  eq("check: an unknown op is refused", checkChange({ op: "delete", key: "t2" }, new Set(["t2"])), null);
  eq("check: a question is passed on", checkChange({ ask: "Which one?" }, new Set()), { ask: "Which one?" });
  eq("talk: 'undo that'", readChange("undo that", day, now), { change: { op: "undo" } });
  const sw = applyChange(day, { op: "swap", key: "t1", with: "t2" }, 1020, now);
  eq("apply: swap trades the start times", "refused" in sw ? sw : [sw.tasks.find((t) => t.key === "t2")?.startMin, sw.tasks.find((t) => t.key === "t1")?.startMin], [540, 570]);
  const tm = applyChange(day, { op: "tomorrow", key: "t2" }, 1020, now);
  eq("apply: tomorrow carries the task", "refused" in tm ? tm : tm.tasks.find((t) => t.key === "t2")?.state, "carried");
  const stay = applyChange(withEmails, { op: "extend", key: "t2", minutes: 200 }, 1020, now);
  eq("apply: the Midday keeps its time when work slides", "refused" in stay ? stay : stay.tasks.find((t) => t.key === "t3")?.startMin, 750);
  const { checkTicks } = await import("../convex/ui/planRules");
  const ct = [{ key: "a", title: "Review 6 headhunting suggestions", kind: "cv_review", jobId: "J1", state: "planned" as const }, { key: "b", title: "InMail outreach", kind: "other", jobId: "J1", state: "planned" as const }];
  eq("evidence: a green check ticks the task that names it, on that position only", [checkTicks(ct, "J1", new Set(["suggestions"])), checkTicks(ct, "J2", new Set(["suggestions"]))], [["a"], []]);
  const ext = applyChange(day, { op: "extend", key: "t1", minutes: 15 }, 1020, now);
  eq("apply: extending slides the next task", "refused" in ext ? ext : [ext.tasks.find((t) => t.key === "t2")?.startMin, ext.changed], [585, ["t1", "t2"]]);
  eq("apply: and says so", "refused" in ext ? "" : ext.say, "Review SAP suggestions now ends at 9:45 AM. Chase Finance candidates moves to 9:45 AM.");
  const pastEnd = applyChange(day, { op: "move", key: "t3", atMin: 1005 }, 1020, now);
  eq("apply: a clash past the finish is said", "refused" in pastEnd ? pastEnd : pastEnd.clashes, ["Midday email now ends after your finish (5 PM)."]);
  eq("apply: a done task cannot be moved", applyChange([{ ...day[0], state: "done" }], { op: "move", key: "t1", atMin: 600 }, 1020, now), { refused: "That task is not open any more." });
  // 3 Dec 2026: the task moved or added keeps the time asked; what it lands on moves after it.
  const moved = applyChange(day, { op: "move", key: "t2", atMin: 545 }, 1020, now);
  eq("apply: a moved task keeps the time asked", "refused" in moved ? moved : [moved.tasks.find((t) => t.key === "t2")?.startMin, moved.tasks.find((t) => t.key === "t1")?.startMin], [545, 575]);
  const added = applyChange(day, { op: "add", title: "Client call", atMin: 555, minutes: 30 }, 1020, now);
  eq("apply: a task added now is not pushed behind the one in hand", "refused" in added ? added : added.tasks.find((t) => t.title === "Client call")?.startMin, 555);
  const shift = applyChange(withEmails, { op: "shift_pending", atMin: 780 }, 1020, now);
  eq("apply: 'pending to the afternoon' counts each task once and leaves the emails", "refused" in shift ? shift : [shift.say, shift.tasks.find((t) => t.key === "t3")?.startMin], ["1 pending task moves to start from 1 PM.", 750]);
  const fin = applyChange(day, { op: "set_finish", atMin: 1320 }, 1020, now);
  eq("apply: a later finish", "refused" in fin ? fin : fin.finishMin, 1320);
  const talkSrc = read("convex/ui/planTalk.ts");
  eq("talk: rules first, the model only when they cannot read it", talkSrc.indexOf("readChange(") < talkSrc.indexOf("getAuraClient("), true);
  eq("talk: the model's answer is checked (known op, real key)", talkSrc.includes("checked(jsonIn("), true);
  eq("talk: every model call goes in the ledger with the day limit", talkSrc.includes("internal.ui.auraLedger.record") && talkSrc.includes("AI_DAY_LIMIT_USD"), true);

  // Phase 4, Midday and EOD as tasks, done from evidence (19 Nov).
  const p4 = await import("../convex/ui/planRules");
  const draft = [{ key: "a", title: "Review SAP suggestions", kind: "cv_review", startMin: 540, minutes: 30, priority: "high" }];
  const full = p4.withDayEmails(draft, 17 * 60);
  eq("evidence: every plan gets the Midday 12:30 and the EOD 16:30", full.map((t) => [t.kind, t.startMin, t.minutes]), [["cv_review", 540, 30], ["midday_email", 750, 30], ["eod_email", 990, 30]]);
  eq("evidence: the EOD the screen placed sits before the finish", p4.withDayEmails([{ key: "e", title: "EOD", kind: "eod_email", startMin: 1020, minutes: 30, priority: "high" }], 19 * 60).find((t) => t.kind === "eod_email")?.startMin, 1110);
  eq("evidence: no Midday added when the day ends before it", p4.withDayEmails([], 12 * 60).map((t) => t.kind), ["eod_email"]);
  eq("evidence: a taken key is not reused", p4.withDayEmails([{ key: "midday", title: "x", kind: "other", startMin: 600, minutes: 30, priority: "normal" }], 17 * 60).filter((t) => t.kind === "midday_email")[0].key, "midday-2");
  const ticks = [
    { key: "m", kind: "midday_email", jobId: null, state: "planned" as const },
    { key: "e1", kind: "eod_email", jobId: "J1", state: "planned" as const },
    { key: "e2", kind: "eod_email", jobId: "J2", state: "doing" as const },
    { key: "e3", kind: "eod_email", state: "skipped" as const },
  ];
  eq("evidence: a Midday ticks the Midday task", p4.ticksFor(ticks, "midday_email", "J9"), ["m"]);
  eq("evidence: an EOD ticks only its own position's task", p4.ticksFor(ticks, "eod_email", "J2"), ["e2"]);
  eq("evidence: ready check names what is open", p4.readyText([{ label: "Research link", done: false }, { label: "JD approved", done: true }, { label: "Suggestions", done: true }]), "2 of 3 checks done; still open: research link. Ready for the EOD?");
  eq("evidence: ready check when all done", p4.readyText([{ label: "A", done: true }]), "All 1 checks done. Ready for the EOD?");
  const fin2 = p4.applyChange([{ key: "e", title: "EOD", kind: "eod_email", startMin: 990, minutes: 30, state: "planned" }], { op: "set_finish", atMin: 21 * 60 }, 17 * 60, 600);
  eq("evidence: a later finish moves the EOD with it", "refused" in fin2 ? fin2 : [fin2.tasks[0].startMin, fin2.changed], [1230, ["e"]]);
  const mail = read("convex/lib/dailyEmail.ts");
  eq("evidence: every accepted email (not a revision) reaches the plan", mail.includes("if (!email.parentId) await tickFromEmail("), true);
  const ev = read("convex/ui/planEvidence.ts");
  eq("evidence: ticked by the system, approved plans only", ev.includes('doneBy: "system"') && ev.includes('plan.state !== "approved"'), true);
  const crons = read("convex/ta/eodReminders.ts");
  eq("evidence: 17:30 and 18:30 leave planned TAs to their plan", (crons.match(/withoutPlan\(ctx, await outstandingToday\(ctx\)\)/g) ?? []).length, 2);
  const remind = read("convex/ui/planRemind.ts");
  eq("evidence: the lead hears once, after the TA's own finish", remind.includes("leadTold: true") && remind.includes("LEAD_AFTER_MIN"), true);

  // Phase 5, summary, carry-over, close and the lead's view (20 Nov).
  const p5 = await import("../convex/ui/planRules");
  const day5 = [
    { title: "Review SAP", state: "done" as const, doneBy: "ta" },
    { title: "Midday email", state: "done" as const, doneBy: "system", history: [{ what: "12:30–13:00 → 14:00–14:30. Chat: “move it”" }] },
    { title: "Finance chase", state: "carried" as const },
    { title: "LinkedIn post", state: "skipped" as const, reason: "client paused" },
  ];
  eq("close: the summary counts what the plan holds", p5.summaryOf(day5), "2 of 3 done (1 ticked by AURA). Skipped: LinkedIn post (client paused). 1 moved during the day. Carried to tomorrow: Finance chase.");
  eq("close: a day with nothing left says so", p5.summaryOf([{ title: "A", state: "done" as const }]), "1 of 1 done. Nothing carried to tomorrow.");
  eq("close: open work is carried, never done", p5.summaryOf([{ title: "A", state: "planned" as const }]).endsWith("Carried to tomorrow: A."), true);
  const plan5Src = read("convex/ui/plan.ts");
  const remSrc = read("convex/ui/planRemind.ts");
  eq("close: one close for the TA, the EOD and the next morning", (plan5Src.match(/closePlan\(ctx, /g) ?? []).length === 2 && read("convex/ui/planEvidence.ts").includes('closePlan(ctx, fresh, "system"'), true);
  eq("close: open tasks become carried, and the summary is stored", remSrc.includes('state: "carried"') && remSrc.includes("summary, lastReminder"), true);
  eq("close: yesterday's plan wakes to nothing today", remSrc.includes("if (plan.date !== workdayDate(now)) return;"), true);
  eq("carry: today offers the last plan's open work, not its emails", plan5Src.includes("carried: await carriedFrom(") && plan5Src.includes('t.kind !== "eod_email"'), true);
  const teamSrc = plan5Src.slice(plan5Src.indexOf("export const team"));
  eq("lead: the team's plans are desk-wide only and read only", teamSrc.includes("isDeskWideUser(w.user)") && !/ctx\.db\.(patch|insert|delete)/.test(teamSrc), true);

  // "How is my work today?" (20 Nov): the pet's Ask box answers from the person's own day.
  const myDaySrc = read("convex/ui/myDay.ts");
  eq("myDay: asks who you are first", myDaySrc.indexOf("uiUser(ctx, args.as)") > 0 && myDaySrc.indexOf("uiUser(ctx, args.as)") < myDaySrc.indexOf("ctx.db"), true);
  eq("myDay: read only", /ctx\.db\.(patch|insert|delete|replace)/.test(myDaySrc), false);
  eq("myDay: bounded reads, no collect", /\.collect\(\)/.test(myDaySrc), false);
  eq("myDay: only the person's own shortlists, Director moves and emails", myDaySrc.includes('eq("ownerTaId", me)') && myDaySrc.includes("a.ownerTaId === me") && (myDaySrc.match(/eq\("userId", me\)/g) ?? []).length >= 4, true);
  eq("myDay: a revised email is not counted twice", myDaySrc.includes("!e.parentId"), true);
}

// ── Team after creation (20 Nov) ───────────────────────────────────────────
const teamSrc = read("convex/ui/team.ts");
eq("team: only a lead or admin changes who is on", teamSrc.includes("Only a TA Lead or an admin can change who is on an opening."), true);
eq("team: a team needs a TA", teamSrc.includes("A team needs at least one TA on it."), true);
eq("team: only active TAs can be added", teamSrc.includes("Only active TAs can."), true);
eq("team: work mode goes through the old setWorkingStage", teamSrc.includes("internal.ta.openings.setWorkingStage"), true);
eq("team: a TA changes only their own mode", teamSrc.includes("You can change only your own work mode."), true);
eq("team: new people are belled", teamSrc.includes('"opening_assigned"'), true);
eq("team: seats are switched off, never deleted", /ctx\.db\.delete/.test(teamSrc), false);

// ── Several placements on one opening (20 Nov) ─────────────────────────────
eq("target: no number = 1", targetOf({}), 1);
eq("target: headcount used", targetOf({ headcount: 4 }), 4);
eq("fill: 1 of 4 placed stays Active", fillDecision("active", 4, 1, "in"), null);
eq("fill: 4 of 4 placed moves to Placed", fillDecision("active", 4, 4, "in"), "fill");
eq("fill: a single place fills at once", fillDecision("active", 1, 1, "in"), "fill");
eq("fill: a hand-marked Placed is not overruled by a new placement", fillDecision("filled", 4, 2, "in"), null);
eq("fill: on hold is never filled by a placement", fillDecision("on_hold", 2, 2, "in"), null);
eq("reopen: one falls through, 3 of 4", fillDecision("filled", 4, 3, "out"), "reopen");
eq("reopen: still full after a move out stays Placed", fillDecision("filled", 1, 1, "out"), null);
eq("reopen: an Active opening is left alone on a fall-through", fillDecision("active", 4, 2, "out"), null);
eq("target raised on a Placed opening reopens it", fillDecision("filled", 2, 1, "target"), "reopen");
eq("target lowered to the placed number fills it", fillDecision("active", 2, 2, "target"), "fill");
const pl = read("convex/ui/placements.ts");
eq("placements: the target cannot go below the places filled", pl.includes("already filled. The target cannot be lower."), true);
eq("placements: only lead, admin or primary TA", pl.includes("Only a TA Lead, an admin or the primary TA can change the places to fill."), true);
const machine = read("convex/pipeline/pipelineStateMachine.ts");
eq("stage machine: a move into Placed settles the fill", machine.includes('settleFill(ctx, app.jobId, "in")'), true);
eq("stage machine: a move out of Placed settles the fill", machine.includes('settleFill(ctx, app.jobId, "out")'), true);

// ── Opening access requests in the door (20 Nov) ───────────────────────────
const acc = read("convex/ui/access.ts");
eq("access: requests go through the old rules", acc.includes("internal.ta.openingAccess.request") && acc.includes("internal.ta.openingAccess.decide"), true);
eq("access: the list is read by index, never the whole jobs table", acc.includes('withIndex("by_status"') && !/query\("jobs"\)\.collect\(\)/.test(acc), true);
eq("access: a lead's pending list comes from the old rule", acc.includes("listPendingForApprover"), true);
eq("access: only a TA is offered openings to ask for", acc.includes('["ta", "ta_support"].includes(roleOf(me))'), true);

// ── TA Track (21 Nov, R3) ───────────────────────────────────────────────────
{
  const now = Date.parse("2026-11-21T10:00:00+05:30");
  eq("track: a week is seven dates, oldest first", datesBetween("2026-11-15", "2026-11-21", now), ["2026-11-15", "2026-11-16", "2026-11-17", "2026-11-18", "2026-11-19", "2026-11-20", "2026-11-21"]);
  eq("track: a backwards range is refused", datesBetween("2026-11-21", "2026-11-20", now), "The first date must come before the last.");
  eq("track: a date past 30 days is refused", datesBetween("2026-10-01", "2026-11-21", now), "Choose dates within the last 30 days.");
  eq("track: a future date is refused", datesBetween("2026-11-21", "2026-11-22", now), "Choose dates within the last 30 days.");
  const row = { userId: "u1", date: "2026-11-21", domain: "linkedin.com", activeMs: 1000, idleMs: 500, clicks: 2, scrolls: 3, movementSeconds: 4, lastSeen: now };
  const [p] = peopleOf([row, { ...row, activeMs: 2000 }, { ...row, domain: "chatgpt.com", activeMs: 10 }], [{ id: "u1", name: "Asha" }], [{ userId: "u1", lastSyncAt: now, enabled: true }], [{ userId: "u1", date: "2026-11-20", count: 3 }], now);
  eq("track: two browsers' rows add up, busiest website first", p.days.find((d) => d.date === "2026-11-21")?.sites.map((s) => [s.domain, s.activeMs]), [["linkedin.com", 3000], ["chatgpt.com", 10]]);
  eq("track: CVs to the Director sit on their own day", p.days.map((d) => [d.date, d.cvsToDirector]), [["2026-11-20", 3], ["2026-11-21", 0]]);
  eq("track: a row older than 30 days is left out", peopleOf([{ ...row, lastSeen: now - 31 * 86400000 }], [{ id: "u1", name: "Asha" }], [], [], now)[0].days, []);
  const src = read("convex/ui/track.ts");
  eq("track: only admins and TA leads, the old rule", src.includes("canViewTaTracking(mapUser(me).role)"), true);
  eq("track: rows read by date index, never the whole table", src.includes('withIndex("by_date"') && !src.includes('query("taTrackingRows").collect()'), true);
}


// ── Follow-up chat (22 Nov): the old candidate page's reads and buttons ──
{
  const src = read("convex/ui/followUp.ts");
  for (const f of ["ta.outreach.followUpState", "ta.outreach.messagesFor", "ta.followUp.gateStatus", "ta.followUp.send", "ta.followUp.takeOver", "ta.followUp.handBack", "ta.followUp.stop"]) eq(`followUp: uses ${f}`, src.includes(`internal.${f}`), true);
  eq("followUp: the read checks the opening first", src.indexOf("mayReadOpening") < src.indexOf("internal.ta.outreach.followUpState"), true);
  eq("followUp: the buttons act as the signed-in person, never `as`", /act = mutation\(\{[\s\S]*?uiUser\(ctx\)/.test(src), true);
}


// ── View as (21 Nov): an admin reads as another person, never writes as them ──
{
  // Every function that takes `as` must be a query; a mutation or action taking it would let an admin write as a TA.
  let viewAsOnWrites = 0;
  for (const f of files) {
    const src = read(`${dir}/${f}`);
    for (const block of src.split(/export const \w+ = (?=query|mutation|action)/).slice(1)) {
      if (/^(mutation|action)\(/.test(block) && /as: v\.optional\(v\.string\(\)\)/.test(block.split("handler")[0])) viewAsOnWrites++;
    }
  }
  eq("view as: no mutation or action accepts `as`", viewAsOnWrites, 0);
  eq("view as: only an admin may use it", read("convex/ui/me.ts").includes('real.role !== "admin"'), true);
  const { peopleNamed, personIn } = await import("../convex/ui/adminView");
  const u = (name: string, isActive = true) => ({ fullName: name, email: `${name.split(" ")[0].toLowerCase()}@c.com`, isActive }) as never;
  eq("peopleNamed: every word must match", (peopleNamed([u("Samira Perera"), u("Samira Khan")], "samira perera") as { fullName: string }[]).map((p) => p.fullName), ["Samira Perera"]);
  eq("peopleNamed: active first", (peopleNamed([u("Sam Old", false), u("Sam New")], "sam") as { fullName: string }[]).map((p) => p.fullName), ["Sam New", "Sam Old"]);
  eq("peopleNamed: nothing for a blank ask", peopleNamed([u("Sam")], " "), []);
  const ppl = [{ id: "1", name: "Samira Perera" }, { id: "2", name: "Nimal Silva" }, { id: "3", name: "Samira Khan" }];
  eq("personIn: a full name", personIn("why is samira perera stuck", ppl), ppl[0]);
  eq("personIn: a first name two people share is not guessed", personIn("what did samira do", ppl), "many");
  eq("personIn: a first name only one has", personIn("what did Nimal do", ppl), ppl[1]);
  eq("personIn: nobody named", personIn("what is stuck", ppl), null);
  const ask = read("convex/ui/adminAsk.ts");
  eq("adminAsk: admin only, before any AI call", ask.indexOf('me.role !== "admin"') > 0 && ask.indexOf('me.role !== "admin"') < ask.indexOf("getAuraClient(TIMEOUT_MS)"), true);
  eq("adminAsk: writes only its own ledger row", (ask.match(/runMutation\(/g) ?? []).length === 1 && ask.includes("internal.ui.auraLedger.record"), true);
}

// ── Lead decisions (22 Nov) ─────────────────────────────────────────────────
{
  const lead = read("convex/ui/lead.ts");
  eq("lead: 'Nobody assigned' counts active TAs only, as the roles list", lead.includes("tas: onIt(j._id as string)") && lead.includes("nameOf.has(t as string)"), true);
  eq("lead: a role with no TA lead is on every lead's list", lead.includes("|| !j.taLeadId"), true);
  eq("lead: an admin's decisions are the whole desk", lead.includes("!admin && theirs.some("), true);
}

// ── Opening rings (21 Nov, R5) ──────────────────────────────────────────────
{
  const op = read("convex/ui/opening.ts");
  const t = op.slice(op.indexOf("export const targets"), op.indexOf("const card ="));
  eq("targets: the opening check first (seat or desk-wide), then the old read", t.indexOf("openFor(") < t.indexOf("internal.ta.targets.forJob"), true);
  eq("targets: run as the person asking, never a given id", t.includes("actorId: o.user._id"), true);
}

console.log(`\nuidoor: ${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
