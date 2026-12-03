/** Prompt caching for the Database chat agents (3 Dec 2026): cacheLast marks only a copy's last block. */
import { cacheLast, type AgentMessage } from "../services/chip-search/agent";

let fail = 0;
const ok = (l: string, c: boolean) => { console.log(`  ${c ? "ok  " : "FAIL"} ${l}`); if (!c) fail++; };

const history: AgentMessage[] = [
  { role: "user", content: "accountants in Kandy" },
  { role: "assistant", content: [{ type: "tool_use", id: "t1", name: "query", input: {} }] },
  { role: "user", content: [{ type: "tool_result", tool_use_id: "t1", content: "12 rows" }] },
];
const sent = cacheLast(history);
const last = sent[2].content as any[];
ok("the last block carries the cache point", last[0].cache_control?.type === "ephemeral");
ok("earlier messages are not marked", JSON.stringify(sent.slice(0, 2)) === JSON.stringify(history.slice(0, 2)));
ok("the agent's own history is untouched", !JSON.stringify(history).includes("cache_control"));
const again = cacheLast([...history, { role: "assistant", content: "x" }, { role: "user", content: "only Colombo" }]);
ok("round after round: one cache point, never more", JSON.stringify(again).split("cache_control").length - 1 === 1);
ok("a text message becomes a marked text block", (again[4].content as any[])[0].text === "only Colombo");
ok("no messages = nothing to mark", cacheLast([]).length === 0);

if (fail) process.exit(1);
console.log("all passed");
