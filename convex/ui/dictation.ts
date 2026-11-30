"use node";
// convex/ui/dictation.ts
//
// One Haiku call behind every mic button in the new UI, after the person presses
// stop: punctuation, capitals and grammar (rules in dictationRules.ts). The text
// is not saved. Signed in first; every call is a row in aiRuns ("dictation") and
// shares the desk's daily AI allowance. A refusal leaves the words as they were.

import { v } from "convex/values";
import { action } from "../_generated/server";
import { api, internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { anthropicOn, getAnthropicClient } from "../lib/llm";
import { jsonIn } from "../lib/claudeFirst";
import { colomboDayStart } from "../../src/lib/calendar";
import { AI_DAY_LIMIT_USD, costOf } from "./auraRules";
import { cleanDictation, DICTATION_LIMIT, DICTATION_SYSTEM } from "./dictationRules";

type Reply = { ok: true; text: string } | { ok: false; message: string };
const refused = (message: string): Reply => ({ ok: false, message });

export const tidy = action({
  args: { text: v.string() },
  handler: async (ctx, args): Promise<Reply> => {
    const me = (await ctx.runQuery(api.ui.me.whoAmI, {})) as { ok: true; id: string } | { ok: false; message: string };
    if (!me.ok) return refused(me.message);
    const said = args.text.trim();
    if (!said || said.length > DICTATION_LIMIT) return refused("Nothing to tidy, or too long to tidy in one go.");
    if (!anthropicOn()) return refused("AURA's AI is not switched on.");
    const day = colomboDayStart(Date.now());
    const spent = (await ctx.runQuery(internal.ui.auraLedger.spentToday, { day })) as number;
    if (spent >= AI_DAY_LIMIT_USD) return refused("AURA has used today's AI allowance for the desk.");
    const record = (i: number, o: number, ok: boolean, error?: string) =>
      ctx.runMutation(internal.ui.auraLedger.record, { userId: me.id as Id<"users">, feature: "dictation", day, inputTokens: i, outputTokens: o, costUsd: costOf(i, o), ok, ...(error ? { error: error.slice(0, 300) } : {}) });
    try {
      const res = await getAnthropicClient(12_000).chat.completions.create({
        model: "claude-haiku-5-5",
        max_tokens: 2000,
        response_format: { type: "json_object" },
        messages: [{ role: "system", content: DICTATION_SYSTEM }, { role: "user", content: said }],
      });
      const used = res.usage ?? { prompt_tokens: 0, completion_tokens: 0 };
      const text = cleanDictation(said, jsonIn(res.choices[0]?.message?.content ?? ""));
      await record(used.prompt_tokens ?? 0, used.completion_tokens ?? 0, !!text, text ? undefined : "answer strayed from what was said");
      return text ? { ok: true, text } : refused("Left as you said it.");
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      console.warn(`[ui/dictation] ${message}`);
      await record(0, 0, false, message);
      return refused("Could not tidy it just now.");
    }
  },
});
