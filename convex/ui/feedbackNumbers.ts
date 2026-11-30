// convex/ui/feedbackNumbers.ts
//
// Profile Feedback numbers for one TA and one month (meeting, 30 Nov 2026): per
// position, profiles eye-marked, feedback taken (positive / not successful) and sets
// sent to the Director. A TA sees only their own; admins and TA leads may pick anyone
// (owner, 30 Nov). Read only, one person at a time, every read by an index and a month.

import { v } from "convex/values";
import { query } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { mapUser } from "../../src/data/convex/map";
import { canPairTaTracking, canViewTaTracking } from "../../src/lib/taTracking";
import { NotSignedIn, uiUser } from "./me";
import { monthRange, tally } from "./feedbackRules";

/** ponytail: a month of one TA's work sits far under these; page it if one ever fills up. */
const MAX = 2000;

export const month = query({
  args: { month: v.string(), userId: v.optional(v.string()), as: v.optional(v.string()) },
  handler: async (ctx, args) => {
    let me: Doc<"users">;
    try {
      me = await uiUser(ctx, args.as);
    } catch (error) {
      return { ok: false as const, message: error instanceof NotSignedIn ? error.message : "Could not check who you are." };
    }
    const role = mapUser(me).role;
    if (!canPairTaTracking(role)) return { ok: false as const, message: "These numbers are for TAs and their leads." };
    const asked = args.userId ? ctx.db.normalizeId("users", args.userId) : me._id;
    if (asked !== me._id && !canViewTaTracking(role)) return { ok: false as const, message: "You can only see your own numbers." };
    const person = asked ? await ctx.db.get(asked) : null;
    if (!person) return { ok: false as const, message: "TA not found." };
    const range = monthRange(args.month);
    if (typeof range === "string") return { ok: false as const, message: range };
    const { since, until } = range;

    const eyes = await ctx.db.query("linkVault")
      .withIndex("by_addedBy_eyeMarkedAt", (q) => q.eq("addedBy", person._id).gte("eyeMarkedAt", since).lt("eyeMarkedAt", until))
      .take(MAX);
    const calls = await ctx.db.query("refereeCalls")
      .withIndex("by_user_date", (q) => q.eq("addedBy", person._id).gte("date", `${args.month}-01`).lte("date", `${args.month}-31`))
      .take(MAX);
    // A missed day's email is accepted up to a week later, so look a little past the month.
    const emails = await ctx.db.query("dailyEmails")
      .withIndex("by_user_accepted", (q) => q.eq("userId", person._id).gte("acceptedAt", since).lt("acceptedAt", until + 10 * 86_400_000))
      .take(500);
    // Positions on the TA's desk now, shown even at zero - only while the month is running.
    const assigned: string[] = [];
    if (Date.now() < until) {
      const seats = await ctx.db.query("jobAssignments").withIndex("by_userId_isActive", (q) => q.eq("userId", person._id).eq("isActive", true)).take(200);
      for (const s of seats) {
        if (s.assignmentRole !== "primary_recruiter" && s.assignmentRole !== "supporting_recruiter") continue;
        if ((await ctx.db.get(s.jobId))?.status === "active") assigned.push(s.jobId);
      }
    }

    const rows = tally(
      args.month,
      assigned,
      eyes.filter((e) => e.isEyeMarked).map((e) => String(e.openingId)),
      calls.map((c) => ({ openingId: String(c.openingId), feedback: c.feedback, result: c.result })),
      emails.map((e) => ({ ...e, jobId: String(e.jobId) })),
    );
    const positions = [];
    for (const r of rows) {
      const job = await ctx.db.get(r.openingId as Id<"jobs">);
      const client = job?.clientId ? await ctx.db.get(job.clientId) : null;
      positions.push({ ...r, title: job?.title ?? "Removed opening", client: client?.name ?? "" });
    }
    positions.sort((a, b) => b.eyeMarked + b.feedback + b.sets - (a.eyeMarked + a.feedback + a.sets) || a.title.localeCompare(b.title));
    return { ok: true as const, name: person.fullName, positions };
  },
});
