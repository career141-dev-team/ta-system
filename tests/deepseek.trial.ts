/**
 * Not a suite (no .test.ts): the query agent on made-up cards with DeepSeek as its only model.
 * node --experimental-strip-types --no-warnings --import ./tests/alias.mjs tests/deepseek.trial.ts <env file with OPENROUTER_API_KEY>
 */
import fs from "node:fs";
import { createQueryAgent } from "../services/chip-search/agent2";
import { buildTable, runQuery, describeTable } from "../services/chip-search/table";
import { agentOpenRouter } from "../services/chip-search/openrouter";
import { resolvePlace } from "../convex/lib/search/lists/places";
import type { AgentModelCaller } from "../services/chip-search/agent";

const key = (fs.readFileSync(process.argv[2], "utf8").match(/^OPENROUTER_API_KEY=(.*)$/m)?.[1] ?? "").trim().replace(/^["']|["']$/g, "");
const person = (id: string, title: string, town: string, gender: string | null, company: string, types: string[] = []) => ({
  id, searchable: true, title, roles: [], level: 3, years: 12, place: resolvePlace(town), gender,
  jobs: [{ title, company, companyTypes: types, end: "present" }], quals: [{ id: "cima" }], skills: [], languages: [], cvDate: "2026-10-01", text: `${title} ${company}`,
});
const cards = [
  person("p1", "Finance Manager", "Colombo", "female", "Asiri Hospital", ["hospital"]),
  person("p2", "Head of Finance", "Colombo", "female", "Cinnamon Hotels", ["hotel"]),
  person("p3", "Finance Manager", "Kandy", null, "Nawaloka Hospital", ["hospital"]),
  person("p4", "Financial Controller", "Colombo", "male", "Durdans Hospital", ["hospital"]),
  person("p5", "Accountant", "Jaffna", "female", "Jaffna Teaching Hospital", ["hospital"]),
  person("p6", "Accountant", "Colombo", "female", "Tea Traders"),
  person("p7", "Senior Accountant", "Jaffna", "male", "Bank of Ceylon", ["bank"]),
  person("p8", "Finance Director", "Galle", "female", "Jetwing Hotels", ["hotel"]),
];
const db = buildTable(cards);
let calls = 0;
const call: AgentModelCaller = async ({ system, messages, tools }) => {
  calls++;
  const r = await agentOpenRouter({ key, model: "deepseek/deepseek-v4-flash", log: console.log }, system, messages, tools);
  const names = (r?.content ?? []).map((b: any) => (b.type === "tool_use" ? b.name : "text")).join(",");
  console.log(`  round ${calls}: ${r ? names || "(empty)" : "NO ANSWER"}`);
  return r;
};
const agent = createQueryAgent(cards, async (sql, max) => runQuery(db, sql, max), describeTable(db), call);
for (const turns of [
  ["Head of Finance for a hospital, healthcare or hospitality only, female only, show top 10"],
  ["accountants in Jaffna"],
]) {
  calls = 0;
  const t0 = Date.now();
  const r = await agent({ turns, limit: /top 10/.test(turns[0]) ? 10 : null, wantGender: /female/.test(turns[0]) ? "female" : null });
  console.log(`${turns.at(-1)} -> ${r ? `${r.candidates.map((c) => `${c.id}:${c.tier[0]}${c.fit}`).join(" ")} | ${r.reply.slice(0, 160)}` : "NULL"} (${Math.round((Date.now() - t0) / 1000)} s)`);
}
