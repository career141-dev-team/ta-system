/**
 * Not a suite: how well the model reads common first names.
 * node --experimental-strip-types --no-warnings --import ./tests/alias.mjs tests/gender.trial.ts <env file with OPENROUTER_API_KEY>
 */
import fs from "node:fs";
import { learnNames } from "../services/chip-search/gender";

const key = (fs.readFileSync(process.argv[2], "utf8").match(/^OPENROUTER_API_KEY=(.*)$/m)?.[1] ?? "").trim().replace(/^["']|["']$/g, "");
const truth: Record<string, "f" | "m"> = {
  wasana: "f", nayana: "f", maneesha: "f", prashani: "f", dharika: "f", rubini: "f", maheshika: "f", oshini: "f", tharushi: "f", sanduni: "f",
  thushini: "f", fathima: "f", hasini: "f", nimali: "f", kavindi: "f", sivatharsan: "m", tharsanan: "m", samith: "m", mangala: "m", prasanna: "m",
  rasika: "m", indika: "m", keshan: "m", nimal: "m", kasun: "m", mohamed: "m", rizwan: "m", thushalan: "m", buddhika: "m", chathura: "m",
};
const ask = async (system: string, user: string) => {
  const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ model: "deepseek/deepseek-v4-flash", max_tokens: 2000, temperature: 0, reasoning: { enabled: false }, provider: { zdr: true, data_collection: "deny" }, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
  });
  const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
  return j.choices?.[0]?.message?.content ?? null;
};
const { known } = await learnNames(Object.keys(truth), {}, ask);
let right = 0, unclear = 0;
const wrong: string[] = [];
for (const [n, g] of Object.entries(truth)) {
  if (known[n] === g) right++;
  else if (known[n] === "?") unclear++;
  else wrong.push(`${n}: said ${known[n]}`);
}
console.log(`right ${right} of ${Object.keys(truth).length}, unclear ${unclear}, wrong ${wrong.length} ${wrong.join(", ")}`);
