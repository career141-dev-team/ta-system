// convex/ui/pipeline.ts
//
// The new UI's Pipeline board: read one opening's board, move one candidate,
// shortlist one candidate (18 Nov). Public, signed-in only - see me.ts.
//
// Reads are bounded: one opening, one indexed read per column, a page of cards
// per column, candidate rows only for the cards on screen. Writes go through
// the SAME internal mutations the old app calls (convex/ta/applications.ts):
// the collision lock, the workday gate, job access and the state machine are
// theirs, unchanged. A refusal comes back as a sentence, never as a throw, so
// the board can put the card back and say why.

import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import { directorReviewBlockers } from "../ta/stages";
import { liveFacts } from "../lib/candidateFacts";
import { isDeskWideUser } from "../ta/guard";
import { projectApplication } from "../ta/model/projections";
import { isGone } from "../../src/lib/bin";
import { mayReadOpening, NotSignedIn, uiUser } from "./me";
import { BACKEND_STAGES, BOARD_STAGES, cardLimit, columnCount, COUNT_CAP, inWords, moveRefusal, toCard, type BoardStage } from "./rules";

/** The columns where a candidate is being messaged and a reply is awaited. */
const FOLLOW_UP_STAGES = new Set<BoardStage>(["ta_follow_up", "ai_follow_up"]);

const LABEL: Record<BoardStage, string> = {
  ta_follow_up: "TA Follow-Up",
  ai_follow_up: "AI Follow-Up",
  director_review: "Director Review",
  director_shortlist: "Director Shortlist",
  client_shortlist: "Client Shortlist",
  interview: "Interview",
  offer: "Offer",
  placed: "Placed",
  rejected: "Rejected",
  dropped_out: "Dropped out",
};

const refused = (message: string) => ({ ok: false as const, message });

// Spelled out: these call the internal API, which lists this module too, so
// TypeScript cannot infer them without going round in a circle.
type Refused = { ok: false; message: string };
type MoveResult = Refused | { ok: true; stage: BoardStage; message: string };
type ShortlistResult = Refused | { ok: true; setNumber: number | null; message: string };
type MoveStageReply = { success?: boolean; stage?: string; ownerTaId?: string };
type ShortlistReply = { ok: true; alreadyMine: boolean; setNumber: number | null } | { ok: false; ownerTaId: string };

/** One opening's board: every column's count and its first cards. */
export const board = query({
  args: {
    openingId: v.string(),
    /** Only these columns (to load more of one). All of them when left out. */
    stages: v.optional(v.array(v.string())),
    /** Cards per column; 25 when left out, 200 at most. */
    limit: v.optional(v.number()),
    as: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    let user: Doc<"users">;
    try {
      user = await uiUser(ctx, args.as);
    } catch (error) {
      return refused(error instanceof NotSignedIn ? error.message : "Could not check who you are.");
    }
    const jobId = ctx.db.normalizeId("jobs", args.openingId);
    const job = jobId ? await ctx.db.get(jobId) : null;
    if (!jobId || !job || isGone(job)) return refused("That opening no longer exists.");
    if (!(await mayReadOpening(ctx, user, jobId))) return refused("You are not on this opening. Ask the TA lead to add you to its team.");

    const limit = cardLimit(args.limit);
    const wanted = BOARD_STAGES.filter((s) => !args.stages || args.stages.includes(s));
    const me = user._id as string;
    const seesAll = isDeskWideUser(user);

    // ponytail: newest-created first inside a column (the index's own order);
    // the old app sorts by last stage change. Add a [jobId, currentStage,
    // lastStageChangedAt] index if TAs ask for that order.
    const columns = await Promise.all(
      wanted.map(async (stage) => {
        const rows: Doc<"applications">[] = [];
        let replied = 0;
        let counted = 0;
        // Per TA (desk-wide readers only, follow-up columns only): who sent, who got answers.
        const byOwner = new Map<string, { replied: number; noReply: number }>();
        for (const backend of BACKEND_STAGES[stage]) {
          const got = await ctx.db
            .query("applications")
            .withIndex("by_job_stage", (q) => q.eq("jobId", jobId).eq("currentStage", backend as never))
            .order("desc")
            .take(COUNT_CAP + 1);
          const capped = got.slice(0, COUNT_CAP);
          counted += capped.length;
          replied += capped.filter((a) => !!a.lastCandidateReplyAt).length;
          if (seesAll && FOLLOW_UP_STAGES.has(stage))
            for (const a of capped) {
              const k = (a.ownerTaId as string | undefined) ?? "";
              const o = byOwner.get(k) ?? { replied: 0, noReply: 0 };
              if (a.lastCandidateReplyAt) o.replied++;
              else o.noReply++;
              byOwner.set(k, o);
            }
          rows.push(...got);
        }
        // In the follow-up columns the newest news comes first - a reply (meeting 26 Nov)
        // or a shortlist (1 Dec 2026: an older applicant just shortlisted sat in the
        // middle), so both are among the cards shown (25 a column).
        // shortcut: sorted within the newest 501 rows created; index by shortlist time past that.
        const news = (a: Doc<"applications">) => Math.max(a.lastCandidateReplyAt ?? 0, a.shortlistedAt ?? 0);
        if (FOLLOW_UP_STAGES.has(stage)) rows.sort((a, b) => news(b) - news(a));
        return { stage, rows, replied, noReply: counted - replied, byOwner };
      }),
    );

    const owners = new Map<string, string | null>();
    for (const { rows } of columns)
      for (const a of rows.slice(0, limit)) if (a.ownerTaId && a.ownerTaId !== me) owners.set(a.ownerTaId as string, null);
    await Promise.all(
      [...owners.keys()].map(async (id) => owners.set(id, (await ctx.db.get(id as Id<"users">))?.fullName ?? null)),
    );

    // The opening's LinkedIn posts: a card that came through one says so.
    const posts = await ctx.db.query("jobPosts").withIndex("by_opening", (q) => q.eq("openingId", jobId)).take(200);
    const linkedinPosts = new Set(posts.filter((p) => (p.channel ?? "linkedin") === "linkedin").map((p) => p._id as string));

    const out = await Promise.all(
      columns.map(async ({ stage, rows, replied, noReply }) => {
        const shown = rows.slice(0, limit);
        const cards = await Promise.all(
          shown.map(async (a) => {
            const candidate = await withCareerFacts(ctx, await ctx.db.get(a.candidateId));
            const p = projectApplication(a);
            // A scoop is the CV a lead sent, not a database match: the old channel
            // codes read it as Email, so give the board its own source to filter on.
            const scoop = !!a.scoopReceivedAt || !!a.scoopFromUserId || a.sourceChannel === "scoop";
            const card = toCard(
              // lastCandidateReplyAt is not in the projection: without it every card
              // read "not replied" on live data (30 Nov 2026).
              { ...p, candidateId: a.candidateId as string, stage, sourcingChannel: scoop ? "SCOOPS" : p.sourcingChannel, lastCandidateReplyAt: a.lastCandidateReplyAt ?? null },
              candidate,
              stage === "ta_follow_up" || stage === "ai_follow_up" ? directorReviewBlockers(a, candidate) : [],
              me,
              p.ownerTaId ? owners.get(p.ownerTaId) ?? null : null,
              seesAll,
            );
            // Follow-up stopped by hand (a TA took the conversation): nothing is sent
            // until it is resumed (handed back).
            return { ...card, stopped: !!a.taTookOverAt, fromLinkedInJobs: !scoop && !!a.jobPostId && linkedinPosts.has(a.jobPostId) };
          }),
        );
        return { stage, label: LABEL[stage], ...columnCount(rows.length), replied, noReply, cards };
      }),
    );

    // The pipeline's reply stats: counted off the same rows as the columns, so
    // they follow a move or a reply without a second read of every application.
    // Only the follow-up columns: New CVs, Rejected or Placed were never waiting on a
    // reply, and counting them read as hundreds "not replied" (review of #121, 27 Nov).
    const chased = columns.filter((c) => FOLLOW_UP_STAGES.has(c.stage));
    const stats = {
      replied: chased.reduce((n, c) => n + c.replied, 0),
      noReply: chased.reduce((n, c) => n + c.noReply, 0),
    };
    // For a lead or admin: the same numbers per TA ("By TA"), named; "" = not claimed yet.
    const per = new Map<string, { replied: number; noReply: number }>();
    for (const col of chased)
      for (const [k, v] of col.byOwner) {
        const o = per.get(k) ?? { replied: 0, noReply: 0 };
        per.set(k, { replied: o.replied + v.replied, noReply: o.noReply + v.noReply });
      }
    const byTa = await Promise.all(
      [...per].map(async ([k, v]) => ({
        name: k ? ((await ctx.db.get(k as Id<"users">))?.fullName ?? "Someone who left") : "Not claimed yet",
        ...v,
      })),
    );
    byTa.sort((a, b) => b.replied + b.noReply - (a.replied + a.noReply));
    return { ok: true as const, opening: { id: jobId as string, title: job.title }, columns: out, stats: { ...stats, ...(seesAll ? { byTa } : {}) } };
  },
});

/** Move one candidate. Shortlists (claims) them when moved into TA Follow-Up unowned. */
export const move = mutation({
  args: { applicationId: v.string(), stage: v.string(), reason: v.optional(v.string()) },
  handler: async (ctx, args): Promise<MoveResult> => {
    let user: Doc<"users">;
    try {
      user = await uiUser(ctx);
    } catch (error) {
      return refused(error instanceof NotSignedIn ? error.message : "Could not check who you are.");
    }
    const no = moveRefusal(args.stage, args.reason);
    if (no) return refused(no);
    const appId = ctx.db.normalizeId("applications", args.applicationId);
    const app = appId ? await ctx.db.get(appId) : null;
    const job = app ? await ctx.db.get(app.jobId) : null;
    if (!appId || !app || !job || isGone(job)) return refused("That candidate is no longer on this opening. Reload the board.");

    try {
      // The old app's own move, with this person's id: job access, the
      // workday gate, the collision lock and the state machine are all in it.
      const result: MoveStageReply = await ctx.runMutation(internal.ta.applications.moveStage, {
        actorId: user._id,
        applicationId: appId,
        stage: args.stage,
        reason: args.reason?.trim() || undefined,
      });
      if (result?.ownerTaId) {
        const owner: Doc<"users"> | null = await ctx.db.get(result.ownerTaId as Id<"users">);
        return refused(`Already shortlisted by ${owner?.fullName ?? "another recruiter"}.`);
      }
    } catch (error) {
      return refused(inWords(error, "That move could not be made. Try again."));
    }
    const stage = args.stage as BoardStage;
    return { ok: true as const, stage, message: `Moved to ${LABEL[stage]}.` };
  },
});

/** Shortlist one candidate: the first TA to shortlist owns them (the collision lock). */
export const shortlist = mutation({
  args: { applicationId: v.string() },
  handler: async (ctx, args): Promise<ShortlistResult> => {
    let user: Doc<"users">;
    try {
      user = await uiUser(ctx);
    } catch (error) {
      return refused(error instanceof NotSignedIn ? error.message : "Could not check who you are.");
    }
    const appId = ctx.db.normalizeId("applications", args.applicationId);
    if (!appId) return refused("That candidate is no longer on this opening. Reload.");
    try {
      const result: ShortlistReply = await ctx.runMutation(internal.ta.applications.shortlist, { actorId: user._id, applicationId: appId });
      if (!result.ok) {
        const owner: Doc<"users"> | null = await ctx.db.get(result.ownerTaId as Id<"users">);
        return refused(`Already shortlisted by ${owner?.fullName ?? "another recruiter"}.`);
      }
      return {
        ok: true as const,
        setNumber: result.setNumber,
        message: result.alreadyMine ? "Already yours." : `Shortlisted${result.setNumber ? ` as set ${result.setNumber}` : ""} - in TA Follow-Up.`,
      };
    } catch (error) {
      return refused(inWords(error, "They could not be shortlisted. Try again."));
    }
  },
});

/**
 * A card whose record lacks the title, company or years takes them from the CV's
 * work history, as old AURA does (ta/candidates withCareer + liveFacts). QA 11 Dec 2026:
 * a person read "years not on file", "at · 2023 – Present" with no company, while old
 * AURA showed the full experience - it lived only in candidateResumes.jobHistory.
 * The CV row is read only for such a card (it carries the text and the vector).
 */
type Career = { title?: string; company?: string; startDate?: string; endDate?: string }[];
async function withCareerFacts(ctx: { db: { get: (id: Id<"candidates">) => Promise<unknown>; query: (t: "candidateResumes") => any } }, c: Doc<"candidates"> | null): Promise<Doc<"candidates"> | null> {
  if (!c) return c;
  const notice = c.noticePeriodDays ?? (c as { cvDetailsRead?: { noticePeriodDays?: number } }).cvDetailsRead?.noticePeriodDays;
  const gaps = !c.currentJobTitle || !c.currentEmployer || c.totalExperienceYears == null;
  if (!gaps) return notice === c.noticePeriodDays ? c : { ...c, noticePeriodDays: notice };
  const resume = await ctx.db.query("candidateResumes").withIndex("by_candidateId", (q: any) => q.eq("candidateId", c._id)).first();
  const career = ((resume?.jobHistory as Career | undefined)?.length ? resume.jobHistory : (c as { jobHistory?: Career }).jobHistory) as Career | undefined;
  const first = career?.[0];
  return {
    ...c,
    currentJobTitle: c.currentJobTitle || first?.title || undefined,
    currentEmployer: c.currentEmployer || first?.company || undefined,
    totalExperienceYears: c.totalExperienceYears ?? liveFacts(c as never, career as never).totalExperienceYears ?? undefined,
    noticePeriodDays: notice,
  } as Doc<"candidates">;
}
