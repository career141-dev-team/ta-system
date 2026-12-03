"use node";
// convex/ui/masterAsk.ts
//
// AURA reads each Master Sheet chat message with Claude Haiku (DeepSeek when Haiku fails),
// in the light of the whole chat (3 Dec 2026, owner: "they need to get all from the chat,
// ask many questions, filter the previous results through the whole chat"). It returns what
// to show and one line back; the results come from the same door queries as before. It
// reads only. Every call is a row in aiRuns ("master"); the desk stops at AI_DAY_LIMIT_USD.

import { v } from "convex/values";
import { action } from "../_generated/server";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { anthropicOn, DEEPSEEK_MODEL, getAnthropicClient, getOpenRouterClient, openRouterKeyPresent } from "../lib/llm";
import { jsonIn } from "../lib/claudeFirst";
import { colomboDayStart } from "../../src/lib/calendar";
import { AI_DAY_LIMIT_USD, costOf } from "./auraRules";
import { cleanMaster, MASTER_SYSTEM, masterTurn, type MasterAsk } from "./masterAskRules";

type Answer = { ok: true; ask: MasterAsk; reply: string } | { ok: false; message: string };
const refused = (message: string): Answer => ({ ok: false, message });
const TIMEOUT_MS = 20_000;

type Hunted = { ok: true; total: number; lists: number; similar: number; outcomes: Record<string, number>; people: { name?: string; title?: string; company?: string; outcome: string; phone?: string; url?: string; candidateId?: string }[] } | { ok: false; message: string };

export const read = action({
  args: {
    text: v.string(),
    // The chat so far: what was said, and what the screen showed for it (state as JSON).
    history: v.array(v.object({ said: v.string(), state: v.optional(v.string()) })),
  },
  handler: async (ctx, args): Promise<Answer> => {
    const text = args.text.trim().slice(0, 500);
    if (!text) return refused("Type a question.");
    const me = (await ctx.runQuery(api.ui.me.whoAmI, {})) as { ok: true; id: string } | { ok: false; message: string };
    if (!me.ok) return refused(me.message);
    if (!anthropicOn() && !openRouterKeyPresent()) return refused("AURA's AI is not switched on.");
    const now = Date.now();
    const day = colomboDayStart(now);
    const spent = (await ctx.runQuery(internal.ui.auraLedger.spentToday, { day })) as number;
    if (spent >= AI_DAY_LIMIT_USD) return refused("AURA has used today's AI allowance for the desk.");

    const history = args.history.slice(-12).map((t) => {
      let state: MasterAsk | undefined;
      try {
        state = t.state ? (JSON.parse(t.state) as MasterAsk) : undefined;
      } catch {
        state = undefined;
      }
      return { said: t.said.slice(0, 500), state };
    });
    const last = [...history].reverse().find((t) => t.state?.kind === "lists")?.state;

    // What the last search shows, read again now: the model answers questions from these
    // numbers and never from memory.
    let facts: string | undefined;
    if (last?.kind === "lists") {
      const got = (await ctx.runQuery(api.ui.masterSheet.hunted, { q: last.q, year: last.year, outcome: last.outcome, has: last.has, where: last.where, page: 1 })) as Hunted;
      if (got.ok)
        facts = [
          `Search "${last.q}"${last.year ? ` in ${last.year}` : ""}: ${got.total} people shown from ${got.lists} lists (${got.similar} of them similar positions).`,
          `What happened, for everyone in this search: ${Object.entries(got.outcomes).map(([k, n]) => `${k} ${n}`).join(", ")}.`,
          `First people shown: ${got.people.slice(0, 12).map((p) => `${p.name ?? "?"} (${[p.title, p.company].filter(Boolean).join(", ") || "no title"}; ${p.outcome}${p.phone ? "; phone" : ""}${p.url ? "; LinkedIn" : ""}${p.candidateId ? "; CV" : ""})`).join("; ")}.`,
        ].join("\n");
    }

    const userId = me.id as Id<"users">;
    const log = (i: number, o: number, ok: boolean, error?: string) =>
      ctx.runMutation(internal.ui.auraLedger.record, { userId, feature: "master", day, inputTokens: i, outputTokens: o, costUsd: costOf(i, o), ok, ...(error ? { error: error.slice(0, 300) } : {}) });
    const messages = [
      { role: "system" as const, content: MASTER_SYSTEM },
      { role: "user" as const, content: masterTurn(history, text, facts) },
    ];
    // Claude Haiku first, OpenRouter DeepSeek when it fails (owner rule, 28 Nov 2026).
    const call = (anthropic: boolean) =>
      (anthropic ? getAnthropicClient(TIMEOUT_MS) : getOpenRouterClient(TIMEOUT_MS)).chat.completions.create({
        model: anthropic ? "claude-haiku-5-5" : DEEPSEEK_MODEL,
        max_tokens: 400,
        response_format: { type: "json_object" },
        messages,
      });
    try {
      let res;
      try {
        if (!anthropicOn()) throw new Error("no Anthropic key");
        res = await call(true);
      } catch (first) {
        if (!openRouterKeyPresent()) throw first;
        console.warn(`[ui/masterAsk] Haiku failed, trying DeepSeek: ${first instanceof Error ? first.message : String(first)}`);
        res = await call(false);
      }
      const used = res.usage ?? { prompt_tokens: 0, completion_tokens: 0 };
      const got = cleanMaster(jsonIn(res.choices[0]?.message?.content ?? ""), last);
      await log(used.prompt_tokens ?? 0, used.completion_tokens ?? 0, !!got, got ? undefined : "no usable JSON");
      return got ? { ok: true, ...got } : refused("AURA could not read that.");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[ui/masterAsk] read: ${message}`);
      await log(0, 0, false, message);
      return refused("AURA could not read that just now.");
    }
  },
});
