/**
 * The Anthropic API web search (src/lib/apiSearch). The rule under test: an
 * address is kept only when the API's web_search tool returned it, and the
 * $5 a day stops calls past it.
 */
import { parseApiSearch } from "@/lib/apiSearch";
import { dayCapUsd, haikuUsd, makeLedger } from "../convex/lib/aiSpend";

let pass = 0, fail = 0;
const eq = (l: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log(`${ok ? "  ok  " : "  FAIL"} ${l}${ok ? "" : `  got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`);
};

const answer = (results: unknown, text: string) => ({
  content: [
    { type: "server_tool_use", name: "web_search" },
    { type: "web_search_tool_result", content: results },
    { type: "text", text },
  ],
});

console.log("\nAPI search: only addresses its search returned");
{
  const r = parseApiSearch(
    answer(
      [
        { type: "web_search_result", url: "https://www.linkedin.com/in/a-person/", title: "A Person - Senior Accountant" },
        { type: "web_search_result", url: "https://www.hayleys.com/", title: "Hayleys" },
      ],
      '[{"url":"https://www.linkedin.com/in/a-person/","snippet":"CIMA, Colombo."},{"url":"https://made-up.example/x","snippet":"invented"}]',
    ),
    "senior accountant",
    10,
  );
  eq("both returned addresses kept, in order", r.hits.map((h) => h.url), ["https://www.linkedin.com/in/a-person/", "https://www.hayleys.com/"]);
  eq("the title is the search's", r.hits[0].title, "A Person - Senior Accountant");
  eq("the reply lends a snippet", r.hits[0].snippet, "CIMA, Colombo.");
  eq("an address only the reply named is dropped and counted", r.ungrounded, 1);
  eq("no error", r.error, undefined);
}

console.log("\nAPI search: operators still apply");
{
  const r = parseApiSearch(
    answer(
      [
        { type: "web_search_result", url: "https://www.linkedin.com/in/a-person/", title: "A" },
        { type: "web_search_result", url: "https://www.hayleys.com/", title: "Hayleys" },
      ],
      "[]",
    ),
    "site:linkedin.com/in senior accountant",
    10,
  );
  eq("site: keeps only LinkedIn", r.hits.map((h) => h.url), ["https://www.linkedin.com/in/a-person/"]);
}

console.log("\nAPI search: the reply's own way of writing an address still lends the snippet");
{
  const r = parseApiSearch(
    answer([{ type: "web_search_result", url: "https://lk.linkedin.com/in/oshani-e-203346196", title: "Oshani E - Senior Brand Manager" }], '[{"url":"https://www.linkedin.com/in/oshani-e-203346196/","snippet":"Senior Brand Manager at Unilever Sri Lanka."}]'),
    "q",
    10,
  );
  eq("www. and a trailing slash still match", [r.hits[0]?.snippet, r.ungrounded], ["Senior Brand Manager at Unilever Sri Lanka.", 0]);
}

console.log("\nAPI search: refusals and empties");
{
  eq("an API error is an error", parseApiSearch({ error: { message: "overloaded" } }, "q", 10).error, "anthropic: overloaded");
  eq("a search refusal is an error", parseApiSearch(answer({ type: "web_search_tool_result_error", error_code: "max_uses_exceeded" }, ""), "q", 10).error, "anthropic: max_uses_exceeded");
  const empty = parseApiSearch(answer([], "[]"), "q", 10);
  eq("an empty search is not an error", [empty.hits.length, empty.error], [0, undefined]);
}

console.log("\nThe $5 a day on the Anthropic API (convex/lib/aiSpend.ts)");
{
  eq("a search: tokens plus one cent", Math.round(haikuUsd({ input_tokens: 10_000, output_tokens: 2_000, server_tool_use: { web_search_requests: 1 } }) * 1e6), 12_000);
  eq("no usage costs nothing", haikuUsd(undefined), 0);
  process.env.C141_AI_DAILY_USD = "9";
  eq("the cap cannot be raised", dayCapUsd(), 5);
  process.env.C141_AI_DAILY_USD = "2";
  eq("it can be lowered", dayCapUsd(), 2);
  delete process.env.C141_AI_DAILY_USD;

  let stored = 4.99;
  const sent: string[] = [];
  const ledger = makeLedger(async (usd, feature) => { stored += usd; sent.push(feature); return stored; });
  const t = Date.UTC(2026, 11, 1, 6);
  eq("under $5: allowed", await ledger.allowed(t), true);
  await ledger.add(0.02, "research");
  eq("over $5: refused, without asking again", [await ledger.allowed(t + 1000), sent.length], [false, 2]);
  stored = 0;
  eq("a new Colombo day reads the store again", await ledger.allowed(t + 24 * 3_600_000), true);
  const down = makeLedger(async () => null);
  eq("a total that cannot be read is open (7 Dec: closed left every chat silent)", await down.allowed(t), true);
  const throws = makeLedger(async () => { throw new Error("secret missing"); });
  eq("a read that throws is open too", await throws.allowed(t), true);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
