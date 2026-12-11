// convex/ui/planRemind.ts
//
// AURA's day-plan reminders, phase 2 (owner 19 Nov 2026, ta-system-ui
// docs/AURA-DAY-AGENT.md section 6). One scheduled wake-up per plan: when it fires it
// sends what is due (at most one reminder: a bell row of kind `aura_reminder`, and
// `lastReminder` on the plan, which the screen's pet speaks and turns into a browser
// pop-up), marks what it handled, and schedules the next. Every change to a plan calls
// `arm`, which cancels the old wake-up and plans the new one, so there is never a pile
// of stale reminders; a wake-up for an older `version` of the plan does nothing.
// Before approval only one thing is ever sent: "your plan is not approved yet", an
// hour after the workday started.

import { v } from "convex/values";
import { internalMutation, type MutationCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { makeFunctionReference } from "convex/server";
import { dayStartOf, dueNow, eveningDue, eveningText, historyOf, LEAD_AFTER_MIN, nextEvening, nextWake, NUDGE_AFTER_MS, readyText, summaryOf, type RemTask, type TaskState } from "./planRules";
import { checksForWorkType, workdayDate, type WorkdayJobView } from "../../src/lib/workday";
import { bell as eodBell, outstandingToday } from "../ta/eodReminders";
import { leadDigestByLead } from "../../src/lib/eodReminders";

const wakeRef = makeFunctionReference<"mutation", { planId: Id<"auraDayPlans">; version: number }>("ui/planRemind:wake");

const remTask = (t: Doc<"auraPlanTasks">): RemTask => ({
  key: t.key,
  title: t.title,
  kind: t.kind,
  startMin: t.startMin,
  minutes: t.minutes,
  state: t.state as TaskState,
  snoozedUntil: t.snoozedUntil,
  reminded: t.reminded,
});

const tasksOf = async (ctx: MutationCtx, planId: Id<"auraDayPlans">) =>
  (await ctx.db.query("auraPlanTasks").withIndex("by_plan", (q) => q.eq("planId", planId)).take(100)).sort((a, b) => a.order - b.order);

/** When the not-approved nudge is due for a draft, or null. */
async function nudgeAt(ctx: MutationCtx, plan: Doc<"auraDayPlans">): Promise<number | null> {
  if (plan.state !== "draft" || plan.nudged) return null;
  const day = await ctx.db.query("taWorkdays").withIndex("by_user_date", (q) => q.eq("userId", plan.userId).eq("date", plan.date)).first();
  return day && !day.finishedAt ? day.startedAt + NUDGE_AFTER_MS : null;
}

/** Close a plan (phase 5, docs section 10): open tasks are carried - never marked done -
 *  the summary is written and the pet says it. By the TA (Close my day), by the system
 *  when the EOD ends the workday, or the next morning for a plan nobody closed. */
export async function closePlan(ctx: MutationCtx, plan: Doc<"auraDayPlans">, by: "ta" | "system", now: number): Promise<{ carried: number; summary: string }> {
  const tasks = await tasksOf(ctx, plan._id);
  let carried = 0;
  for (const t of tasks) {
    if (t.state !== "planned" && t.state !== "doing") continue;
    carried += 1;
    t.state = "carried";
    await ctx.db.patch(t._id, { state: "carried", history: historyOf(t.history, { at: now, by, what: "Carried to the next day" }) });
  }
  const summary = summaryOf(tasks.map((t) => ({ title: t.title, state: t.state as TaskState, doneBy: t.doneBy, reason: t.reason, history: t.history })));
  await ctx.db.patch(plan._id, { state: "closed", closedAt: now, summary, lastReminder: { at: now, text: summary, moment: "summary" }, version: plan.version + 1, updatedAt: now });
  await arm(ctx, plan._id); // a closed plan has no wake-up: this cancels it
  return { carried, summary };
}

/** Cancel this plan's wake-up and schedule the next one, from the plan as it is now. */
export async function arm(ctx: MutationCtx, planId: Id<"auraDayPlans">): Promise<void> {
  const plan = await ctx.db.get(planId);
  if (!plan) return;
  if (plan.wakeJobId) {
    try {
      await ctx.scheduler.cancel(plan.wakeJobId);
    } catch {
      // Already ran or already cancelled: nothing to undo.
    }
  }
  const now = Date.now();
  let at: number | null = null;
  if (plan.state === "approved") {
    at = nextWake((await tasksOf(ctx, plan._id)).map(remTask), dayStartOf(plan.date, plan.timeZone), now, plan.quietUntil);
    const lead = leadAt(plan);
    if (lead !== null) at = Math.min(at ?? Infinity, Math.max(lead, now + 1000));
    const eve = nextEvening(dayStartOf(plan.date, plan.timeZone), now, plan.evening, plan.quietUntil);
    if (eve !== null) at = Math.min(at ?? Infinity, eve);
  }
  else if (plan.state === "draft") {
    const n = await nudgeAt(ctx, plan);
    at = n === null ? null : Math.max(n, now + 1000);
  }
  if (at === null) {
    await ctx.db.patch(plan._id, { wakeJobId: undefined, wakeAt: undefined });
    return;
  }
  const job = await ctx.scheduler.runAt(at, wakeRef, { planId: plan._id, version: plan.version });
  await ctx.db.patch(plan._id, { wakeJobId: job, wakeAt: at });
}

/** Phase 4: when the lead hears about a missing EOD - 30 minutes after this TA's own
 *  planned finish, once (owner, Decision 1). Null once told. */
const leadAt = (plan: Doc<"auraDayPlans">) => (plan.leadTold ? null : dayStartOf(plan.date, plan.timeZone) + (plan.finishMin + LEAD_AFTER_MIN) * 60_000);

/** The day's checks for the EOD ready check, read from the stored checklist. */
async function dayChecks(ctx: MutationCtx, plan: Doc<"auraDayPlans">): Promise<{ label: string; done: boolean }[]> {
  const day = plan.workdayId ? await ctx.db.get(plan.workdayId) : null;
  if (!day) return [];
  const out: { label: string; done: boolean }[] = [];
  for (const wj of day.jobs) {
    const row = await ctx.db.query("taWorkdayChecklists").withIndex("by_workday_job", (q) => q.eq("workdayId", day._id).eq("jobId", wj.jobId)).first();
    const view = row?.view as WorkdayJobView | undefined;
    for (const c of checksForWorkType(wj.workType, view?.checks ?? [])) out.push({ label: c.label, done: c.status === "complete" || !!c.exception });
  }
  return out;
}

async function bell(ctx: MutationCtx, plan: Doc<"auraDayPlans">, title: string, body: string, jobId?: Id<"jobs">, taskKey?: string) {
  await ctx.db.insert("notifications", {
    userId: plan.userId,
    type: "aura_reminder",
    title,
    body,
    ...(jobId ? { jobId } : {}),
    ...(taskKey ? { taskKey } : {}),
    read: false,
    createdAt: new Date().toISOString(),
  });
}

export const wake = internalMutation({
  args: { planId: v.id("auraDayPlans"), version: v.number() },
  handler: async (ctx, args) => {
    const plan = await ctx.db.get(args.planId);
    // An older plan's wake-up, or a closed plan: nothing to say.
    if (!plan || plan.version !== args.version || plan.state === "closed") return;
    const now = Date.now();
    // Yesterday's plan says nothing today; it is closed with tomorrow's draft (phase 5).
    if (plan.date !== workdayDate(now)) return;

    if (plan.state === "draft") {
      const n = await nudgeAt(ctx, plan);
      if (n !== null && now >= n) {
        const text = "Your plan is not approved yet — approve it so I can keep you on time.";
        await bell(ctx, plan, "Approve today's plan", text);
        await ctx.db.patch(plan._id, { nudged: true, lastReminder: { at: now, text, moment: "approve" }, wakeJobId: undefined, wakeAt: undefined });
      }
      return;
    }

    const tasks = await tasksOf(ctx, plan._id);
    const { deliver, mark } = dueNow(tasks.map(remTask), dayStartOf(plan.date, plan.timeZone), now, plan.quietUntil);
    for (const t of tasks) {
      const ms = mark.get(t.key);
      if (ms?.length) await ctx.db.patch(t._id, { reminded: [...(t.reminded ?? []), ...ms.map((m) => `${t.key}:${m}`)] });
    }
    if (deliver) {
      const task = tasks.find((t) => t.key === deliver.key)!;
      // Before the EOD, the ready check: what is done and what is still open (section 9).
      const said = task.kind === "eod_email" && deliver.moment === "start" ? readyText(await dayChecks(ctx, plan)) : deliver.text;
      // Said to the TA by name (11 Dec 2026, owner: "Hi <name>, you should complete this").
      const first = ((await ctx.db.get(plan.userId))?.fullName ?? "").trim().split(/\s+/)[0];
      const text = first ? `Hi ${first}! ${said}` : said;
      await bell(ctx, plan, "AURA", text, task.jobId, task.key);
      await ctx.db.patch(plan._id, { lastReminder: { at: now, text, key: deliver.key, moment: deliver.moment } });
    }
    // The evening checks (6, 8, 9 PM the TA's time): one at a time, never with another
    // reminder in the same minute, quiet when nothing is open, respecting "quiet".
    const eve = eveningDue(dayStartOf(plan.date, plan.timeZone), now, plan.evening);
    if (eve.mark.length && !(eve.say !== null && (deliver || (plan.quietUntil && now < plan.quietUntil)))) {
      if (eve.say !== null) {
        const open = tasks.filter((t) => t.state === "planned" || t.state === "doing").map((t) => t.title);
        const eods = (await outstandingToday(ctx, plan.userId)).map((r) => r.title);
        const text = eveningText(eve.say, open, eods);
        if (text) {
          await bell(ctx, plan, "AURA", text);
          await ctx.db.patch(plan._id, { lastReminder: { at: now, text, moment: "evening" } });
        }
      }
      await ctx.db.patch(plan._id, { evening: [...(plan.evening ?? []), ...eve.mark] });
    }
    // After the planned finish, the lead hears once about any EOD still not sent.
    const lead = leadAt(plan);
    if (lead !== null && now >= lead) {
      for (const [leadId, msg] of leadDigestByLead(await outstandingToday(ctx, plan.userId))) await eodBell(ctx, leadId as Id<"users">, "eod_lead_digest", msg);
      await ctx.db.patch(plan._id, { leadTold: true });
    }
    await arm(ctx, plan._id);
  },
});
