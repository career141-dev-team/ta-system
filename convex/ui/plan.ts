// convex/ui/plan.ts
//
// AURA's day plan, phase 1 (owner 19 Nov 2026; ta-system-ui docs/AURA-DAY-AGENT.md):
// the signed-in TA's plan for today - drafted with AURA, approved by the TA (only
// after Start workday, owner's Decision 2), ticked task by task, closed at the end
// with what is open carried. Only the TA's own plan is read or changed here; the
// lead's read-only view comes in phase 5. Reminders (phase 2) start from `approvedAt`.

import { v } from "convex/values";
import { internalMutation, mutation, query, type MutationCtx, type QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { workdayDate } from "../../src/lib/workday";
import { mapUser } from "../../src/data/convex/map";
import { isDeskWideUser } from "../ta/guard";
import { NotSignedIn, uiUser } from "./me";
import { applyChange, dayStartOf, DEFAULT_FINISH, draftRefusal, type DraftTask, historyOf, planTally, preview, replanTasks, taskMoveRefusal, withDayEmails, type Change, type TaskState } from "./planRules";
import { arm, closePlan } from "./planRemind";

type Refused = { ok: false; message: string };
const refused = (message: string): Refused => ({ ok: false, message });

async function who(ctx: QueryCtx | MutationCtx, viewAs?: string): Promise<Refused | { ok: true; user: Doc<"users"> }> {
  try {
    return { ok: true, user: await uiUser(ctx, viewAs) };
  } catch (error) {
    return refused(error instanceof NotSignedIn ? error.message : "Could not check who you are.");
  }
}

const planOf = (ctx: QueryCtx | MutationCtx, userId: Id<"users">, date: string) =>
  ctx.db.query("auraDayPlans").withIndex("by_user_date", (q) => q.eq("userId", userId).eq("date", date)).first();
const tasksOf = async (ctx: QueryCtx | MutationCtx, planId: Id<"auraDayPlans">) =>
  (await ctx.db.query("auraPlanTasks").withIndex("by_plan", (q) => q.eq("planId", planId)).take(100)).sort((a, b) => a.order - b.order);

const talkTasks = (rows: Doc<"auraPlanTasks">[]) =>
  rows.map((t) => ({ key: t.key, title: t.title, startMin: t.startMin, minutes: t.minutes, state: t.state as TaskState, kind: t.kind }));
/** Minutes after midnight in the plan's own zone (the TA's, 3 Dec 2026). */
const minuteOf = (plan: Pick<Doc<"auraDayPlans">, "date" | "timeZone">, now: number) => Math.floor((now - dayStartOf(plan.date, plan.timeZone)) / 60_000);

const shape = (plan: Doc<"auraDayPlans">, tasks: Doc<"auraPlanTasks">[]) => ({
  id: plan._id as string,
  date: plan.date,
  state: plan.state,
  finishMin: plan.finishMin,
  timeZone: plan.timeZone ?? null,
  approvedAt: plan.approvedAt ?? null,
  version: plan.version,
  quietUntil: plan.quietUntil ?? null,
  lastReminder: plan.lastReminder ?? null,
  summary: plan.summary ?? null,
  canUndo: plan.state === "approved" && !!plan.undo,
  // The suggested update in words; empty = nothing waiting.
  pending: plan.state === "approved" && plan.pending?.length
    ? preview(talkTasks(tasks), plan.pending.map((p) => p.change as Change), plan.finishMin, minuteOf(plan, Date.now())).lines
    : [],
  tally: planTally(tasks),
  tasks: tasks.map((t) => ({
    key: t.key,
    title: t.title,
    detail: t.detail ?? null,
    kind: t.kind,
    jobId: (t.jobId as string | undefined) ?? null,
    startMin: t.startMin,
    minutes: t.minutes,
    priority: t.priority,
    dependsOn: t.dependsOn ?? null,
    state: t.state,
    doneBy: t.doneBy ?? null,
    reason: t.reason ?? null,
    snoozedUntil: t.snoozedUntil ?? null,
  })),
});

/** What the last earlier plan left open - carried, or still open on a plan nobody
 *  closed - offered first in today's draft (phase 5). Midday and EOD are not carried:
 *  every plan gets its own (phase 4). */
async function carriedFrom(ctx: QueryCtx | MutationCtx, userId: Id<"users">, date: string) {
  const last = await ctx.db.query("auraDayPlans").withIndex("by_user_date", (q) => q.eq("userId", userId).lt("date", date)).order("desc").first();
  if (!last || last.state === "draft") return { from: null, tasks: [] };
  const open = (await tasksOf(ctx, last._id)).filter((t) => (t.state === "carried" || t.state === "planned" || t.state === "doing") && t.kind !== "midday_email" && t.kind !== "eod_email");
  return {
    from: last.date,
    tasks: open.slice(0, 20).map((t) => ({ key: t.key, title: t.title, detail: t.detail ?? null, kind: t.kind, jobId: (t.jobId as string | undefined) ?? null, minutes: t.minutes, priority: t.priority })),
  };
}

/** Today's plan, or null when there is none yet. */
export const today = query({
  args: { as: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const w = await who(ctx, args.as);
    if (!w.ok) return w;
    const date = workdayDate(Date.now());
    const plan = await planOf(ctx, w.user._id, date);
    return { ok: true as const, plan: plan ? shape(plan, await tasksOf(ctx, plan._id)) : null, carried: await carriedFrom(ctx, w.user._id, date) };
  },
});

const draftTask = v.object({
  key: v.string(),
  title: v.string(),
  detail: v.optional(v.string()),
  kind: v.string(),
  jobId: v.optional(v.string()),
  startMin: v.number(),
  minutes: v.number(),
  priority: v.string(),
  dependsOn: v.optional(v.string()),
});

/** Write (or replace) the draft for `date`: today's from the chat card, or tomorrow's
 *  when the TA asks AURA to plan tomorrow (11 Dec 2026, owner). */
async function writeDraft(ctx: MutationCtx, user: Doc<"users">, date: string, input: DraftTask[], finishMin: number, now: number): Promise<Refused | { ok: true; message: string }> {
  const me = user._id;
  const mine = await ctx.db.query("jobAssignments").withIndex("by_userId_isActive", (q) => q.eq("userId", me).eq("isActive", true)).take(100);
  const why = draftRefusal(input, finishMin, new Set(mine.map((a) => a.jobId as string)));
  if (why) return refused(why);
  // Every plan carries the Midday and the EOD, the EOD just before the finish (phase 4).
  const tasks = withDayEmails(input, finishMin);

  // A plan from an earlier day nobody closed is closed now, carrying its open work (phase 5).
  // Never today's own plan when the draft is for tomorrow.
  const today = workdayDate(now);
  for (const old of await ctx.db.query("auraDayPlans").withIndex("by_user_date", (q) => q.eq("userId", me).lt("date", today)).order("desc").take(3))
    if (old.state === "approved") await closePlan(ctx, old, "system", now);

  let plan = await planOf(ctx, me, date);
  if (plan && plan.state !== "draft") return refused(plan.state === "approved" ? "That plan is already approved. Change it by asking AURA." : "That plan is closed.");
  if (plan) {
    // A draft is replaced whole: its tasks were never approved, so nothing is lost.
    for (const t of await tasksOf(ctx, plan._id)) await ctx.db.delete(t._id);
    await ctx.db.patch(plan._id, { finishMin, version: plan.version + 1, updatedAt: now, ...(user.timeZone ? { timeZone: user.timeZone } : {}) });
  } else {
    const id = await ctx.db.insert("auraDayPlans", { userId: me, date, state: "draft", finishMin, version: 1, createdAt: now, updatedAt: now, ...(user.timeZone ? { timeZone: user.timeZone } : {}) });
    plan = (await ctx.db.get(id))!;
  }
  for (const [i, t] of tasks.entries()) {
    await ctx.db.insert("auraPlanTasks", {
      planId: plan._id,
      userId: me,
      key: t.key,
      order: i,
      title: t.title.trim(),
      detail: t.detail?.trim() || undefined,
      kind: t.kind,
      jobId: (t.jobId as Id<"jobs"> | undefined) || undefined,
      startMin: t.startMin,
      minutes: t.minutes,
      priority: t.priority,
      dependsOn: t.dependsOn,
      state: "planned",
      history: [{ at: now, by: "ta", what: "Planned with AURA" }],
    });
  }
  if (date === today) await arm(ctx, plan._id);
  return { ok: true as const, message: "Draft saved." };
}

/** Save (or replace) today's draft. Refused once the plan is approved or closed. */
export const saveDraft = mutation({
  args: { tasks: v.array(draftTask), finishMin: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const w = await who(ctx);
    if (!w.ok) return w;
    const now = Date.now();
    return writeDraft(ctx, w.user, workdayDate(now), args.tasks, args.finishMin ?? DEFAULT_FINISH, now);
  },
});

/** Tomorrow's draft, written by AURA when the TA asks it to plan tomorrow (ui/aura). The
 *  TA approves it tomorrow after Start workday, like any draft. Internal: only ui/aura
 *  calls it, with the signed-in person's own id. */
export const saveTomorrow = internalMutation({
  args: { userId: v.id("users"), tasks: v.array(draftTask), finishMin: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const user = await ctx.db.get(args.userId);
    if (!user) return refused("Could not check who you are.");
    const now = Date.now();
    return writeDraft(ctx, user, workdayDate(now + 86_400_000), args.tasks, args.finishMin ?? DEFAULT_FINISH, now);
  },
});

/** Plan the rest of today again over an approved or closed plan (16 Dec 2026, owner: a
 *  TA picks up a position mid-day, plans again and works on). Pressing "Use this plan" is
 *  the approval: done, skipped and carried tasks stay; the open ones are replaced by the
 *  new plan; the plan is approved and its reminders re-armed. Needs today's workday open. */
export const replan = mutation({
  args: { tasks: v.array(draftTask), finishMin: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const w = await who(ctx);
    if (!w.ok) return w;
    const now = Date.now();
    const date = workdayDate(now);
    const plan = await planOf(ctx, w.user._id, date);
    if (!plan || plan.state === "draft") return refused("There is no approved plan to replace yet. Approve this one instead.");
    const day = await ctx.db.query("taWorkdays").withIndex("by_user_date", (q) => q.eq("userId", w.user._id).eq("date", date)).first();
    if (!day || (day.finishedAt !== undefined && day.closureReason !== "eod")) return refused("Start today's workday first, then use this plan.");
    const finishMin = args.finishMin ?? plan.finishMin;
    const mine = await ctx.db.query("jobAssignments").withIndex("by_userId_isActive", (q) => q.eq("userId", w.user._id).eq("isActive", true)).take(100);
    const why = draftRefusal(args.tasks, finishMin, new Set(mine.map((a) => a.jobId as string)));
    if (why) return refused(why);
    const old = await tasksOf(ctx, plan._id);
    const kept = old.filter((t) => t.state !== "planned" && t.state !== "doing");
    const fresh = replanTasks(kept, args.tasks, finishMin);
    if (!fresh.length) return refused("The new plan has nothing left to do today.");
    for (const t of old) if (t.state === "planned" || t.state === "doing") await ctx.db.delete(t._id);
    const all = [...kept.map((t) => ({ id: t._id, startMin: t.startMin })), ...fresh.map((t) => ({ id: null, startMin: t.startMin, t }))].sort((a, b) => a.startMin - b.startMin);
    for (const [i, row] of all.entries()) {
      if (row.id) {
        await ctx.db.patch(row.id, { order: i });
        continue;
      }
      const t = (row as { t: (typeof fresh)[number] }).t;
      await ctx.db.insert("auraPlanTasks", {
        planId: plan._id,
        userId: w.user._id,
        key: t.key,
        order: i,
        title: t.title.trim(),
        detail: t.detail?.trim() || undefined,
        kind: t.kind,
        jobId: (t.jobId as Id<"jobs"> | undefined) || undefined,
        startMin: t.startMin,
        minutes: t.minutes,
        priority: t.priority,
        dependsOn: t.dependsOn,
        state: "planned",
        history: [{ at: now, by: "ta", what: "Re-planned with AURA" }],
      });
    }
    await ctx.db.patch(plan._id, {
      state: "approved",
      finishMin,
      approvedAt: plan.approvedAt ?? now,
      workdayId: day._id,
      version: plan.version + 1,
      updatedAt: now,
      pending: undefined,
      undo: undefined,
      summary: undefined,
      closedAt: undefined,
    });
    await arm(ctx, plan._id);
    return { ok: true as const, message: `Plan updated for the rest of today: ${fresh.length} task${fresh.length === 1 ? "" : "s"}${kept.length ? `, ${kept.filter((t) => t.state === "done").length} done kept` : ""}.` };
  },
});

/** Approve today's draft. Only after Start workday (owner, Decision 2). */
export const approve = mutation({
  args: {},
  handler: async (ctx) => {
    const w = await who(ctx);
    if (!w.ok) return w;
    const now = Date.now();
    const date = workdayDate(now);
    const plan = await planOf(ctx, w.user._id, date);
    if (!plan) return refused("There is no plan to approve yet. Plan your day with AURA first.");
    if (plan.state !== "draft") return refused(plan.state === "approved" ? "Today's plan is already approved." : "Today's plan is closed.");
    const day = await ctx.db.query("taWorkdays").withIndex("by_user_date", (q) => q.eq("userId", w.user._id).eq("date", date)).first();
    if (!day || day.finishedAt) return refused("Start your workday first, then approve the plan.");
    const tasks = await tasksOf(ctx, plan._id);
    if (!tasks.length) return refused("The plan has no tasks yet.");
    await ctx.db.patch(plan._id, { state: "approved", approvedAt: now, workdayId: day._id, version: plan.version + 1, updatedAt: now });
    await arm(ctx, plan._id);
    return { ok: true as const, message: "Plan approved. AURA will keep you on it." };
  },
});

/** Tick, start, undo, skip (with a reason) or bring back one task. */
export const setTask = mutation({
  args: { key: v.string(), state: v.union(v.literal("planned"), v.literal("doing"), v.literal("done"), v.literal("skipped")), reason: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const w = await who(ctx);
    if (!w.ok) return w;
    const now = Date.now();
    const plan = await planOf(ctx, w.user._id, workdayDate(now));
    if (!plan) return refused("There is no plan for today.");
    const task = (await tasksOf(ctx, plan._id)).find((t) => t.key === args.key);
    if (!task) return refused("That task is not in today's plan. Reload the page.");
    const reason = args.reason?.trim().slice(0, 300);
    const why = taskMoveRefusal(task.state as TaskState, args.state, plan.state, reason);
    if (why) return refused(why);
    // "Unticked" marks the TA taking a tick back: a green check never ticks that task again (planEvidence).
    const words = args.state === "planned" && task.state === "done" ? "Unticked" : { planned: "Back to planned", doing: "Started", done: "Done", skipped: `Skipped: ${reason}` }[args.state];
    await ctx.db.patch(task._id, {
      state: args.state,
      doneBy: args.state === "done" ? "ta" : undefined,
      doneAt: args.state === "done" ? now : undefined,
      reason: args.state === "skipped" ? reason : undefined,
      history: historyOf(task.history, { at: now, by: "ta", what: words }),
    });
    const undo = {
      tasks: [{ key: task.key, existed: true, startMin: task.startMin, minutes: task.minutes, state: task.state, ...(task.reason ? { reason: task.reason } : {}) }],
      finishMin: plan.finishMin,
      said: `${task.title}: ${words}`,
      at: now,
    };
    await ctx.db.patch(plan._id, { undo, version: plan.version + 1, updatedAt: now });
    await arm(ctx, plan._id);
    return { ok: true as const, message: args.state === "done" ? `“${task.title}” done.` : "Saved." };
  },
});

/** Close today's plan: every open task is carried to tomorrow, nothing is marked done. */
export const close = mutation({
  args: {},
  handler: async (ctx) => {
    const w = await who(ctx);
    if (!w.ok) return w;
    const now = Date.now();
    const plan = await planOf(ctx, w.user._id, workdayDate(now));
    if (!plan) return refused("There is no plan for today.");
    if (plan.state !== "approved") return refused(plan.state === "closed" ? "Today's plan is already closed." : "Approve the plan before closing it.");
    const { summary } = await closePlan(ctx, plan, "ta", now);
    return { ok: true as const, message: `Plan closed. ${summary}` };
  },
});

/** "Stop reminding me for N minutes": one task (its key) or the whole plan. The task
 *  itself is not touched - only its reminders wait (docs/AURA-DAY-AGENT.md section 7). */
export const snooze = mutation({
  args: { key: v.optional(v.string()), minutes: v.number() },
  handler: async (ctx, args) => {
    const w = await who(ctx);
    if (!w.ok) return w;
    if (!Number.isInteger(args.minutes) || args.minutes < 5 || args.minutes > 240) return refused("Snooze for 5 minutes to 4 hours.");
    const now = Date.now();
    const plan = await planOf(ctx, w.user._id, workdayDate(now));
    if (!plan || plan.state !== "approved") return refused("There is no approved plan to quiet.");
    const until = now + args.minutes * 60_000;
    if (args.key) {
      const task = (await tasksOf(ctx, plan._id)).find((t) => t.key === args.key);
      if (!task) return refused("That task is not in today's plan. Reload the page.");
      await ctx.db.patch(task._id, { snoozedUntil: until, history: historyOf(task.history, { at: now, by: "ta", what: `Reminders paused for ${args.minutes} min` }) });
    } else await ctx.db.patch(plan._id, { quietUntil: until });
    await ctx.db.patch(plan._id, { version: plan.version + 1, updatedAt: now });
    await arm(ctx, plan._id);
    return { ok: true as const, message: `No reminders${args.key ? " for that task" : ""} for ${args.minutes} minutes.` };
  },
});

/** One change written to the approved plan: the times worked out by applyChange, each
 *  touched task given a history line with the words behind it, moved tasks' reminders
 *  re-armed (docs/AURA-DAY-AGENT.md section 7). */
async function writeChange(ctx: MutationCtx, plan: Doc<"auraDayPlans">, change: Change, words: string, now: number, batch?: Snap[]) {
  const userId = plan.userId;
  const rows = await tasksOf(ctx, plan._id);
  const nowMin = minuteOf(plan, now);
  const result = applyChange(
    rows.map((t) => ({ key: t.key, title: t.title, startMin: t.startMin, minutes: t.minutes, state: t.state as TaskState, kind: t.kind })),
    change,
    plan.finishMin,
    nowMin,
  );
  if ("refused" in result) return refused(result.refused);
  const said = words;
  // What the tasks were before, for Undo (one step; an approved batch undoes as one).
  const snap: Snap[] = batch ?? [];
  for (const key of result.changed) {
    if (snap.some((x) => x.key === key)) continue;
    const row = rows.find((t) => t.key === key);
    snap.push(row ? { key, existed: true, startMin: row.startMin, minutes: row.minutes, state: row.state, reason: row.reason } : { key, existed: false, startMin: 0, minutes: 0, state: "planned" });
  }

  if (change.op === "snooze" && change.all) await ctx.db.patch(plan._id, { quietUntil: now + (change.minutes ?? 30) * 60_000 });
  for (const key of result.changed) {
    const next = result.tasks.find((t) => t.key === key)!;
    const row = rows.find((t) => t.key === key);
    if (!row) {
      await ctx.db.insert("auraPlanTasks", {
        planId: plan._id,
        userId,
        key,
        order: rows.length,
        title: next.title,
        kind: "other",
        startMin: next.startMin,
        minutes: next.minutes,
        priority: "normal",
        state: "planned",
        history: [{ at: now, by: "ta", what: `Added. ${said}` }],
      });
      continue;
    }
    const moved = next.startMin !== row.startMin || next.minutes !== row.minutes;
    const what = moved ? `${hmOf(row.startMin)}–${hmOf(row.startMin + row.minutes)} → ${hmOf(next.startMin)}–${hmOf(next.startMin + next.minutes)}` : next.state !== row.state ? `${row.state} → ${next.state}` : "Reminders paused";
    await ctx.db.patch(row._id, {
      startMin: next.startMin,
      minutes: next.minutes,
      state: next.state,
      ...(next.state === "done" ? { doneBy: "ta" as const, doneAt: now } : {}),
      ...(next.state === "skipped" || next.state === "carried" ? { reason: next.reason } : {}),
      ...(next.snoozeMin ? { snoozedUntil: now + next.snoozeMin * 60_000 } : {}),
      // A task at a new time gets its reminders again, at the new times.
      ...(moved ? { reminded: [] } : {}),
      history: historyOf(row.history, { at: now, by: "ta", what: `${what}. ${said}` }),
    });
  }
  // A new finish means a new time for the lead to hear about a missing EOD (phase 4).
  const newFinish = result.finishMin !== plan.finishMin ? { leadTold: undefined } : {};
  const undo = { tasks: snap, finishMin: plan.finishMin, said: words, at: now };
  await ctx.db.patch(plan._id, { finishMin: result.finishMin, ...newFinish, undo, version: plan.version + 1, updatedAt: now });
  await arm(ctx, plan._id);
  return { ok: true as const, message: [result.say, ...result.clashes].join(" ") };
}

type Snap = { key: string; existed: boolean; startMin: number; minutes: number; state: string; reason?: string };
/** Undo the last change written to the plan: each task it touched back as it was (an
 *  added task is skipped - nothing is ever deleted), and the finish. */
async function undoLast(ctx: MutationCtx, plan: Doc<"auraDayPlans">, now: number) {
  const undo = plan.undo;
  if (!undo) return refused("There is nothing to undo.");
  const rows = await tasksOf(ctx, plan._id);
  for (const s of undo.tasks as Snap[]) {
    const row = rows.find((t) => t.key === s.key);
    if (!row) continue;
    const back = s.existed
      ? { startMin: s.startMin, minutes: s.minutes, state: s.state as TaskState, reason: s.reason, ...(s.state === "done" ? {} : { doneBy: undefined, doneAt: undefined }) }
      : { state: "skipped" as const, reason: "Undone" };
    await ctx.db.patch(row._id, { ...back, reminded: [], history: historyOf(row.history, { at: now, by: "ta", what: "Undone" }) });
  }
  await ctx.db.patch(plan._id, { finishMin: undo.finishMin, undo: undefined, version: plan.version + 1, updatedAt: now });
  await arm(ctx, plan._id);
  return { ok: true as const, message: `Undone: ${undo.said.replace(/^Chat: /, "")}` };
}

/** One change read from the TA's words (ui/planTalk). Ticking and quieting happen at
 *  once; anything that re-plans the day is kept as a suggestion until the TA approves
 *  it (1 Dec 2026, meeting 1.3). Internal: only ui/planTalk calls it, with the
 *  signed-in person's own id. */
export const applyTalk = internalMutation({
  args: {
    userId: v.id("users"),
    said: v.string(),
    change: v.object({
      op: v.union(v.literal("extend"), v.literal("move"), v.literal("set_end"), v.literal("snooze"), v.literal("shift_pending"), v.literal("add"), v.literal("skip"), v.literal("set_finish"), v.literal("done"), v.literal("swap"), v.literal("tomorrow"), v.literal("undo")),
      with: v.optional(v.string()),
      key: v.optional(v.string()),
      minutes: v.optional(v.number()),
      atMin: v.optional(v.number()),
      title: v.optional(v.string()),
      reason: v.optional(v.string()),
      all: v.optional(v.boolean()),
    }),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const plan = await planOf(ctx, args.userId, workdayDate(now));
    if (!plan || plan.state !== "approved") return refused(plan?.state === "closed" ? "Today's plan is closed." : "Approve today's plan first, then I can change it.");
    const change = args.change as Change;
    const said = `Chat: “${args.said.trim().slice(0, 120)}”`;
    if (change.op === "undo") {
      // A suggestion still waiting is taken back first; else the last change written.
      if (plan.pending?.length) {
        const left = plan.pending.slice(0, -1);
        await ctx.db.patch(plan._id, { pending: left.length ? left : undefined, updatedAt: now });
        return { ok: true as const, message: "Took back the last suggested change." };
      }
      return undoLast(ctx, plan, now);
    }
    // Every change the TA asks for in words is done at once (11 Dec 2026, owner: "move my
    // timeline to this time" must just happen); Undo takes it back. Only changes AURA
    // suggests by itself (a new Scoop) still wait under Suggested update.
    return writeChange(ctx, plan, change, said, now);
  },
});

/** The TA approves the suggested update: each change is written in order. One that no
 *  longer fits (its task was finished) is left out; finished work is never changed. */
export const approveChanges = mutation({
  args: {},
  handler: async (ctx) => {
    const w = await who(ctx);
    if (!w.ok) return w;
    const now = Date.now();
    let plan = await planOf(ctx, w.user._id, workdayDate(now));
    if (!plan || plan.state !== "approved" || !plan.pending?.length) return refused("There is no suggested update to approve.");
    const waiting = plan.pending;
    await ctx.db.patch(plan._id, { pending: undefined });
    let left = 0;
    // One undo for the whole update: every task it touched, as it was before.
    const batch: Snap[] = [];
    const startFinish = plan.finishMin;
    for (const item of waiting) {
      plan = (await ctx.db.get(plan._id))!;
      if (!(await writeChange(ctx, plan, item.change as Change, item.said, now, batch)).ok) left++;
    }
    const after = (await ctx.db.get(plan._id))!;
    if (after.undo) await ctx.db.patch(after._id, { undo: { ...after.undo, finishMin: startFinish, said: "the suggested update" } });
    return { ok: true as const, message: left ? `Plan updated. ${left} change${left === 1 ? "" : "s"} no longer fitted.` : "Plan updated." };
  },
});

/** Undo the last change (the button under the plan's chat box). */
export const undo = mutation({
  args: {},
  handler: async (ctx) => {
    const w = await who(ctx);
    if (!w.ok) return w;
    const now = Date.now();
    const plan = await planOf(ctx, w.user._id, workdayDate(now));
    if (!plan || plan.state !== "approved") return refused("There is no approved plan to undo.");
    return undoLast(ctx, plan, now);
  },
});

/** The TA keeps the approved plan as it is. */
export const keepPlan = mutation({
  args: {},
  handler: async (ctx) => {
    const w = await who(ctx);
    if (!w.ok) return w;
    const plan = await planOf(ctx, w.user._id, workdayDate(Date.now()));
    if (!plan?.pending?.length) return refused("There is no suggested update to drop.");
    await ctx.db.patch(plan._id, { pending: undefined, updatedAt: Date.now() });
    return { ok: true as const, message: "Your approved plan stays as it was." };
  },
});

/** A new Scoop (ta/scoopUpload:fileScoop): suggest time to review it, in what is left
 *  of the day. The approved plan is not touched until the TA approves. */
export const suggestScoop = internalMutation({
  args: { userId: v.id("users"), jobId: v.id("jobs"), jobTitle: v.string() },
  handler: async (ctx, args) => {
    const now = Date.now();
    const plan = await planOf(ctx, args.userId, workdayDate(now));
    if (!plan || plan.state !== "approved") return;
    const key = `scoop:${args.jobId}`;
    const title = `Review new Scoops: ${args.jobTitle}`.slice(0, 120);
    const waiting = plan.pending ?? [];
    const open = (await tasksOf(ctx, plan._id)).some((t) => t.title === title && (t.state === "planned" || t.state === "doing"));
    const left = plan.finishMin - minuteOf(plan, now);
    if (open || left < 5 || waiting.length >= 20 || waiting.some((w) => w.key === key)) return;
    const change: Change = { op: "add", title, minutes: Math.min(30, left) };
    await ctx.db.patch(plan._id, { pending: [...waiting, { change, said: "New Scoop received", at: now, key }], updatedAt: now });
  },
});

const hmOf = (min: number) => `${Math.floor(min / 60)}:${String(min % 60).padStart(2, "0")}`;

/** Phase 5, the lead's read-only view (owner's Decision 4): every TA's plan for today -
 *  approved or not, done of all, what is late, what is next, the summary once closed.
 *  Desk-wide people only; nobody changes a plan here. Bounded: 40 TAs, 100 tasks each. */
export const team = query({
  args: {},
  handler: async (ctx) => {
    const w = await who(ctx);
    if (!w.ok) return w;
    if (!isDeskWideUser(w.user)) return refused("Only a TA Lead, Director, Ops or an admin sees the team's plans.");
    const now = Date.now();
    const date = workdayDate(now);
    const nowMin = Math.floor((now - dayStartOf(date)) / 60_000);
    const people = (await ctx.db.query("users").take(400)).filter((u) => u.isActive && ["ta", "ta_support"].includes(mapUser(u as never).role)).slice(0, 40);
    const rows = await Promise.all(
      people.map(async (u) => {
        const plan = await planOf(ctx, u._id, date);
        if (!plan) return { name: u.fullName, state: "none" as const };
        const tasks = await tasksOf(ctx, plan._id);
        const open = tasks.filter((t) => t.state === "planned" || t.state === "doing");
        const next = open.sort((a, b) => a.startMin - b.startMin)[0];
        return {
          name: u.fullName,
          state: plan.state,
          finishMin: plan.finishMin,
          tally: planTally(tasks),
          late: open.filter((t) => t.startMin + t.minutes < minuteOf(plan, now)).map((t) => t.title).slice(0, 5),
          next: next ? { title: next.title, startMin: next.startMin } : null,
          summary: plan.summary ?? null,
        };
      }),
    );
    return { ok: true as const, nowMin, team: rows };
  },
});
