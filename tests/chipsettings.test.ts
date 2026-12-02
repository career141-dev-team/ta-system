/**
 * The Database chat's model switch from the Convex dashboard (2 Dec 2026): only clean model names
 * and effort words pass, the route is wired, and the service prefers the dashboard over agent.env.
 */
import fs from "node:fs";
import { chipSettingsFromEnv, cleanChipSettings } from "../convex/lib/search/chipSettings";

let pass = 0, fail = 0;
const ok = (l: string, cond: boolean, detail = "") => {
  if (cond) { pass++; console.log(`  ok   ${l}`); } else { fail++; console.log(`  FAIL ${l} ${detail}`); }
};

console.log("the check");
const s = chipSettingsFromEnv({ CHIP_AGENT_MODEL: "claude-haiku-5-5", CHIP_AGENT2_MODEL: " Claude-Sonnet-5-5 ", CHIP_AGENT2_EFFORT: "HIGH" });
ok("names read and tidied", s.agentModel === "claude-haiku-5-5" && s.agent2Model === "claude-sonnet-5-5" && s.agent2Effort === "high", JSON.stringify(s));
ok("nothing set, nothing sent", JSON.stringify(chipSettingsFromEnv({})) === "{}");
ok("a typo is left out", JSON.stringify(cleanChipSettings({ agent2Model: "sonnet", agent2Effort: "max", agentModel: "gpt-5" })) === "{}");
ok("no injection through a name", cleanChipSettings({ agent2Model: 'claude-x", "temperature": 2' }).agent2Model === undefined);
ok("not an object is nothing", JSON.stringify(cleanChipSettings("claude-haiku-5-5")) === "{}" && JSON.stringify(cleanChipSettings(null)) === "{}");

console.log("wiring");
const http = fs.readFileSync("convex/http.ts", "utf8");
ok("GET /chip-settings is routed", /path: "\/chip-settings", method: "GET"/.test(http));
const server = fs.readFileSync("services/chip-search/server.ts", "utf8");
ok("both agents read the switch", /model: m1/.test(server) && /model: m2/.test(server) && /effort: agent2Effort\(\)/.test(server));
ok("dashboard first, then agent.env", /dash\.agent2Model \|\| AGENT2_MODEL/.test(server) && /dash\.agent2Effort \|\| AGENT2_EFFORT/.test(server));
ok("the service checks the answer again", /dash = cleanChipSettings\(j\)/.test(server));
ok("read at most once a minute, 3 s limit", /< 60_000/.test(server) && /timeout\(3000\)/.test(server));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
