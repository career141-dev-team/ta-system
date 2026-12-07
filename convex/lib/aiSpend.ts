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
 * total and answers the new total (send(0) only reads it), or null / a throw when
 * the store could not be reached.
 *
 * A total that cannot be read is OPEN (7 Dec 2026, owner). It was closed, and from
 * 2 Dec the backend's own read of /ai-spend failed on every call, so every AURA chat
 * skipped Haiku for DeepSeek - and when the DeepSeek credit ran out every chat said
 * "could not answer" while the Anthropic bill read $0.09 a day. The cap is to stop
 * cost, not to stop answers. ponytail: spend is uncounted while the store is
 * unreachable; the warning below names why, so the read can be fixed.
 */
export function makeLedger(send: (usd: number, feature: string) => Promise<number | null>, freshMs = 30_000) {
  let day = "";
  let spent = 0;
  let at = 0;
  return {
    /** May one more call go to Anthropic? */
    async allowed(now = Date.now()): Promise<boolean> {
      if (colomboDay(now) !== day || now - at > freshMs) {
        let why = "no total came back";
        const total = await send(0, "check").catch((e) => {
          why = e instanceof Error ? e.message : String(e);
          return null;
        });
        if (total === null) {
          console.warn(`[ai-spend] could not read today's API spend (${why}); answering with Anthropic, uncounted`);
          at = now; // ask again in freshMs, not on every call
          return true;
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
