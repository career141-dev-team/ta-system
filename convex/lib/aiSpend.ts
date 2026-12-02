// convex/lib/aiSpend.ts
//
// The $5 a day on the Anthropic API (owner, 1 Dec 2026: "max 5 dollars per day").
// 1 Dec cost $8.31, $4.04 of it web search: the old cap was a count in the app's
// memory, so each restart (and the second container holding the key) started it
// again at nought. Now one stored total per Colombo day (table apiSpend), which
// every Anthropic caller asks before a call and adds to after it. Over the line,
// the callers use what they already fall back to: DeepSeek through OpenRouter for
// text, SearXNG for search. Nothing stops working; it stops costing.
//
// Not counted, on purpose (owner: "I can't compromise the DB accuracy"): the
// Database chat service (services/chip-search) keeps its own $10 a day (CHIP_DAILY_USD).
//
// Pure, no Convex imports: the app (src/lib) and the backend (convex/lib/llm.ts) both use it.

/** US$ a day. C141_AI_DAILY_USD may lower it, never raise it. */
export function dayCapUsd(): number {
  const raw = (process.env.C141_AI_DAILY_USD ?? "").trim();
  const n = Number(raw);
  return raw && Number.isFinite(n) && n >= 0 && n < 5 ? n : 5;
}

export const colomboDay = (now = Date.now()): string => new Date(now + 5.5 * 3_600_000).toISOString().slice(0, 10);

export interface AnthropicUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
  server_tool_use?: { web_search_requests?: number };
}

/** What one Claude Haiku 5.5 answer cost: $0.10 / $0.50 a million in / out, cache reads $0.01, writes $0.125, $0.01 a web search. */
export function haikuUsd(u: AnthropicUsage | undefined): number {
  if (!u) return 0;
  return (
    ((u.input_tokens ?? 0) * 0.1 +
      (u.output_tokens ?? 0) * 0.5 +
      (u.cache_read_input_tokens ?? 0) * 0.01 +
      (u.cache_creation_input_tokens ?? 0) * 0.125) /
      1_000_000 +
    (u.server_tool_use?.web_search_requests ?? 0) * 0.01
  );
}

/**
 * One process's view of today's stored total. `send(usd)` adds to the stored
 * total and answers the new total (send(0) only reads it), or null when the
 * store could not be reached - then nothing is spent: a cap that cannot be read is closed.
 */
export function makeLedger(send: (usd: number, feature: string) => Promise<number | null>, freshMs = 30_000) {
  let day = "";
  let spent = 0;
  let at = 0;
  return {
    /** May one more call go to Anthropic? */
    async allowed(now = Date.now()): Promise<boolean> {
      if (colomboDay(now) !== day || now - at > freshMs) {
        const total = await send(0, "check").catch(() => null);
        if (total === null) {
          console.warn("[ai-spend] could not read today's API spend; using the fallback model / search engine");
          return false;
        }
        day = colomboDay(now);
        spent = total;
        at = now;
      }
      return spent < dayCapUsd();
    },
    /** After a call: what it cost, and which feature made it. */
    async add(usd: number, feature: string): Promise<void> {
      if (!(usd > 0)) return;
      spent += usd;
      const total = await send(usd, feature).catch(() => null);
      if (total !== null) spent = total;
    },
  };
}
