// convex/ta/unmatched.ts
//
// CVs from the shared mailboxes that matched no job post.
//
// With post routing on, an application whose link, code and title match no
// post goes to the database and nowhere else (pipeline/postFiling.ts, 22
// September). No TA sees it: a TA's view is the rows on their own posts. This
// is the list a lead reads to place them by hand. A CV leaves it once the
// person is on any opening.
//
// 11 Dec 2026 (owner: LinkedIn applicants missed): a LinkedIn applicant who
// sent no CV was never on this list - the list read only rows with a CV file.
// Now it also reads the no-CV applicants: mail intake's own messages (outcome
// "database", with the person it made) and the poller's ingestionLog row
// written by noteUnrouted.

import { v } from "convex/values";
import { internalMutation, internalQuery, type QueryCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";

const MAILBOX_CHANNELS = ["linkedin", "email", "email_campaign"] as const;
const MAX_ROWS = 200;

export type UnmatchedRow = {
  candidateId: string;
  name: string | null;
  subject: string | null;
  note: string | null;
  source: string;
  from: string | null;
  receivedAt: number;
  hasCv: boolean;
};

/** linkedin@ as the mail readers name it. */
const linkedinMailbox = () => (process.env.LINKEDIN_SHARED_INBOX || "linkedin@career141.com").toLowerCase();

/** The shared-mailbox applicants of the last `days` days who are on no opening. */
export async function unmatchedRows(ctx: QueryCtx, days = 14): Promise<UnmatchedRow[]> {
  const since = Date.now() - days * 24 * 60 * 60_000;
  const rows: UnmatchedRow[] = [];
  const seen = new Set<Id<"candidates">>();
  const onNoOpening = async (candidateId: Id<"candidates">) =>
    !(await ctx.db.query("applications").withIndex("by_candidateId", (q) => q.eq("candidateId", candidateId)).first());

  for (const channel of MAILBOX_CHANNELS) {
    const logs = await ctx.db
      .query("ingestionLog")
      .withIndex("by_channel_time", (q) => q.eq("channelType", channel).gte("receivedAt", since))
      .order("desc")
      // ponytail: newest 2,000 log rows per mailbox, well inside a query's read
      // limit; linkedin@ took 507 in one morning (16 September). If a fortnight
      // ever outgrows it, the oldest drop off first — add an index on
      // routingStatus + receivedAt then.
      .take(2000);
    for (const log of logs) {
      if (log.routingStatus !== "unrouted") continue;
      const upload = log.cvFileId ? await ctx.db.get(log.cvFileId) : null;
      const candidateId = upload?.candidateId ?? log.candidateId;
      // Not read yet, or already listed from another email.
      if (!candidateId || seen.has(candidateId)) continue;
      seen.add(candidateId);
      // Placed since — by a lead, or by a later email that did match.
      if (!(await onNoOpening(candidateId))) continue;
      const candidate = await ctx.db.get(candidateId);
      if (!candidate) continue;
      rows.push({
        candidateId: candidateId as string,
        name: candidate.fullName ?? log.candidateName ?? null,
        subject: upload?.metaHeadline ?? log.subject ?? null,
        note: upload?.routeNote ?? null,
        source: channel,
        from: log.rawSender ?? null,
        receivedAt: log.receivedAt,
        hasCv: !!log.cvFileId,
      });
    }
  }

  // Mail intake's shared-mailbox applicants with no CV that matched no post:
  // linkedin@, cv@, and job@ (live career141.com website JOBS_RECIPIENT_EMAIL, 28 Dec 2026).
  const mailboxes: [string, "linkedin" | "email" | "email_campaign"][] = [
    [linkedinMailbox(), "linkedin"],
    ["cv@career141.com", "email"],
    ["job@career141.com", "email_campaign"],
  ];
  for (const [box, source] of mailboxes) {
    const msgs = await ctx.db
      .query("mailIntakeMessages")
      .withIndex("by_mailbox_received", (q) => q.eq("mailbox", box).gte("receivedAt", since))
      .order("desc")
      .take(2000);
    for (const m of msgs) {
      if (m.outcome !== "database") continue;
      const candidateId = m.candidateIds[0];
      if (!candidateId || seen.has(candidateId)) continue;
      seen.add(candidateId);
      if (!(await onNoOpening(candidateId))) continue;
      const candidate = await ctx.db.get(candidateId);
      if (!candidate) continue;
      rows.push({
        candidateId: candidateId as string,
        name: candidate.fullName ?? null,
        subject: m.subject,
        note: m.note ?? null,
        source,
        from: m.fromAddress,
        receivedAt: m.receivedAt,
        hasCv: false,
      });
    }
  }
  return rows.sort((a, b) => b.receivedAt - a.receivedAt).slice(0, MAX_ROWS);
}

export const list = internalQuery({
  args: { days: v.optional(v.number()) },
  handler: (ctx, args) => unmatchedRows(ctx, args.days ?? 14),
});

/** The poller's no-CV LinkedIn applicant that matched no post, so the list above sees it. */
export const noteUnrouted = internalMutation({
  args: { candidateId: v.id("candidates"), name: v.string(), from: v.string(), subject: v.string() },
  handler: async (ctx, args) => {
    await ctx.db.insert("ingestionLog", {
      channelType: "linkedin",
      routingStatus: "unrouted",
      candidateId: args.candidateId,
      candidateName: args.name.slice(0, 200),
      rawSender: args.from.slice(0, 200),
      subject: args.subject.slice(0, 300),
      receivedAt: Date.now(),
    });
  },
});
