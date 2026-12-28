// convex/ui/posts.ts
//
// PR 1b (18 Nov): the LinkedIn Job screen's post actions, with the rules the
// old app checked in Next.js (src/app/actions.ts addJobPost / updatePost /
// setPostStatus / deleteJobPost / transferCvs, src/data/store.ts) now in the
// same transaction as the write. Who may: `opening.manage` (the recruiters on
// the opening, or a lead), as there. What the old generic save did on the
// side is done here too: the workday evidence row for a new post or a changed
// link, the workday checks refresh, and the mailbox re-read for a new link.

import { v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { mapUser } from "../../src/data/convex/map";
import { can } from "../../src/lib/auth";
import { isGone } from "../../src/lib/bin";
import { makeCampaignCode } from "../../src/lib/routing";
import { linkedinPostUrl } from "../../src/lib/workdayRequirements";
import { colomboDayStart } from "../../src/lib/calendar";
import { adjustJobStageStat } from "../jobs/stats";
import { linkedinJobId, routeShared, scorePost, titleCandidates, wholeTitles } from "../lib/postRouting";
import { unmatchedRows } from "../ta/unmatched";
import { refreshWorkdayChecks } from "../ta/workdays";
import { mayReadOpening, NotSignedIn, uiUser } from "./me";
import { isDeskWideUser } from "../ta/guard";

type Refused = { ok: false; message: string };
type Done = Refused | { ok: true; message: string };
const refused = (message: string): Refused => ({ ok: false, message });

const JD_NOT_APPROVED = "This job cannot go live until its JD is approved. Approve the JD first, then set the advert live.";
// 11 Dec 2026 (owner: "no post can be created without the link"): a LinkedIn post needs
// its Recruiter link to be added at all, draft or live, so every applicant is filed by the
// job number, not guessed from the title. Older posts without one cannot go live until
// it is pasted in.
const NO_LINK = "Paste the Recruiter link first, so every applicant reaches this post.";
const needsLink = (channel: string | undefined, link: string | null | undefined) => (channel ?? "linkedin") === "linkedin" && !link;
const BAD_LINK = "Paste a valid LinkedIn job, Recruiter project, or job post link.";
const BAD_PUBLIC = "The public job link must be the job's own page, like https://www.linkedin.com/jobs/view/4123456789 (not a Recruiter link).";

/** The job's own LinkedIn page, the link candidates are sent. */
const isPublicJobPage = (url: string) => /linkedin\.com\/(?:comm\/)?jobs\/view\//i.test(url) && !!linkedinJobId(url);

/** The person may manage this opening (opening.manage), or the sentence why not. */
async function manager(ctx: MutationCtx, jobId: Id<"jobs">): Promise<Refused | { ok: true; user: Doc<"users">; job: Doc<"jobs"> }> {
  let user: Doc<"users">;
  try {
    user = await uiUser(ctx);
  } catch (error) {
    return refused(error instanceof NotSignedIn ? error.message : "Could not check who you are.");
  }
  const job = await ctx.db.get(jobId);
  if (!job || isGone(job)) return refused("That opening no longer exists.");
  const row = await ctx.db
    .query("jobAssignments")
    .withIndex("by_jobId_userId", (q) => q.eq("jobId", jobId).eq("userId", user._id))
    .filter((q) => q.eq(q.field("isActive"), true))
    .first();
  const verdict = can(mapUser(user as never), "opening.manage", {
    openingId: jobId as string,
    assignment: row ? ({ userId: user._id as string, role: row.assignmentRole } as never) : null,
  });
  return verdict.ok ? { ok: true, user, job } : refused(verdict.message);
}

/** A post on the opening named, and its manager. */
async function postFor(ctx: MutationCtx, postIdRaw: string) {
  const postId = ctx.db.normalizeId("jobPosts", postIdRaw);
  const post = postId ? await ctx.db.get(postId) : null;
  if (!postId || !post) return refused("That post no longer exists.");
  const m = await manager(ctx, post.openingId);
  if (!m.ok) return m;
  return { ...m, post, postId };
}

/** What the old generic save did beside a new post or a changed link. */
async function sideEffects(ctx: MutationCtx, jobId: Id<"jobs">, postId: Id<"jobPosts">, by: Id<"users">, link: string | null, linkChanged: boolean) {
  if (linkChanged) {
    await ctx.db.insert("taWorkdayEvidence", { jobId, recordId: postId as string, table: "jobPosts", at: Date.now(), by, version: link ?? "" } as never);
  }
  await refreshWorkdayChecks(ctx, jobId, by);
  // A new or changed link: fetch the people who applied before it was saved.
  if (link && linkChanged) await ctx.runMutation(internal.communications.emailAgent.queueRescanForLink, { url: link }).catch(() => null);
}

const isApproved = (job: Doc<"jobs">) => (job as { jdStatus?: string }).jdStatus === "approved";

/** A campaign code nobody else holds. */
async function freeCode(ctx: MutationCtx, title: string): Promise<string> {
  const taken: string[] = [];
  for (let i = 0; i < 20; i++) {
    const code = makeCampaignCode(title, taken);
    if (!(await ctx.db.query("jobPosts").withIndex("by_campaignCode", (q) => q.eq("campaignCode", code)).first())) return code;
    taken.push(code);
  }
  return makeCampaignCode(title, taken);
}

export const addPost = mutation({
  args: {
    openingId: v.string(),
    title: v.string(),
    channel: v.optional(v.string()),
    live: v.optional(v.boolean()),
    link: v.optional(v.string()),
    publicLink: v.optional(v.string()),
    referee: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<Done> => {
    const jobId = ctx.db.normalizeId("jobs", args.openingId);
    if (!jobId) return refused("That opening no longer exists.");
    const m = await manager(ctx, jobId);
    if (!m.ok) return m;
    const title = args.title.trim().replace(/\s+/g, " ").slice(0, 160);
    if (!title) return refused("A post needs the title candidates see.");
    const link = args.link?.trim() || null;
    if (link && !linkedinPostUrl(link)) return refused(BAD_LINK);
    const publicLink = args.publicLink?.trim() || null;
    if (publicLink && !isPublicJobPage(publicLink)) return refused(BAD_PUBLIC);
    if (args.live && !isApproved(m.job)) return refused(JD_NOT_APPROVED);
    const channel = (["linkedin", "facebook", "email_campaign"] as const).find((c) => c === args.channel) ?? "linkedin";
    if (needsLink(channel, link)) return refused(NO_LINK);

    const opening = (await ctx.runQuery(internal.ta.openings.get, { actorId: m.user._id, openingId: jobId })) as
      | { assignedTaIds?: string[]; locations?: string[]; clientName?: string | null }
      | null;
    const team = opening?.assignedTaIds ?? [];
    const me = m.user._id as string;
    // Whoever creates it owns it unless the opening has exactly one recruiter (store.ts).
    // A lead or admin not on the team who adds it for a team of several leaves it shared
    // (QA 11 Dec 2026: the lead owned it, so the TAs never saw its applicants).
    const owner = team.includes(me) ? me : team.length === 1 ? team[0] : null;
    const country = opening?.locations?.[0] ?? null;
    const siblings = await ctx.db.query("jobPosts").withIndex("by_opening", (q) => q.eq("openingId", jobId)).take(200);
    const twin = siblings.find(
      (p) => p.title.trim().toLowerCase() === title.toLowerCase() && p.channel === channel && (p.assignedTaId ?? null) === owner && (p.country ?? null) === country,
    );
    if (twin) return refused(`There is already a post called "${twin.title}" on this job.`);

    const slug = (opening?.clientName ?? "job").toLowerCase().replace(/[^a-z0-9]+/g, "").slice(0, 6);
    const now = Date.now();
    const postId = await ctx.db.insert("jobPosts", {
      openingId: jobId,
      title,
      previousTitles: [],
      aliasKeywords: [],
      country,
      city: null,
      channel,
      campaignCode: await freeCode(ctx, title),
      // ponytail: the old store numbered this by the desk's whole post count;
      // a per-opening count plus the time keeps it unique without that scan.
      routingEmailAlias: `jobs+${slug}-${siblings.length + 1}${now.toString(36).slice(-3)}@career141.com`,
      assignedTaId: owner as Id<"users"> | null,
      externalUrl: link,
      publicUrl: publicLink,
      referee: args.referee ?? false,
      postedAt: args.live ? now : null,
      status: args.live ? "live" : "draft",
      cvCountToday: 0,
      createdAt: now,
    } as never);
    await sideEffects(ctx, jobId, postId, m.user._id, link, true);
    return { ok: true, message: `Job post "${title}" added.` };
  },
});

export const updatePost = mutation({
  args: {
    postId: v.string(),
    title: v.optional(v.string()),
    city: v.optional(v.string()),
    country: v.optional(v.string()),
    aliases: v.optional(v.array(v.string())),
    recruiterId: v.optional(v.string()),
    link: v.optional(v.string()),
    publicLink: v.optional(v.string()),
    referee: v.optional(v.boolean()),
  },
  handler: async (ctx, args): Promise<Done> => {
    const p = await postFor(ctx, args.postId);
    if (!p.ok) return p;
    const patch: Record<string, unknown> = {};
    if (args.title !== undefined) {
      const title = args.title.trim().replace(/\s+/g, " ").slice(0, 160);
      if (!title) return refused("A post needs the title candidates see.");
      // A renamed advert keeps answering to its old title (posting type 4).
      if (title !== p.post.title) patch.previousTitles = [...new Set([...(p.post.previousTitles ?? []), p.post.title])];
      patch.title = title;
    }
    if (args.city !== undefined) patch.city = args.city.trim() || null;
    if (args.country !== undefined) patch.country = args.country.trim() || null;
    if (args.aliases !== undefined) patch.aliasKeywords = args.aliases.map((x) => x.trim()).filter(Boolean);
    if (args.recruiterId !== undefined) patch.assignedTaId = (args.recruiterId && ctx.db.normalizeId("users", args.recruiterId)) || null;
    if (args.link !== undefined) {
      const url = args.link.trim();
      if (url && !linkedinPostUrl(url)) return refused(BAD_LINK);
      if (needsLink(p.post.channel, url)) return refused("A LinkedIn post keeps its Recruiter link. Paste the new one instead of clearing it.");
      patch.externalUrl = url || null;
    }
    if (args.publicLink !== undefined) {
      const url = args.publicLink.trim();
      if (url && !isPublicJobPage(url)) return refused(BAD_PUBLIC);
      patch.publicUrl = url || null;
    }
    if (args.referee !== undefined) patch.referee = args.referee;
    await ctx.db.patch(p.postId, patch);
    const changed = "externalUrl" in patch && patch.externalUrl !== (p.post.externalUrl ?? null);
    await sideEffects(ctx, p.post.openingId, p.postId, p.user._id, (patch.externalUrl as string | null) ?? null, changed);
    return { ok: true, message: "Job post saved." };
  },
});

export const setPostStatus = mutation({
  args: { postId: v.string(), status: v.union(v.literal("draft"), v.literal("live"), v.literal("paused"), v.literal("closed")) },
  handler: async (ctx, args): Promise<Done> => {
    const p = await postFor(ctx, args.postId);
    if (!p.ok) return p;
    if (args.status === "live" && p.post.status !== "live" && !isApproved(p.job)) return refused(JD_NOT_APPROVED);
    if (args.status === "live" && p.post.status !== "live" && needsLink(p.post.channel, p.post.externalUrl)) return refused(NO_LINK);
    await ctx.db.patch(p.postId, { status: args.status, ...(args.status === "live" && !p.post.postedAt ? { postedAt: Date.now() } : {}) } as never);
    await refreshWorkdayChecks(ctx, p.post.openingId, p.user._id);
    const word = { draft: "a draft", live: "live", paused: "paused", closed: "closed" }[args.status];
    return { ok: true, message: `The post is ${word}.` };
  },
});

const DELETE_DETACH_BATCH = 200;

export const deletePost = mutation({
  args: { postId: v.string() },
  handler: async (ctx, args): Promise<Done> => {
    const p = await postFor(ctx, args.postId);
    if (!p.ok) return p;
    // Its applicants stay on the opening, filed under no post (store.ts deleteJobPost).
    // Bounded batch so a post with hundreds of applicants does not hit Convex's
    // per-mutation read/write limits (QA 14 Dec 2026); the rest detach in the background.
    const apps = await ctx.db
      .query("applications")
      .withIndex("by_jobPostId", (q) => q.eq("jobPostId", p.postId))
      .take(DELETE_DETACH_BATCH);
    for (const a of apps) await ctx.db.patch(a._id, { jobPostId: undefined });
    await ctx.db.delete(p.postId);
    if (apps.length === DELETE_DETACH_BATCH) {
      await ctx.scheduler.runAfter(0, internal.ui.posts.detachDeletedPostApps, { postId: p.postId });
    }
    await refreshWorkdayChecks(ctx, p.post.openingId, p.user._id);
    return {
      ok: true,
      message: apps.length
        ? `Post deleted. Its ${apps.length === DELETE_DETACH_BATCH ? `${DELETE_DETACH_BATCH}+` : apps.length} CVs stay on the job.`
        : "Post deleted.",
    };
  },
});

export const detachDeletedPostApps = internalMutation({
  args: { postId: v.id("jobPosts") },
  handler: async (ctx, args) => {
    const apps = await ctx.db
      .query("applications")
      .withIndex("by_jobPostId", (q) => q.eq("jobPostId", args.postId))
      .take(DELETE_DETACH_BATCH);
    for (const a of apps) await ctx.db.patch(a._id, { jobPostId: undefined });
    if (apps.length === DELETE_DETACH_BATCH) {
      await ctx.scheduler.runAfter(0, internal.ui.posts.detachDeletedPostApps, { postId: args.postId });
    }
  },
});

/** Spec §6.1: moves a post's CVs (the ticked ones, or all) onto another post of the same job. */
export const moveCvs = mutation({
  args: { fromPostId: v.string(), toPostId: v.string(), applicationIds: v.optional(v.array(v.string())) },
  handler: async (ctx, args): Promise<Done> => {
    const p = await postFor(ctx, args.fromPostId);
    if (!p.ok) return p;
    const toId = ctx.db.normalizeId("jobPosts", args.toPostId);
    const to = toId ? await ctx.db.get(toId) : null;
    if (!toId || !to) return refused("That post no longer exists.");
    if (to.openingId !== p.post.openingId) return refused("That record belongs to a different opening.");
    if (toId === p.postId) return refused("Choose another post.");
    // ponytail: one transaction; a post with more CVs than one mutation may
    // write would fail here as a whole. Batch it if a post ever holds thousands.
    const all = await ctx.db.query("applications").withIndex("by_jobPostId", (q) => q.eq("jobPostId", p.postId)).collect();
    const picked = args.applicationIds && new Set(args.applicationIds);
    const apps = picked ? all.filter((a) => picked.has(a._id)) : all;
    if (picked && !apps.length) return refused("Those CVs are no longer on this post.");
    for (const a of apps) await ctx.db.patch(a._id, { jobPostId: toId });
    await refreshWorkdayChecks(ctx, p.post.openingId, p.user._id);
    return { ok: true, message: `Moved ${apps.length} ${apps.length === 1 ? "CV" : "CVs"} to "${to.title}".` };
  },
});

// Only people nobody has started on: an owner means a set number, follow-up
// messages and reviews that all belong to this opening.
const MOVABLE = new Set(["new_cvs", "matched_candidates", "rejected"]);

/** Copies the ticked CVs onto a post of another opening, where they arrive as New; the
 *  originals stay (30 Nov 2026; it used to move them). Named "move" for the screens
 *  already calling it. */
export const moveToOpening = mutation({
  args: { fromPostId: v.string(), toPostId: v.string(), applicationIds: v.array(v.string()) },
  handler: async (ctx, args): Promise<Done> => {
    const p = await postFor(ctx, args.fromPostId);
    if (!p.ok) return p;
    const to = await postFor(ctx, args.toPostId);
    if (!to.ok) return to;
    const jobId = to.post.openingId;
    if (jobId === p.post.openingId) return refused("Choose another opening.");
    if (to.job.status !== "active") return refused("That opening is not active.");
    if (to.post.status !== "live") return refused("Choose a live post.");
    // ponytail: one transaction, so a cap; the screen ticks at most a page of 200.
    if (args.applicationIds.length > 200) return refused("Copy at most 200 CVs at a time.");

    const now = Date.now();
    let moved = 0;
    let started = 0;
    let there = 0;
    for (const raw of new Set(args.applicationIds)) {
      const id = ctx.db.normalizeId("applications", raw);
      const a = id ? await ctx.db.get(id) : null;
      if (!a || a.jobPostId !== p.postId || a.jobId !== p.post.openingId) continue;
      if (a.ownerTaId || !MOVABLE.has(a.currentStage)) {
        started++;
        continue;
      }
      const twin = await ctx.db.query("applications").withIndex("by_candidate_job", (q) => q.eq("candidateId", a.candidateId).eq("jobId", jobId)).first();
      if (twin) {
        there++;
        continue;
      }
      // Only the person and their CV travel: scores, answers, messages, notes and
      // the claim belong to the old opening, where the application stays as it is.
      await ctx.db.insert("applications", {
        candidateId: a.candidateId,
        jobId,
        jobPostId: to.postId,
        currentStage: "new_cvs",
        sourceChannel: a.sourceChannel,
        taSourcingChannel: a.taSourcingChannel,
        cvFileId: a.cvFileId,
        candidateCvUploadId: a.candidateCvUploadId,
        cvFileName: a.cvFileName,
        candidateName: a.candidateName,
        candidateEmail: a.candidateEmail,
        candidatePhone: a.candidatePhone,
        candidateTitle: a.candidateTitle,
        candidateExperience: a.candidateExperience,
        candidateCurrentSalary: a.candidateCurrentSalary,
        candidateExpectedSalary: a.candidateExpectedSalary,
        candidateNoticePeriodDays: a.candidateNoticePeriodDays,
        createdAt: a.createdAt,
        lastStageChangedAt: now,
        loopIteration: 0,
        isActive: true,
        movedFrom: { jobId: p.post.openingId, jobTitle: p.job.title, postTitle: p.post.title, at: now, by: p.user._id, copied: true },
        stageHistory: [{ stage: "new_cvs", enteredAt: new Date(now).toISOString(), changedBy: p.user._id, note: `Copied from "${p.job.title}", post "${p.post.title}"` }],
      });
      await adjustJobStageStat(ctx, jobId, null, "new_cvs", true);
      moved++;
    }
    const left = [
      started ? `${started} already being worked on` : "",
      there ? `${there} already on that opening` : "",
    ].filter(Boolean).join(", ");
    if (!moved) return refused(left ? `Nothing copied: ${left}.` : "Those CVs are no longer on this post.");
    await refreshWorkdayChecks(ctx, jobId, p.user._id);
    return { ok: true, message: `Copied ${moved} ${moved === 1 ? "CV" : "CVs"} to "${to.post.title}" on "${to.job.title}".${left ? ` Not copied: ${left}.` : ""}` };
  },
});

/** The opening's posts as the LinkedIn Job screen shows them (18 Nov): links,
 *  other names, place, owner and today's CV count. A TA sees the posts they own,
 *  a lead or anyone desk-wide all of them, as in the old screen. */
export const list = query({
  args: { openingId: v.string() },
  handler: async (ctx, args) => {
    let user: Doc<"users">;
    try {
      user = await uiUser(ctx);
    } catch (error) {
      return refused(error instanceof NotSignedIn ? error.message : "Could not check who you are.");
    }
    const jobId = ctx.db.normalizeId("jobs", args.openingId);
    if (!jobId || !(await mayReadOpening(ctx, user, jobId))) return refused("That opening is not one of yours.");
    const rows = await ctx.db.query("jobPosts").withIndex("by_opening", (q) => q.eq("openingId", jobId)).take(200);
    const ownerIds = [...new Set(rows.flatMap((p) => (p.assignedTaId ? [p.assignedTaId] : [])))];
    const owners = await Promise.all(ownerIds.map((id) => ctx.db.get(id)));
    const nameOf = new Map(owners.flatMap((u) => (u ? [[u._id as string, u.fullName.split(" ")[0]] as const] : [])));
    // Counted from the applications: nothing ever wrote jobPosts.cvCountToday, and New was
    // known only for a post already opened, so both read 0 (1 Dec 2026).
    // shortcut: newest 1000 per read; index applications by post and stage past that.
    const [fresh, matched, sinceMidnight] = await Promise.all([
      ctx.db.query("applications").withIndex("by_job_stage", (q) => q.eq("jobId", jobId).eq("currentStage", "new_cvs")).order("desc").take(1000),
      ctx.db.query("applications").withIndex("by_job_stage", (q) => q.eq("jobId", jobId).eq("currentStage", "matched_candidates")).order("desc").take(1000),
      ctx.db.query("applications").withIndex("by_jobId", (q) => q.eq("jobId", jobId).gte("_creationTime", colomboDayStart(Date.now()))).take(1000),
    ]);
    const isWebEmailSource = (src: string | undefined) => {
      const s = (src ?? "").trim().toLowerCase();
      return s === "email" || s === "email_campaign";
    };
    const emailPostIds = new Set(rows.filter((p) => p.channel === "email_campaign").map((p) => p._id as string));
    const splitCounts = (apps: Doc<"applications">[]) => {
      const byPost = new Map<string, number>();
      let webAuto = 0;
      for (const a of apps) {
        const pid = a.jobPostId as string | undefined;
        // Website / email campaign CVs that routed onto a LinkedIn post (or no post) belong in
        // the built-in Email & Website Campaign bucket, not inside LinkedIn post counts.
        if (isWebEmailSource(a.sourceChannel) && (!pid || !emailPostIds.has(pid))) {
          webAuto++;
        } else if (pid) {
          byPost.set(pid, (byPost.get(pid) ?? 0) + 1);
        }
      }
      return { byPost, webAuto };
    };
    const waiting = splitCounts([...fresh, ...matched]);
    // Scoops are a lead's CVs, not applicants of the day.
    const today = splitCounts(sinceMidnight.filter((a) => !a.scoopReceivedAt && !a.scoopByUserId && !a.scoopFromUserId));
    return {
      ok: true as const,
      me: user._id as string,
      webCampaign: { waiting: waiting.webAuto, today: today.webAuto },
      posts: rows.map((p) => ({
        id: p._id as string,
        title: p.title,
        status: p.status,
        channel: p.channel ?? "linkedin",
        aliases: p.aliasKeywords ?? [],
        city: p.city ?? "",
        country: p.country ?? "",
        code: p.campaignCode ?? null,
        link: p.externalUrl ?? "",
        publicLink: p.publicUrl ?? "",
        referee: p.referee ?? false,
        ownerId: (p.assignedTaId ?? null) as string | null,
        owner: p.assignedTaId ? nameOf.get(p.assignedTaId as string) ?? "" : "",
        today: today.byPost.get(p._id) ?? 0,
        waiting: waiting.byPost.get(p._id) ?? 0,
      })),
    };
  },
});

/**
 * "Test an application subject" (old PostManager / testPostRoute; 11 Dec 2026): where an
 * application email with this subject would be filed, by the same rule and the same posts
 * the mail reader uses (mailIntake/model:livePosts + routeShared). Reads only.
 */
export const testSubject = query({
  args: { openingId: v.string(), subject: v.string(), mailbox: v.optional(v.string()) },
  handler: async (ctx, args): Promise<{ ok: false; message: string } | { ok: true; message: string; here: boolean }> => {
    let user: Doc<"users">;
    try {
      user = await uiUser(ctx);
    } catch (error) {
      return refused(error instanceof NotSignedIn ? error.message : "Could not check who you are.");
    }
    const jobId = ctx.db.normalizeId("jobs", args.openingId);
    if (!jobId || !(await mayReadOpening(ctx, user, jobId))) return refused("That opening is not one of yours.");
    const subject = args.subject.trim().slice(0, 500);
    if (!subject) return refused("Paste an application email's subject first.");
    const live = await ctx.runQuery(internal.mailIntake.model.livePosts, { includeDraft: true, withLinkOnly: true });
    // cv@ (website / email campaign) matches all live/draft posts; linkedin@ only LinkedIn posts.
    const emailMode = args.mailbox === "cv";
    const pick = routeShared({ subject, linkedinOnly: !emailMode }, live);
    if (!pick) {
      return {
        ok: true,
        here: false,
        message: emailMode
          ? "No live or draft post matches this cv@ subject, so the CV would go to the database only. Add the campaign code (on a Live post) or add the title as another name."
          : "No post matches this subject, so the CV would go to the database only. Add the title as another name on the right post.",
      };
    }
    const name = async (openingId: string, postId: string) => {
      const o = await ctx.db.get(openingId as Id<"jobs">);
      const post = live.find((x) => x.id === postId);
      return `${post?.title ?? o?.title ?? "a post"}${o ? ` - ${(o as { clientName?: string }).clientName ?? o.title}` : ""}`;
    };
    const how =
      pick.how === "linkedin_job" ? "the LinkedIn job link" : pick.how === "linkedin_project" ? "the LinkedIn project in the View applicant link" : pick.how === "campaign_code" ? "the campaign code" : pick.confidence === "keyword" ? `the other name "${pick.matchedOn}"` : `the title "${pick.matchedOn}"`;
    const also = pick.alsoTo.length ? ` Also filed to: ${(await Promise.all(pick.alsoTo.map((a) => name(a.openingId, a.postId)))).join("; ")}.` : "";
    const here = pick.openingId === (jobId as string);
    return { ok: true, here, message: `Would go to ${await name(pick.openingId, pick.postId)}${here ? "" : " (another opening)"}, by ${how}.${also}` };
  },
});

/**
 * LinkedIn and mailbox applicants of the last 14 days that matched no post and are on
 * no opening (ta/unmatched; 11 Dec 2026, owner: "LinkedIn applicants missed"). On an
 * opening it lists the ones whose subject names this job's title - even loosely, the
 * way the mail reader may not file on its own - with the post it fits best, so the
 * job's TA can add them. `all` = every unmatched one, for desk-wide people only (the
 * old /intake list).
 */
export const unmatched = query({
  args: { openingId: v.string(), all: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    let user: Doc<"users">;
    try {
      user = await uiUser(ctx);
    } catch (error) {
      return refused(error instanceof NotSignedIn ? error.message : "Could not check who you are.");
    }
    const jobId = ctx.db.normalizeId("jobs", args.openingId);
    if (!jobId || !(await mayReadOpening(ctx, user, jobId))) return refused("That opening is not one of yours.");
    const job = await ctx.db.get(jobId);
    if (!job) return refused("That opening no longer exists.");
    const deskWide = isDeskWideUser(user);
    const all = !!args.all && deskWide;
    const posts = (await ctx.db.query("jobPosts").withIndex("by_opening", (q) => q.eq("openingId", jobId)).take(200))
      .map((p) => ({ id: p._id as string, openingId: jobId as string, title: p.title, previousTitles: p.previousTitles ?? [], aliasKeywords: p.aliasKeywords ?? [], status: p.status }));
    // The opening's own title as a post, for an opening with no advert yet.
    const titles = [...posts, { id: "", openingId: jobId as string, title: job.title, previousTitles: [], aliasKeywords: [], status: "live" }];
    const rows = await unmatchedRows(ctx, 14);
    const out = rows.flatMap((r) => {
      const cands = titleCandidates(r.subject ?? "");
      const whole = wholeTitles(r.subject ?? "");
      const best = titles
        .map((p) => scorePost(p, cands, whole))
        .filter((x): x is NonNullable<typeof x> => !!x && x.score >= 40)
        .sort((a, b) => b.score - a.score)[0];
      if (!best && !all) return [];
      return [{ ...r, postId: best?.post.id || null, fits: best ? best.score >= 60 ? "title" : "close" : null }];
    });
    return { ok: true as const, deskWide, rows: out };
  },
});
