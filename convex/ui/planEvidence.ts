// convex/ui/planEvidence.ts
//
// AURA's day plan, phase 4 (owner 19 Nov 2026, ta-system-ui docs/AURA-DAY-AGENT.md
// section 5): a task is done when the system shows it. Called from
// lib/dailyEmail.finalizeDailyEmail - the one place every accepted Midday and EOD
// passes, whichever screen sent it - so the plan's email task ticks itself and the pet
// says so. Never by the clock: a task whose time passed stays overdue, not done.
// Phase 5 (20 Nov): the EOD that ends the workday also closes the plan.

import type { MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { checkTicks, historyOf, ticksFor, type TaskState } from "./planRules";
import { arm, closePlan } from "./planRemind";

export async function tickFromEmail(ctx: MutationCtx, userId: Id<"users">, date: string, type: "midday" | "eod", jobId: Id<"jobs">, at: number): Promise<void> {
  const plan = await ctx.db.query("auraDayPlans").withIndex("by_user_date", (q) => q.eq("userId", userId).eq("date", date)).first();
  if (!plan || plan.state !== "approved") return;
  const tasks = await ctx.db.query("auraPlanTasks").withIndex("by_plan", (q) => q.eq("planId", plan._id)).take(100);
  const kind = type === "midday" ? "midday_email" : "eod_email";
  const keys = new Set(ticksFor(tasks.map((t) => ({ key: t.key, kind: t.kind, jobId: t.jobId as string | undefined, state: t.state as TaskState })), kind, jobId as string));
  if (keys.size) {
    const what = type === "midday" ? "Midday email sent" : "End-of-day email sent";
    for (const t of tasks)
      if (keys.has(t.key))
        await ctx.db.patch(t._id, { state: "done", doneBy: "system", doneAt: at, history: historyOf(t.history, { at, by: "system", what: `${what} — ticked off by AURA` }) });
    await ctx.db.patch(plan._id, { lastReminder: { at, text: `${what} — ticked it off.`, moment: "done" }, version: plan.version + 1, updatedAt: at });
    await arm(ctx, plan._id);
  }
  // The EOD that ends the workday closes the plan too: summary and carry-over (phase 5).
  if (type === "eod") {
    const day = plan.workdayId ? await ctx.db.get(plan.workdayId) : null;
    const fresh = await ctx.db.get(plan._id);
    if (day?.finishedAt && fresh?.state === "approved") await closePlan(ctx, fresh, "system", at);
  }
}

/** A plan task done by its check (3 Dec 2026, owner): when a position's stored checklist
 *  is rebuilt and a check is green, the open task on that position whose words name it
 *  ("Review 6 headhunting suggestions" -> Suggestions decided) is ticked by the system.
 *  Called from ta/workdays:recomputeChecklist. The TA can still untick it. */
export async function tickFromChecks(ctx: MutationCtx, userId: Id<"users">, date: string, jobId: Id<"jobs">, checks: { key: string; status?: string }[], at: number): Promise<void> {
  const complete = new Set(checks.filter((c) => c.status === "complete").map((c) => c.key.split(":")[0]));
  if (!complete.size) return;
  const plan = await ctx.db.query("auraDayPlans").withIndex("by_user_date", (q) => q.eq("userId", userId).eq("date", date)).first();
  if (!plan || plan.state !== "approved") return;
  const tasks = await ctx.db.query("auraPlanTasks").withIndex("by_plan", (q) => q.eq("planId", plan._id)).take(100);
  // A task the TA unticked by hand is theirs: never ticked again by a check.
  const mine = (t: (typeof tasks)[number]) => (t.history ?? []).some((h) => h.by === "ta" && h.what === "Unticked");
  const keys = new Set(checkTicks(tasks.filter((t) => !mine(t)).map((t) => ({ key: t.key, title: t.title, kind: t.kind, jobId: t.jobId as string | undefined, state: t.state as TaskState })), jobId as string, complete));
  if (!keys.size) return;
  let last = "";
  for (const t of tasks)
    if (keys.has(t.key)) {
      last = t.title;
      await ctx.db.patch(t._id, { state: "done", doneBy: "system", doneAt: at, history: historyOf(t.history, { at, by: "system", what: "Its check turned green — ticked off by AURA" }) });
    }
  await ctx.db.patch(plan._id, { lastReminder: { at, text: `“${last}” is done — its check is green. Ticked it off.`, moment: "done" }, version: plan.version + 1, updatedAt: at });
  await arm(ctx, plan._id);
}
