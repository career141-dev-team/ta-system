// convex/ui/opening.ts
//
// The new UI's screens inside one opening (18 Nov): the opening page, Job
// Description, Automations, Scoops, LinkedIn Job, Database CVs, Strategies.
// Public, signed-in only - see me.ts.
//
// Reads: one opening, through its own indexes, a page at a time. Writes: ONLY
// those whose rules already live in the backend (follow-up switch, save JD,
// scoop upload), called with the person's own id. Writes whose rules still
// live in the old app (posts, strategy accept/submit, questions, removals) are
// deliberately not here yet: calling the generic save without those rules
// would let a person do what the old app refuses. Approve JD is not here
// either - the old app starts Research and Suggestions after it, and the door
// would skip them.

import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { isGone } from "../../src/lib/bin";
import { isDeskWideUser } from "../ta/guard";
import { mayReadOpening, NotSignedIn, uiUser } from "./me";
import { liveFacts } from "../lib/candidateFacts";
import { levelFromTitle } from "../lib/search/lists/levels";
import { COUNTRY_BY_CODE } from "../lib/search/lists/places";
import { inWords, recentJobs, scoopFileRefusal, uploadFault } from "./rules";
import { isScoopSender } from "../lib/scoopMail";
import { maySetTargets } from "../lib/targetsAccess";

const refused = (message: string) => ({ ok: false as const, message });
type Refused = { ok: false; message: string };

/** The person and the opening, or the sentence that stops the screen. */
async function openFor(ctx: QueryCtx, openingId: string, viewAs?: string): Promise<Refused | { ok: true; user: Doc<"users">; job: Doc<"jobs">; jobId: Id<"jobs"> }> {
  let user: Doc<"users">;
  try {
    user = await uiUser(ctx, viewAs);
  } catch (error) {
    return refused(error instanceof NotSignedIn ? error.message : "Could not check who you are.");
  }
  const jobId = ctx.db.normalizeId("jobs", openingId);
  const job = jobId ? await ctx.db.get(jobId) : null;
  if (!jobId || !job || isGone(job)) return refused("That opening no longer exists.");
  if (!(await mayReadOpening(ctx, user, jobId))) return refused("You are not on this opening. Ask the TA lead to add you to its team.");
  return { ok: true, user, job, jobId };
}

const names = async (ctx: QueryCtx, ids: string[]) => {
  const out: Record<string, string> = {};
  await Promise.all(
    [...new Set(ids)].map(async (id) => {
      const u = ctx.db.normalizeId("users", id);
      const doc = u ? await ctx.db.get(u) : null;
      if (doc) out[id] = doc.fullName;
    }),
  );
  return out;
};

type OpeningRow = Record<string, unknown> & {
  posts: { id: string; title: string; status: string; channel?: string; assignedTaId: string | null }[];
  assignments: { userId: string; role: string; workingStage?: string }[];
};

/** The opening page, the JD screen and the Automations panel: one read. */
export const summary = query({
  args: { openingId: v.string(), as: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const o = await openFor(ctx, args.openingId, args.as);
    if (!o.ok) return o;
    const row = (await ctx.runQuery(internal.ta.openings.get, { actorId: o.user._id, openingId: o.jobId })) as OpeningRow | null;
    if (!row) return refused("That opening no longer exists.");
    const team = await names(ctx, row.assignments.map((a) => a.userId));
    const pick = (k: string) => row[k] ?? null;
    return {
      ok: true as const,
      opening: {
        id: o.jobId as string,
        title: pick("title"),
        client: pick("clientName"),
        confidential: pick("isConfidential") ?? false,
        status: pick("status"),
        positionStatus: pick("positionStatus"),
        priorityTier: pick("priorityTier"),
        headcount: pick("headcount"),
        locations: pick("locations"),
        createdAt: pick("createdAt"),
        stageCounts: pick("stageCounts"),
        jd: { markdown: pick("jdMarkdown"), status: pick("jdStatus"), approvedAt: pick("jdApprovedAt"), approvedBy: pick("jdApprovedBy") },
        followUp: { on: pick("autoFollowUp"), questions: pick("followUpQuestions") ?? [] },
        requirements: {
          seniority: pick("seniorityLevel"),
          requiredSkills: pick("requiredSkills"),
          niceToHave: pick("niceToHaveSkills"),
          yearsMin: pick("experienceMinYears"),
          yearsMax: pick("experienceMaxYears"),
          salaryMin: pick("salaryMin"),
          salaryMax: pick("salaryMax"),
          salaryCurrency: pick("salaryCurrency"),
          // Until the JD is read, level and years are the creation placeholders.
          status: pick("requirementsStatus"),
          locked: pick("requirementsLockedFields") ?? [],
        },
        team: row.assignments.map((a) => ({ id: a.userId, name: team[a.userId] ?? null, role: a.role, workingStage: a.workingStage ?? null })),
        posts: row.posts.map((p) => ({ id: p.id, title: p.title, status: p.status, channel: p.channel ?? null, recruiterId: p.assignedTaId })),
      },
    };
  },
});

/** The opening page's rings (R5, 21 Nov 2026): the old Overview's "Targets" table -
 *  ta/targets:forJob as the person asking (a TA their own row, a lead or admin every TA
 *  on the job): CVs shortlisted today and LinkedIn links added today against the TA's
 *  daily targets (null = not set). Read only. */
export const targets = query({
  args: { openingId: v.string(), as: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const o = await openFor(ctx, args.openingId, args.as);
    if (!o.ok) return o;
    const rows = (await ctx.runQuery(internal.ta.targets.forJob, { actorId: o.user._id, jobId: o.jobId })) as {
      userId: string; userName: string; cvsPerDay: number | null; linksPerDay: number | null; cvsToday: number; linksToday: number;
    }[];
    return {
      ok: true as const,
      // A TA lead or admin may set them (old /targets rule), shown as "Set targets" (11 Dec 2026).
      canSet: maySetTargets(o.user),
      rows: rows.map((r) => ({ userId: r.userId, name: r.userName, cvsPerDay: r.cvsPerDay, linksPerDay: r.linksPerDay, cvsToday: r.cvsToday, linksToday: r.linksToday })),
    };
  },
});

/**
 * "Set targets" on the opening page (owner, 11 Dec 2026: targets where the lead already
 * looks, not a separate page). Each row through old AURA's own ta/targets:set - TA lead or
 * admin only, whole numbers 0-1000, only a TA on this opening's team. One Save, every TA.
 */
export const setTargets = mutation({
  args: { openingId: v.string(), rows: v.array(v.object({ userId: v.string(), cvsPerDay: v.number(), linksPerDay: v.number() })) },
  handler: async (ctx, args) => {
    const o = await openFor(ctx, args.openingId);
    if (!o.ok) return o;
    if (args.rows.length > 50) return refused("Too many people at once.");
    try {
      for (const r of args.rows) {
        await ctx.runMutation(internal.ta.targets.set, { actorId: o.user._id, jobId: o.jobId, userId: r.userId, cvsPerDay: r.cvsPerDay, linksPerDay: r.linksPerDay });
      }
    } catch (error) {
      return refused(inWords(error, "Could not save the targets. Try again."));
    }
    return { ok: true as const, message: "Targets saved. They apply every day until you change them." };
  },
});

const card = (a: Doc<"applications">, c: Doc<"candidates"> | null) => ({
  id: a._id as string,
  candidateId: a.candidateId as string,
  name: c?.fullName?.trim() || "Name not on record",
  title: c?.currentJobTitle ?? null,
  company: c?.currentEmployer ?? null,
  location: c?.location ?? null,
  years: c?.totalExperienceYears ?? null,
  noticeDays: c?.noticePeriodDays ?? null,
  // The applicant filters: only what the CV or the desk actually holds.
  gender: c?.gender ?? null,
  age: c?.age ?? null,
  languages: c?.languages ?? [],
  qualification: c?.educationDegree ?? null,
  education: c?.educationInstitution ?? null,
  certifications: c?.certifications ?? [],
  ownerId: (a.ownerTaId ?? null) as string | null,
  movedFrom: a.movedFrom ? { opening: a.movedFrom.jobTitle, post: a.movedFrom.postTitle, copied: !!a.movedFrom.copied } : null,
  addedAt: a._creationTime,
});

/** Scoop CVs on this opening, newest first. */
export const scoops = query({
  args: { openingId: v.string(), limit: v.optional(v.number()), as: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const o = await openFor(ctx, args.openingId, args.as);
    if (!o.ok) return o;
    // ponytail: the newest 400 rows of the opening, scoops picked from them.
    // An opening with more than 400 applications since its oldest scoop
    // would hide older scoops; add an index on [jobId, scoopAt] if one does.
    const rows = (await ctx.db.query("applications").withIndex("by_jobId", (q) => q.eq("jobId", o.jobId)).order("desc").take(400))
      // A scoop is a CV the TA uploaded as one (the old Scoops tab: scoopReceivedAt or sent-by, not dropped out).
      // the "SCOOP" sourcing label is only what database matches carry, so it must not count (25 Nov: a new
      // opening showed 17 matched people as scoops).
      .filter((a) => (a.scoopReceivedAt || a.scoopFromUserId) && a.currentStage !== "unresponsive")
      .slice(0, Math.min(args.limit ?? 50, 200));
    const people = await Promise.all(
      rows.map(async (a) => {
        const c = await ctx.db.get(a.candidateId);
        // The collision lock binds TAs and TA Support only (src/lib/auth.ts): desk-wide roles act past a claim.
        const claimLocked = !!a.ownerTaId && a.ownerTaId !== o.user._id && !isDeskWideUser(o.user);
        // The dated job history is on candidateResumes (see matches below).
        const resume = c ? await ctx.db.query("candidateResumes").withIndex("by_candidateId", (q) => q.eq("candidateId", c._id)).first() : null;
        const career = (resume?.jobHistory?.length ? resume.jobHistory : c?.jobHistory) ?? [];
        const jobs = recentJobs(career);
        const base = card(a, c);
        const title = base.title ?? jobs[0]?.title ?? null;
        const facts = c ? liveFacts(c, career) : null;
        return {
          ...base,
          title,
          company: base.company ?? jobs[0]?.company ?? null,
          age: facts?.age ?? base.age,
          level: title ? levelFromTitle(title) : null,
          ...filterTags(c),
          jobs: jobs.map((j) => ({ title: j.title ?? null, company: j.company ?? null, startDate: j.startDate ?? null, endDate: j.endDate ?? null })),
          // The JD match (cvs/cvScoringActions); absent until the JD is approved.
          score: a.aiMatchScore ?? a.taMatchScore ?? null,
          linkedinUrl: c?.linkedinUrl ?? null,
          claimLocked,
          // Another recruiter's claim locks contact for a TA (owner, 26 Nov); leads and admins see it.
          phone: claimLocked ? null : c?.phone ?? null,
          email: claimLocked ? null : c?.email ?? null,
          sentBy: (a.scoopFromUserId ?? a.scoopByUserId ?? null) as string | null,
          // Where the scoop is now, and whether they answered the follow-up (meeting 26 Nov):
          // the same "replied" the Pipeline counts (lastCandidateReplyAt).
          stage: a.currentStage as string,
          replied: !!a.lastCandidateReplyAt,
        };
      }),
    );
    const who = await names(ctx, people.flatMap((p) => [p.ownerId, p.sentBy].filter((x): x is string => !!x)));
    // Who may have sent a scoop: the people the upload accepts as its sender (isScoopSender),
    // so the new UI's "Sent by" lists real people, not a sample (11 Dec 2026).
    const senders = (await ctx.db.query("users").withIndex("by_active", (q) => q.eq("isActive", true)).take(300))
      .filter(isScoopSender)
      .map((u) => ({ id: u._id as string, name: u.fullName }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return { ok: true as const, me: o.user._id as string, people, names: who, senders };
  },
});

/**
 * One LinkedIn post's applicants, newest first. With no postId: the "All posts" pool, as the
 * old LinkedIn Job page read it (11 Dec 2026, QA 9 Dec "Recruiter candidates don't show up"):
 * every post's applicants plus new CVs that reached the opening with no post (a deleted post,
 * or routed to the job only). A TA sees the old scope (src/lib/visibility.ts): rows on their
 * posts (or posts with no owner) that nobody else claimed, their own, and others' shortlisted.
 */
export const postApplicants = query({
  args: { openingId: v.string(), postId: v.optional(v.string()), limit: v.optional(v.number()), as: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const o = await openFor(ctx, args.openingId, args.as);
    if (!o.ok) return o;
    const isWebEmailSource = (src: string | undefined) => {
      const s = (src ?? "").trim().toLowerCase();
      return s === "email" || s === "email_campaign";
    };
    let rows: Doc<"applications">[];
    if (args.postId) {
      const postId = ctx.db.normalizeId("jobPosts", args.postId);
      const post = postId ? await ctx.db.get(postId) : null;
      if (!postId || !post || post.openingId !== o.jobId) return refused("That post is not on this opening.");
      rows = await ctx.db.query("applications").withIndex("by_jobPostId", (q) => q.eq("jobPostId", postId)).order("desc").take(Math.min(args.limit ?? 50, 200));
      // Keep website/email campaign CVs out of LinkedIn posts — they show under Email & Website Campaign and All posts.
      if ((post.channel ?? "linkedin") === "linkedin") {
        rows = rows.filter((a) => !isWebEmailSource(a.sourceChannel));
      }
    } else {
      // ponytail: the newest 600 applications of the opening; an index on [jobId, jobPostId] if openings outgrow it.
      const posts = await ctx.db.query("jobPosts").withIndex("by_opening", (q) => q.eq("openingId", o.jobId)).take(200);
      const me = o.user._id as string;
      const wide = isDeskWideUser(o.user);
      const mine = new Set(posts.filter((p) => !p.assignedTaId || (p.assignedTaId as string) === me).map((p) => p._id as string));
      rows = (await ctx.db.query("applications").withIndex("by_jobId", (q) => q.eq("jobId", o.jobId)).order("desc").take(600))
        .filter((a) => a.jobPostId || (a.currentStage === "new_cvs" && !a.scoopReceivedAt && !a.scoopFromUserId))
        .filter((a) => {
          if (wide) return true;
          const owner = a.ownerTaId as string | undefined;
          if (owner === me) return true;
          if (owner) return !!a.shortlistedAt;
          if (isWebEmailSource(a.sourceChannel)) return true;
          return !!a.jobPostId && mine.has(a.jobPostId as string);
        })
        .slice(0, Math.min(args.limit ?? 200, 400));
    }
    // score = the JD match, as on Scoops; null until the JD is approved and the CV scored.
    const people = await Promise.all(
      rows.map(async (a) => {
        const c = await ctx.db.get(a.candidateId);
        // The dated job history is on candidateResumes (as matches below).
        const resume = c ? await ctx.db.query("candidateResumes").withIndex("by_candidateId", (q) => q.eq("candidateId", c._id)).first() : null;
        const career = (resume?.jobHistory?.length ? resume.jobHistory : c?.jobHistory) ?? [];
        const recent = recentJobs(career);
        const base = card(a, c);
        const title = base.title ?? recent[0]?.title ?? null;
        const facts = c ? liveFacts(c, career) : null;
        return {
          ...base,
          ...filterTags(c),
          title,
          company: base.company ?? recent[0]?.company ?? null,
          years: facts?.totalExperienceYears ?? base.years,
          age: facts?.age ?? base.age,
          level: title ? levelFromTitle(title) : null,
          jobs: recent.map((j) => ({ title: j.title ?? null, company: j.company ?? null, startDate: j.startDate ?? null, endDate: j.endDate ?? null })),
          stage: a.currentStage,
          score: a.aiMatchScore ?? a.taMatchScore ?? null,
          linkedinUrl: c?.linkedinUrl ?? null,
          postId: (a.jobPostId ?? null) as string | null,
          sourceChannel: (a.sourceChannel ?? null) as string | null,
        };
      }),
    );
    const who = await names(ctx, people.map((p) => p.ownerId).filter((x): x is string => !!x));
    return { ok: true as const, me: o.user._id as string, people, names: who };
  },
});

/** The most recent school on record: the latest-dated education entry that names one, else the flat field. */
function recentSchool(c: { education?: { institution?: string; year?: unknown }[]; educationInstitution?: string }): string | null {
  const year = (y: unknown) => Number(String(y ?? "").match(/(?:19|20)\d{2}/g)?.pop() ?? 0);
  const named = (c.education ?? []).filter((e) => e.institution?.trim()).sort((a, b) => year(b.year) - year(a.year));
  return named[0]?.institution?.trim() ?? c.educationInstitution?.trim() ?? null;
}

/** The filter tags (2 Dec 2026), the same on Database CVs, Scoops and LinkedIn Job: offered from what the records hold. */
const countryName = (v: string | null | undefined) => {
  const t = v?.trim();
  return t ? COUNTRY_BY_CODE.get(t.toUpperCase())?.name ?? t : null;
};
const filterTags = (c: Doc<"candidates"> | null) => ({
  industries: c?.industries?.length ? c.industries : c?.sector ? [c.sector] : [],
  school: c ? recentSchool(c) : null,
  nationality: c?.nationality ?? null,
  // Country on file, for the Location box's country picks and the Nationality tags
  // when the record has no nationality word (6 Dec 2026). The place stores LK as a code.
  country: c ? countryName(c.locationStructured?.country ?? c.place?.country) : null,
});

/** Database CVs: what matching last found for this opening. */
export const matches = query({
  args: { openingId: v.string(), as: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const o = await openFor(ctx, args.openingId, args.as);
    if (!o.ok) return o;
    const found = (await ctx.runQuery(internal.ta.matching.reverseMatchResults, { actorId: o.user._id, openingId: o.jobId })) as
      | { status: string | null; matchedAt: string | null; results: { cvId: string; overallScore: number; reason: string }[] }
      | null;
    if (!found) return { ok: true as const, status: null, matchedAt: null, results: [] };
    // Who to show (18 Nov, the new UI's Database CVs): the person's details
    // beside each score, and nobody a TA took off with "Not for this job".
    // One person's three reads, all at once for a batch of 25 (2 Dec 2026, new AURA speed:
    // they ran one after another, 300 waits in a row for a full list). Same rows, same order.
    const readOne = async (r: (typeof found.results)[number]) => {
      const id = ctx.db.normalizeId("candidates", r.cvId);
      if (!id) return null;
      const [gone, c, resume] = await Promise.all([
        ctx.db.query("matchExclusions").withIndex("by_opening_candidate", (q) => q.eq("openingId", o.jobId).eq("candidateId", id)).first(),
        ctx.db.get(id),
        // Extraction writes the dated job history to candidateResumes, not to the candidate (the old system merges the
        // two the same way, ta/candidates.ts withCareer). Reading only the candidate left every row without years.
        ctx.db.query("candidateResumes").withIndex("by_candidateId", (q) => q.eq("candidateId", id)).first(),
      ]);
      return gone || !c ? null : { r, c, resume };
    };
    const people = [];
    for (let i = 0; i < found.results.length && people.length < 100; i += 25) {
      for (const p of await Promise.all(found.results.slice(i, i + 25).map(readOne))) if (p && people.length < 100) people.push(p);
    }
    const out = [];
    for (const { r, c, resume } of people) {
      const career = (resume?.jobHistory?.length ? resume.jobHistory : c.jobHistory) ?? [];
      const recent = recentJobs(career);
      out.push({
        ...r,
        name: c.fullName?.trim() || "Name not on record",
        title: c.currentJobTitle ?? recent[0]?.title ?? null,
        company: c.currentEmployer ?? recent[0]?.company ?? null,
        location: c.location ?? null,
        // For the filters every list shares (meeting 26 Nov 2026).
        gender: c.gender ?? null,
        qualification: c.educationDegree ?? null,
        education: c.educationInstitution ?? null,
        certifications: c.certifications ?? [],
        ...filterTags(c),
        // As of today from the job dates, like the old Database screen (convex/lib/candidateFacts).
        years: liveFacts(c, career).totalExperienceYears ?? c.totalExperienceYears ?? null,
        noticeDays: c.noticePeriodDays ?? null,
        // The three most recent jobs, each with its from-to years.
        jobs: recent.map((j) => ({ title: j.title ?? null, company: j.company ?? null, startDate: j.startDate ?? null, endDate: j.endDate ?? null })),
      });
    }
    return { ok: true as const, status: found.status, matchedAt: found.matchedAt, results: out };
  },
});

/** Strategies on this opening: all for a lead, a director or admin; your own for a TA. */
export const strategies = query({
  args: { openingId: v.string(), as: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const o = await openFor(ctx, args.openingId, args.as);
    if (!o.ok) return o;
    const me = o.user._id as string;
    const all = isDeskWideUser(o.user);
    const rows = (await ctx.db.query("strategyAssignments").withIndex("by_opening", (q) => q.eq("openingId", o.jobId)).take(200)).filter(
      (r) => !r.notApplicable && (all || (r.acknowledgements ?? []).some((a) => (a.taId as string) === me) || r.doneBy.some((d) => (d as string) === me)),
    );
    return {
      ok: true as const,
      rows: rows.map((r) => ({
        id: r._id as string,
        name: r.strategyName,
        assignedTo: (r.acknowledgements ?? []).map((a) => a.taId as string),
        doneBy: r.doneBy.map((d) => d as string),
        doneAt: r.doneAt ?? null,
        submittedAt: r.submittedAt ?? null,
        note: r.note ?? null,
        proofs: r.proofs.length,
        // This person's own place on it: on the row, and still to accept (18 Nov).
        mine: r.doneBy.some((d) => (d as string) === me) || (r.acknowledgements ?? []).some((x) => (x.taId as string) === me),
        waiting: (r.acknowledgements ?? []).some((x) => (x.taId as string) === me && x.acceptedAt === null),
      })),
    };
  },
});

// ── Writes whose rules already live in the backend ──────────────────────────

type Done = Refused | { ok: true; message: string };

/** Automatic follow-up on or off (convex/ta/followUp.ts holds who may). */
export const setFollowUp = mutation({
  args: { openingId: v.string(), on: v.boolean() },
  handler: async (ctx, args): Promise<Done> => {
    let user: Doc<"users">;
    try {
      user = await uiUser(ctx);
    } catch (error) {
      return refused(error instanceof NotSignedIn ? error.message : "Could not check who you are.");
    }
    try {
      await ctx.runMutation(internal.ta.followUp.setAuto, { actorId: user._id, openingId: args.openingId, enabled: args.on });
    } catch (error) {
      return refused(inWords(error, "The switch could not be saved. Try again."));
    }
    return { ok: true, message: args.on ? "Automatic follow-up is on." : "Automatic follow-up is off." };
  },
});

/** Mark an opening confidential or not (owner, 29 Nov 2026: "mark some positions as confidential").
 *  The same write as the old Job details panel - ta/requirements:save, which holds who may
 *  (opening.manage, desk-wide for leads). A confidential opening hides the client's name from
 *  candidates and is left out of the open-to-join list. */
export const setConfidential = mutation({
  args: { openingId: v.string(), on: v.boolean() },
  handler: async (ctx, args): Promise<Done> => {
    let user: Doc<"users">;
    try {
      user = await uiUser(ctx);
    } catch (error) {
      return refused(error instanceof NotSignedIn ? error.message : "Could not check who you are.");
    }
    try {
      await ctx.runMutation(internal.ta.requirements.save, { actorId: user._id, openingId: args.openingId, isConfidential: args.on });
    } catch (error) {
      return refused(inWords(error, "Could not change it. Try again."));
    }
    return { ok: true, message: args.on ? "Marked confidential - the client is not named to candidates." : "No longer confidential." };
  },
});

/**
 * "What we match candidates on", edited by hand (1 Dec 2026, meeting 4.1). The same
 * write as the old Job details panel - ta/requirements:save, which holds who may,
 * checks the values and locks each field sent against a later JD reading. Only the
 * fields that changed are sent. An approved JD is then matched again.
 */
export const saveRequirements = mutation({
  args: {
    openingId: v.string(),
    requiredSkills: v.optional(v.array(v.string())),
    niceToHaveSkills: v.optional(v.array(v.string())),
    seniorityLevel: v.optional(v.string()),
    experienceMinYears: v.optional(v.number()),
    experienceMaxYears: v.optional(v.union(v.number(), v.null())),
    salaryMin: v.optional(v.union(v.number(), v.null())),
    salaryMax: v.optional(v.union(v.number(), v.null())),
    salaryCurrency: v.optional(v.string()),
  },
  handler: async (ctx, args): Promise<Done> => {
    const open = await openFor(ctx, args.openingId);
    if (!open.ok) return open;
    try {
      await ctx.runMutation(internal.ta.requirements.save, { ...args, actorId: open.user._id });
    } catch (error) {
      return refused(inWords(error, "Could not save the criteria. Try again."));
    }
    if (open.job.jdStatus !== "approved" || open.job.reverseMatchStatus === "running") return { ok: true, message: "Saved. Matching uses these from its next run." };
    try {
      await ctx.runMutation(internal.jobs.jobs.triggerReverseMatch, { jobId: open.jobId });
    } catch {
      return { ok: true, message: "Saved. Matching could not start - run it again from Database CVs." };
    }
    return { ok: true, message: "Saved. Matching is running against them." };
  },
});

/** Save the JD text (convex/ta/openings.ts saveJd holds who may and re-reads the details). */
export const saveJd = mutation({
  args: { openingId: v.string(), markdown: v.string() },
  handler: async (ctx, args): Promise<Done> => {
    let user: Doc<"users">;
    try {
      user = await uiUser(ctx);
    } catch (error) {
      return refused(error instanceof NotSignedIn ? error.message : "Could not check who you are.");
    }
    if (!args.markdown.trim()) return refused("Add the job description before saving it.");
    try {
      await ctx.runMutation(internal.ta.openings.saveJd, { actorId: user._id, openingId: args.openingId, jdMarkdown: args.markdown, detailsFromJd: true });
    } catch (error) {
      return refused(inWords(error, "The JD could not be saved. Try again."));
    }
    return { ok: true, message: "JD saved. The job details are read again." };
  },
});

/** Step 1 of a scoop upload: where the browser puts the file. */
export const scoopUploadUrl = mutation({
  args: {},
  handler: async (ctx): Promise<Refused | { ok: true; url: string }> => {
    try {
      await uiUser(ctx);
    } catch (error) {
      return refused(error instanceof NotSignedIn ? error.message : "Could not check who you are.");
    }
    return { ok: true, url: await ctx.storage.generateUploadUrl() };
  },
});

/** Step 2: read the uploaded file as a scoop on this opening (job access and the workday gate are in queue). */
export const queueScoop = mutation({
  args: { openingId: v.string(), storageId: v.id("_storage"), fileName: v.string(), fromUserId: v.optional(v.string()) },
  handler: async (ctx, args): Promise<Refused | { ok: true; cvUploadId: string; message: string }> => {
    let user: Doc<"users">;
    try {
      user = await uiUser(ctx);
    } catch (error) {
      return refused(error instanceof NotSignedIn ? error.message : "Could not check who you are.");
    }
    // The size and type the storage itself recorded - never what the browser says.
    const file = await ctx.db.system.get(args.storageId);
    const no = scoopFileRefusal(args.fileName, file?.size ?? 0, file?.contentType ?? "");
    if (no) {
      await ctx.storage.delete(args.storageId);
      return refused(no);
    }
    try {
      const queued: { cvUploadId: string } = await ctx.runMutation(internal.ta.scoopUpload.queue, {
        actorId: user._id,
        openingId: args.openingId,
        fromUserId: args.fromUserId,
        storageId: args.storageId,
        fileName: args.fileName,
        fileSize: file!.size,
        fileType: file!.contentType ?? "application/pdf",
      });
      // The id itself: the whole answer as a string was "[object Object]", which no
      // status read matched, so the bar sat at 4% until a refresh (1 Dec 2026).
      return { ok: true, cvUploadId: queued.cvUploadId, message: `Reading ${args.fileName}.` };
    } catch (error) {
      return refused(inWords(error, "The CV could not be added. Try again."));
    }
  },
});

/**
 * "Run matching again" on Database CVs (25 Nov). It said "do it in AURA for
 * now"; it now starts the same engine run as the old app (jobs/jobs:
 * triggerReverseMatch, whose watchdog clears a run that never finishes).
 * Anyone who may read the opening, once its JD is approved, one run at a time.
 */
export const rerunMatching = mutation({
  args: { openingId: v.string() },
  handler: async (ctx, args): Promise<Done> => {
    const open = await openFor(ctx, args.openingId);
    if (!open.ok) return open;
    if (open.job.jdStatus !== "approved") return refused("Approve the job description first - matching reads it.");
    if (open.job.reverseMatchStatus === "running") return { ok: true, message: "Matching is already running - the list updates when it finishes." };
    try {
      await ctx.runMutation(internal.jobs.jobs.triggerReverseMatch, { jobId: open.jobId });
    } catch (error) {
      return refused(inWords(error, "Matching could not start. Try again."));
    }
    return { ok: true, message: "Matching started - the list updates in about a minute." };
  },
});

/**
 * Where each scoop the person sent has really got to (25 Nov): the reading
 * pipeline's own stage, never a timer. Own uploads only. A failed one says
 * whose side the problem is on (rules.uploadFault).
 */
export const scoopStatus = query({
  args: { cvUploadIds: v.array(v.string()) },
  handler: async (ctx, args): Promise<Refused | { ok: true; uploads: unknown[] }> => {
    let user: Doc<"users">;
    try {
      user = await uiUser(ctx);
    } catch (error) {
      return refused(error instanceof NotSignedIn ? error.message : "Could not check who you are.");
    }
    const mine: string[] = [];
    const raw = new Map<string, string | undefined>();
    for (const id of args.cvUploadIds.slice(0, 50)) {
      const key = ctx.db.normalizeId("cvUploads", id);
      const up = key ? await ctx.db.get(key) : null;
      if (up && up.scoopedBy === user._id) {
        mine.push(id);
        raw.set(id, up.errorMessage);
      }
    }
    if (!mine.length) return { ok: true, uploads: [] };
    const rows = (await ctx.runQuery(internal.ta.scoopUpload.status, { actorId: user._id, cvUploadIds: mine })) as { id: string; state: string; note?: string | null }[];
    return {
      ok: true,
      uploads: rows.map((r) => {
        if (r.state !== "failed") return r;
        const fault = uploadFault(raw.get(r.id));
        return { ...r, fault: fault.who, note: fault.say };
      }),
    };
  },
});

/** Try a failed scoop again (the same rule as the old Try again: only who sent it, workday and job access checked). */
export const retryScoop = mutation({
  args: { cvUploadId: v.string() },
  handler: async (ctx, args): Promise<Refused | { ok: true }> => {
    let user: Doc<"users">;
    try {
      user = await uiUser(ctx);
    } catch (error) {
      return refused(error instanceof NotSignedIn ? error.message : "Could not check who you are.");
    }
    try {
      await ctx.runMutation(internal.ta.hhUpload.retry, { actorId: user._id, cvUploadId: args.cvUploadId });
      return { ok: true };
    } catch (error) {
      return refused(inWords(error, "Could not try this CV again. Upload it again."));
    }
  },
});
