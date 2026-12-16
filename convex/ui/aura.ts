"use node";
// convex/ui/aura.ts
//
// AURA on Today (E5 group 1, 19 Nov): the TA asks in words - plan my day, what
// first, my strategies, draft my EOD, anything about their positions - and Claude
// Haiku 5.5 answers from the TA's own desk (ui/desk:desk). It only advises:
// nothing is moved, sent or saved. Every call is a row in aiRuns, and the desk
// stops at AI_DAY_LIMIT_USD a Colombo day.
//
// 11 Dec 2026 (owner: "the chat says I can't", "it does not know I already have a plan"):
// one brain for the Today chat, the top-bar Ask and the pet. It now also reads the TA's
// saved plan, targets and today's checks itself (the top bar sends none), changes the
// approved plan (plain rules first, ui/planTalk, no model cost; else the model names ONE
// change, checked by checkChange and written by ui/plan:applyTalk), and saves tomorrow's
// draft. It still never moves a candidate or sends anything.
//
// The person comes from the Clerk sign-in, carried into the queries this action
// runs (ui/me:whoAmI, ui/desk:desk) - never from an argument.

import { v } from "convex/values";
import { action } from "../_generated/server";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { aiOn, getAuraClient } from "../lib/llm";
import { jsonIn } from "../lib/claudeFirst";
import { colomboDayStart } from "../../src/lib/calendar";
import { makeFunctionReference } from "convex/server";
import { checkChange, closeWish, dayStartOf, readChange, zoneName, type Change } from "./planRules";
import { AI_DAY_LIMIT_USD, cleanReply, costOf, stepKind, SYSTEM, trimHistory, userTurn, type DeskPosition, type PlanNow, type Reply } from "./auraRules";

const applyRef = makeFunctionReference<"mutation", { userId: Id<"users">; said: string; change: Change }, { ok: boolean; message: string }>("ui/plan:applyTalk");
const tomorrowRef = makeFunctionReference<"mutation", { userId: Id<"users">; tasks: { key: string; title: string; kind: string; jobId?: string; startMin: number; minutes: number; priority: string }[] }, { ok: boolean; message: string }>("ui/plan:saveTomorrow");
const talkRef = makeFunctionReference<"action", { text: string }, { ok: boolean; message: string; ask?: boolean; options?: string[] }>("ui/planTalk:change");
type PlanRead = { ok: true; plan: { date: string; state: "draft" | "approved" | "closed"; finishMin: number; timeZone: string | null; tasks: { key: string; title: string; startMin: number; minutes: number; state: string; kind: string }[] } | null } | { ok: false };
const say = (text: string): Answer => ({ ok: true, reply: { kind: "answer", say: text, rows: [], chips: [], warn: [] } });

type Answer = { ok: false; message: string } | { ok: true; reply: Reply };
const refused = (message: string): Answer => ({ ok: false, message });

// A chat answer must come back while the person waits; the backend runs only a
// few actions at once (the 6 Oct incident), so none may hang.
const TIMEOUT_MS = 20_000;

export const askToday = action({
  args: {
    text: v.string(),
    history: v.array(v.object({ role: v.union(v.literal("user"), v.literal("assistant")), text: v.string() })),
    // open: the position's checks still to finish today, as the rail shows them (30 Nov 2026,
    // owner: the plan was too thin - AURA never saw the checks). Advice only; nothing is saved.
    today: v.array(v.object({ jobId: v.string(), workType: v.string(), open: v.optional(v.array(v.string())) })),
  },
  handler: async (ctx, args): Promise<Answer> => {
    const text = args.text.trim().slice(0, 1000);
    if (!text) return refused("Type what you need.");
    const me = (await ctx.runQuery(api.ui.me.whoAmI, {})) as { ok: true; id: string; name?: string; timeZone?: string | null } | { ok: false; message: string };
    if (!me.ok) return refused(me.message);
    // The saved plan, read here so every door (Today, top bar, pet) knows it.
    const read = (await ctx.runQuery(api.ui.plan.today, {})) as PlanRead;
    const saved = read.ok ? read.plan : null;
    const now0 = Date.now();
    if (saved?.state === "approved") {
      // A plain change ("move LinkedIn to 3", "I'm done", "close my day") goes through the
      // plan's own rules - no model, no cost.
      const nowMin = Math.floor((now0 - dayStartOf(saved.date, saved.timeZone ?? undefined)) / 60_000);
      const rules = closeWish(text) || /^\s*keep working\s*$/i.test(text) ? true : readChange(text, saved.tasks.map((t) => ({ ...t, state: t.state as never })), nowMin) !== null;
      if (rules) {
        const done = await ctx.runAction(talkRef, { text });
        return { ok: true, reply: { kind: "answer", say: done.message, rows: [], chips: done.options ?? [], warn: [] } };
      }
    }
    if (!aiOn()) return refused("AURA's AI is not switched on yet. Ask your admin to add an AI key.");
    const desk = (await ctx.runQuery(api.ui.desk.desk, {})) as { ok: true; positions: DeskPosition[] } | { ok: false; message: string };
    if (!desk.ok) return refused(desk.message);

    const now = Date.now();
    const day = colomboDayStart(now);
    const spent = (await ctx.runQuery(internal.ui.auraLedger.spentToday, { day })) as number;
    if (spent >= AI_DAY_LIMIT_USD) return refused("AURA has used today's AI allowance for the desk. It is back tomorrow.");

    const ids = new Set(desk.positions.map((p) => p.id));
    // The top bar and the pet send no picks: read today's positions and open checks here.
    let picks = args.today;
    if (!picks.length) {
      const day = (await ctx.runQuery(api.ui.day.today, {})) as { ok: true; view: { active?: { jobs: { jobId: string; workType: string; checks?: { label: string; status?: string; exception?: unknown }[] }[] } | null } } | { ok: false };
      picks = (day.ok ? day.view.active?.jobs ?? [] : []).map((j) => ({
        jobId: j.jobId as string,
        workType: j.workType,
        open: (j.checks ?? []).filter((c) => c.status !== "complete" && !c.exception).map((c) => c.label),
      }));
    }
    const today = picks
      .filter((t) => ids.has(t.jobId))
      .slice(0, 10)
      .map((t) => ({ jobId: t.jobId, workType: t.workType, ...(t.open?.length ? { open: t.open.slice(0, 10).map((o) => o.slice(0, 200)) } : {}) }));
    const history = trimHistory(args.history);
    while (history[0]?.role === "assistant") history.shift();
    const clock = new Date(now).toLocaleString("en-US", { timeZone: zoneName(me.timeZone), weekday: "short", hour: "numeric", minute: "2-digit", hour12: true });

    const planNow: PlanNow = saved ? { state: saved.state, finishMin: saved.finishMin, tasks: saved.tasks.slice(0, 40) } : null;
    const userId = me.id as Id<"users">;
    const log = (inputTokens: number, outputTokens: number, ok: boolean, error?: string) =>
      ctx.runMutation(internal.ui.auraLedger.record, { userId, feature: "today", day, inputTokens, outputTokens, costUsd: costOf(inputTokens, outputTokens), ok, ...(error ? { error: error.slice(0, 300) } : {}) });

    // What the model's answer does: a change is written to the approved plan; tomorrow's
    // plan is saved as tomorrow's draft; a new plan for today over an approved one waits for
    // the TA's press; a day change adds or takes off a position.
    const act = async (reply: Reply): Promise<Answer> => {
      if (reply.kind === "change") {
        if (saved?.state !== "approved") return say(reply.say || "Approve today's plan first, then tell me what to change.");
        const open = saved.tasks.filter((t) => t.state === "planned" || t.state === "doing");
        const c = checkChange(reply.change, new Set(open.map((t) => t.key)));
        if (!c) return say("Which task, and what should change? For example “move the LinkedIn hunt to 3 PM”.");
        if ("ask" in c) return say(c.ask);
        const done = await ctx.runMutation(applyRef, { userId, said: text, change: c });
        return say(done.message);
      }
      if (reply.kind === "plan" && reply.day === "tomorrow") {
        const tasks = reply.steps.map((s, i) => ({ key: `t${i + 1}`, title: s.what.slice(0, 120), kind: stepKind(s.what), ...(s.where ? { jobId: s.where } : {}), startMin: s.start, minutes: s.minutes, priority: s.tone === "brand" ? "high" : "normal" }));
        const saved2 = await ctx.runMutation(tomorrowRef, { userId, tasks });
        if (!saved2.ok) return say(saved2.message);
        return {
          ok: true,
          reply: { kind: "answer", say: `${reply.headline} Saved as tomorrow's plan - approve it tomorrow after Start workday.`, rows: reply.steps.map((s) => ({ main: `${s.at} · ${s.what}`, ...(s.where ? { where: s.where } : {}) })).slice(0, 6), chips: [], warn: [] },
        };
      }
      // A fresh plan for today over an approved (or closed) one (16 Dec 2026, owner: a TA
      // picks up a new position mid-day and plans again). Nothing changes until the TA
      // presses "Use this plan" (ui/plan:replan): done tasks stay, the open ones are replaced.
      if (reply.kind === "plan" && saved && saved.state !== "draft") return { ok: true, reply: { ...reply, replace: true } };
      if (reply.kind === "day") return dayChange(reply);
      return { ok: true, reply };
    };

    // Add a position to today or take one off, through the same rules as the rail. The
    // real result is said in the chat - the reason when it is refused, never "you can't".
    const dayChange = async (reply: Extract<Reply, { kind: "day" }>): Promise<Answer> => {
      const pos = desk.positions.find((p) => p.id === reply.where);
      const name = pos ? `${pos.title}${pos.client ? ` (${pos.client})` : ""}` : "That position";
      const read = (await ctx.runQuery(api.ui.day.today, {})) as { ok: true; view: { active?: { id: string; jobs: { jobId: string }[] } | null } } | { ok: false; message: string };
      const day = read.ok ? read.view.active ?? null : null;
      const on = !!day?.jobs.some((j) => j.jobId === reply.where);
      const jobId = reply.where as Id<"jobs">;
      if (reply.op === "remove") {
        if (!day || !on) return say(`${name} is not on today's workday.`);
        const r = (await ctx.runMutation(api.ui.day.removePosition, { workdayId: day.id as Id<"taWorkdays">, jobId })) as { ok: boolean; message: string };
        return say(r.ok ? `Took ${name} off today.` : `${name} stays on today: ${r.message}`);
      }
      if (on) return say(`${name} is already on today's workday.`);
      const workType = reply.workType ?? "Follow-up";
      const r = (await (day
        ? ctx.runMutation(api.ui.day.addPosition, { workdayId: day.id as Id<"taWorkdays">, jobId, workType })
        : ctx.runMutation(api.ui.day.start, { jobId, workType }))) as { ok: boolean; message: string };
      if (!r.ok) return say(`${name} was not added: ${r.message}`);
      const next = saved && saved.state !== "draft" ? " Say “plan my day” and I'll fit it into your plan." : " Say “plan my day” when you're ready.";
      return say(`Added ${name} to today as ${workType}.${next}`);
    };

    try {
      const res = await getAuraClient(TIMEOUT_MS).chat.completions.create({
        model: "claude-haiku-5-5",
        max_tokens: 1500,
        response_format: { type: "json_object" },
        messages: [
          { role: "system", content: SYSTEM },
          ...history.map((t) => ({ role: t.role, content: t.text })),
          { role: "user", content: userTurn(desk.positions, today, clock, text, (me.name ?? "").trim().split(/\s+/)[0] ?? "", planNow) },
        ],
      });
      const used = res.usage ?? { prompt_tokens: 0, completion_tokens: 0 };
      const reply = cleanReply(jsonIn(res.choices[0]?.message?.content ?? ""), ids);
      await log(used.prompt_tokens ?? 0, used.completion_tokens ?? 0, !!reply, reply ? undefined : "no usable JSON");
      if (!reply) return refused("AURA could not put an answer together. Ask again in other words.");
      return await act(reply);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[ui/aura] today: ${message}`);
      await log(0, 0, false, message);
      return refused(/timeout|abort/i.test(message) ? "AURA took too long to answer. Try again." : "AURA could not answer just now. Try again.");
    }
  },
});
