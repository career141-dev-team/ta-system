// convex/ta/notifications.ts
//
// In-app notifications — a discrete, one-time event for a person ("you were
// assigned to X"), as opposed to Alerts (src/lib/sla.ts), which are ongoing
// reminders recomputed live from the record. A notification is written once,
// when the event happens, and is read until dismissed.

import { v } from "convex/values";
import { internalMutation, internalQuery } from "../_generated/server";
import type { Id } from "../_generated/dataModel";

const NOTIFICATION_TYPE = v.union(
  v.literal("candidate_placed_elsewhere"),
  v.literal("candidate_placed"),
  v.literal("sla_breached"),
  v.literal("reverse_match_ready"),
  v.literal("candidate_replied"),
  v.literal("candidate_unresponsive"),
  v.literal("opening_assigned"),
  v.literal("opening_access_requested"),
  v.literal("opening_access_approved"),
  v.literal("opening_access_rejected"),
  // CVs the Director, a TA Lead or Ops mailed to the TA (mailIntake, 27 Sep).
  v.literal("scoop_received"),
  // A TA Lead gave the TA strategies on a job (Strategy Planner, 8 Oct).
  v.literal("strategy_assigned"),
  // A shared mailbox not read for an hour (emailAgent.checkMailboxesRead, 23 Oct).
  v.literal("mailbox_stalled"),
  // End-of-day emails nobody was told about (ta/eodReminders.ts, ta/eodCopies.ts, 2 Nov).
  v.literal("eod_stuck"), v.literal("eod_reminder"), v.literal("eod_lead_digest"), v.literal("workday_expired"),
  // AURA's day-plan reminders (convex/ui/planRemind.ts, 19 Nov).
  v.literal("aura_reminder"),
  // A priority tier or a status was changed on an opening (2 Nov).
  v.literal("opening_changed"),
);

export const create = internalMutation({
  args: {
    userId: v.string(),
    type: NOTIFICATION_TYPE,
    title: v.string(),
    body: v.string(),
    jobId: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const id = await ctx.db.insert("notifications", {
      userId: args.userId as Id<"users">,
      type: args.type,
      title: args.title,
      body: args.body,
      jobId: args.jobId ? (args.jobId as Id<"jobs">) : undefined,
      read: false,
      createdAt: new Date().toISOString(),
    });
    return { id: id as string };
  },
});

/** Newest first, capped — a bell panel, not an archive. */
export const listForUser = internalQuery({
  args: {
    userId: v.string(),
    unreadOnly: v.optional(v.boolean()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    // Newest first straight from the index. It read every notification the
    // user ever had, every 10 s per open tab, and nothing deletes them (29 Oct).
    const userId = args.userId as Id<"users">;
    const limit = Math.min(args.limit ?? 30, 100);
    const unread = await ctx.db
      .query("notifications")
      .withIndex("by_user_and_read", (q) => q.eq("userId", userId).eq("read", false))
      .order("desc")
      .take(100);
    const latest = args.unreadOnly
      ? unread.slice(0, limit)
      : await ctx.db
          .query("notifications")
          .withIndex("by_user", (q) => q.eq("userId", userId))
          .order("desc")
          .take(limit);
    return {
      // The bell shows "9+" past nine, so counting past 100 is never needed.
      unreadCount: unread.length,
      notifications: latest.map((n) => ({
        id: n._id as string,
        type: n.type,
        title: n.title,
        body: n.body,
        jobId: (n.jobId ?? null) as string | null,
        href: n.type === "workday_exception" && n.workdayId && n.taskKey
          ? `/openings?checks=open&checkDay=${encodeURIComponent(n.workdayId)}&checkJob=${encodeURIComponent(n.jobId ?? "")}&checkTask=${encodeURIComponent(n.taskKey)}`
          : n.type === "opening_access_requested"
            ? "/openings?accessRequests=open"
            : n.type === "opening_access_rejected"
              ? "/openings"
              : n.type === "strategy_assigned" && n.jobId
                ? `/openings/${n.jobId}/strategies`
                : n.type === "mailbox_stalled"
                  ? "/settings?tab=mailboxes"
                  // The lead reconciles a stuck send and reads an expired day in Today's Checks (2 Nov).
                  : (n.type === "eod_stuck" || n.type === "workday_expired") && n.workdayId
                    ? `/openings?checks=open&checkDay=${encodeURIComponent(n.workdayId)}${n.jobId ? `&checkJob=${encodeURIComponent(n.jobId)}` : ""}`
                    : n.type === "eod_reminder" && n.jobId
                      ? `/openings/${n.jobId}/eod`
                      : n.type === "eod_lead_digest"
                        ? "/openings?checks=open"
                        : (n.type === "opening_changed" || n.type === "candidate_placed") && n.jobId
                          ? `/openings/${n.jobId}`
                          : null,
        read: n.read,
        createdAt: n.createdAt,
      })),
    };
  },
});

/** Everyone else's newest, each with whose it is: the admin's bell only (ui/day:bell
 *  decides who may ask; owner, 3 Dec 2026). Reading them changes nothing. */
export const listOthers = internalQuery({
  args: { userId: v.string(), limit: v.number() },
  handler: async (ctx, args) => {
    // Own rows are dropped after the read, so 100 extra keeps the list full on a busy day for them.
    const newest = await ctx.db.query("notifications").order("desc").take(args.limit + 100);
    const rows = newest.filter((n) => n.userId !== (args.userId as Id<"users">)).slice(0, args.limit);
    const names = new Map<Id<"users">, string>();
    for (const id of new Set(rows.map((n) => n.userId))) names.set(id, (await ctx.db.get(id))?.fullName ?? "Someone");
    return rows.map((n) => ({ id: n._id as string, owner: names.get(n.userId)!, type: n.type, title: n.title, body: n.body, jobId: (n.jobId ?? null) as string | null }));
  },
});

export const markRead = internalMutation({
  args: { userId: v.string(), notificationId: v.string() },
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.notificationId as Id<"notifications">);
    if (!row || row.userId !== (args.userId as Id<"users">)) return { ok: false };
    await ctx.db.patch(row._id, { read: true });
    return { ok: true };
  },
});

export const markAllRead = internalMutation({
  args: { userId: v.string() },
  handler: async (ctx, args) => {
    const rows = await ctx.db
      .query("notifications")
      .withIndex("by_user_and_read", (q) => q.eq("userId", args.userId as Id<"users">).eq("read", false))
      .collect();
    for (const r of rows) await ctx.db.patch(r._id, { read: true });
    return { ok: true, count: rows.length };
  },
});
