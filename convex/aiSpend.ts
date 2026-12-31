// convex/aiSpend.ts
//
// The stored Anthropic spend per Colombo day (1 Dec 2026, owner: $5 a day at most).
// The rule and the per-call price are in convex/lib/aiSpend.ts. The app adds through
// `add` with its admin key; this backend's own actions (convex/lib/llm.ts) have no
// ctx there, so they come in through POST /ai-spend with C141_CLAUDE_BRIDGE_SECRET.

import { v } from "convex/values";
import { httpAction, internalMutation } from "./_generated/server";
import { internal } from "./_generated/api";
import { colomboDay } from "./lib/aiSpend";
import { verifyTokenMatches } from "./lib/webhookSecurity";

/** Adds `usd` to today's total (0 only reads it) and answers the new total. */
export const add = internalMutation({
  args: { usd: v.number(), feature: v.optional(v.string()) },
  handler: async (ctx, args): Promise<number> => {
    const day = colomboDay();
    const row = await ctx.db.query("apiSpend").withIndex("by_day", (q) => q.eq("day", day)).first();
    const usd = Math.max(0, Math.min(args.usd, 5));
    if (!usd) return row?.usd ?? 0;
    if (!row) {
      await ctx.db.insert("apiSpend", { day, usd, calls: 1 });
      return usd;
    }
    await ctx.db.patch(row._id, { usd: row.usd + usd, calls: row.calls + 1 });
    return row.usd + usd;
  },
});

export const addHttp = httpAction(async (ctx, req) => {
  const secret = (process.env.C141_CLAUDE_BRIDGE_SECRET ?? "").trim();
  if (secret.length < 16 || !verifyTokenMatches(req.headers.get("x-c141-secret"), secret)) return new Response("no", { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { usd?: unknown; feature?: unknown };
  const usd = typeof body.usd === "number" && Number.isFinite(body.usd) ? body.usd : 0;
  const feature = typeof body.feature === "string" ? body.feature.slice(0, 40) : undefined;
  const total = await ctx.runMutation(internal.aiSpend.add, { usd, feature });
  return Response.json({ total });
});
