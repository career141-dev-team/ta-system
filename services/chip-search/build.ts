/**
 * The nightly card builder (26 Nov 2026). Reads tonight's read-only export of
 * candidates and their job histories (export.sql, emails/phones removed; the name is
 * used only for the query agent's table, never for a card),
 * and gives every candidate that has no card yet a card from Haiku. Cards of
 * candidates no longer in the export are dropped. A card is NOT rebuilt when its
 * record changes: many cards were made from the full CV file (passes 2-3,
 * 25-26 Nov), which this export does not carry, so a rebuild would thin them. Writes the new cards file next to the old one and
 * swaps it in; the service is then told to reload (nightly.sh).
 *
 * Never writes to the database. At most CHIP_NIGHTLY_MAX cards a night
 * (default 3,000, about $2 at Haiku prices); the rest wait for the next night.
 *
 *   node build.ts          build and swap
 *   node build.ts plan     counts only
 *   node build.ts text     names and CV text only (no cards, no AI)
 */
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { lines, histories, cvText, cvDate, searchText } from "./read";
import { r2FromEnv, rawText } from "./r2";
import { firstNameOf, genderOfName, learnNames, readKnown, writeKnown } from "./gender";
import { PROFILE_SYSTEM, profileUser } from "../../convex/lib/search/profile";
import { card, contactFlags, correctGender, correctPlace, merged } from "../../convex/lib/search/card";
import { PLACE_BY_ID, lineage } from "../../convex/lib/search/lists/places";
import { storeIsPg, writerPool, ensureSchema, syncFile, upsertCards } from "./pg";

const DIR = process.env.CHIP_DIR || "/data";
const CARDS = path.join(DIR, "cards.jsonl");
const KEY = process.env.ANTHROPIC_API_KEY || "";
const MODEL = process.env.CHIP_MODEL || "claude-haiku-5-5";
const MAX = Number(process.env.CHIP_NIGHTLY_MAX || 3000);
const PARALLEL = 4;
const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

/** The card itself (convex/lib/search/card.ts, shared with POST /cards since 8 Dec 2026). */
export { contactFlags, card };

async function haiku(user: string): Promise<string | null> {
  for (let t = 0; t < 3; t++) {
    try {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: MODEL, max_tokens: 3000, thinking: { type: "disabled" }, system: [{ type: "text", text: PROFILE_SYSTEM, cache_control: { type: "ephemeral" } }], messages: [{ role: "user", content: user }] }),
        signal: AbortSignal.timeout(60_000),
      });
      if (r.status === 429 || r.status >= 500) throw new Error(String(r.status));
      if (!r.ok) return null;
      const j = (await r.json()) as { content?: { type: string; text?: string }[] };
      return (j.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
    } catch {
      await new Promise((s) => setTimeout(s, 3000 * (t + 1)));
    }
  }
  return null;
}

const [mode] = process.argv.slice(2);
// CHIP_STORE=postgres (8 Dec 2026): the files are still written, then copied into the chip_search database (pg.ts),
// which the service reads. "sync" copies the files as they are and stops: the first import. No export, no AI.
const pg = storeIsPg() ? writerPool() : null;
// The night's start by the database's own clock: what is written after it (a card built at extraction) stays.
const started: Date = pg ? (await pg.query("select now() as t")).rows[0].t : new Date();
const toStore = async (what: "cards" | "cv") => {
  if (!pg) return;
  await ensureSchema(pg);
  const r = await syncFile(pg, path.join(DIR, what === "cards" ? "cards.jsonl" : "cvtext.jsonl"), what, started);
  log(`${what === "cards" ? "cards" : "CV text"} into Postgres: ${r.written} written, ${r.removed} removed`);
};
if (mode === "sync") {
  if (!pg) { log("CHIP_STORE is not postgres - nothing copied"); process.exit(1); }
  await toStore("cards");
  await toStore("cv");
  process.exit(0);
}
const hist = histories(path.join(DIR, "res.jsonl"));
const recs = new Map<string, { id: string; text: string; date: string; c: any }>();
// 28 Nov 2026: every candidate's text for the query agent's search (cvtext.jsonl, one {id, t}
// a line), written fresh each night from the export. No AI. Swapped in only with a full export.
const CVTEXT = path.join(DIR, "cvtext.jsonl");
// The CV's own words are in Cloudflare R2, not in the database (r2.ts): read from the copy on
// this disk, else fetched once and kept there.
const RAW_DIR = process.env.CHIP_RAW_DIR || path.join(DIR, "raw");
const forText: { id: string; c: any; jobs: any[] | undefined; x?: string; key?: string }[] = [];
for (const c of lines(path.join(DIR, "cand.jsonl"))) {
  if (!c._id) continue;
  const h = hist.get(c._id);
  recs.set(c._id, { id: c._id, text: cvText(c, h?.h), date: cvDate(c, h?.t), c });
  if (mode !== "plan" && !merged(c)) forText.push({ id: c._id, c, jobs: h?.h, x: h?.x, key: typeof c.rawTextKey === "string" && c.rawTextKey ? c.rawTextKey : h?.k });
}
if (recs.size < 1000) { log(`export holds only ${recs.size} candidates - not trusting it, nothing changed`); process.exit(1); }
/** One short read for the name answers: Haiku first, DeepSeek through OpenRouter when Haiku cannot answer. */
async function askNames(system: string, user: string): Promise<string | null> {
  if (KEY) {
    try {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: MODEL, max_tokens: 4000, thinking: { type: "disabled" }, system, messages: [{ role: "user", content: user }] }),
        signal: AbortSignal.timeout(60_000),
      });
      if (r.ok) {
        const j = (await r.json()) as { content?: { type: string; text?: string }[] };
        const t = (j.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
        if (t) return t;
      }
    } catch { /* DeepSeek below */ }
  }
  const or = process.env.OPENROUTER_API_KEY || "";
  if (!or) return null;
  try {
    const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
      method: "POST",
      headers: { authorization: `Bearer ${or}`, "content-type": "application/json" },
      body: JSON.stringify({ model: "deepseek/deepseek-v4-flash", max_tokens: 4000, temperature: 0, reasoning: { enabled: false }, provider: { zdr: true, data_collection: "deny" }, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
      signal: AbortSignal.timeout(60_000),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
    return j.choices?.[0]?.message?.content ?? null;
  } catch { return null; }
}

if (mode !== "plan") {
  // 30 Nov 2026: gender from first names, each name asked once and kept (gender.ts).
  const GENDER_FILE = path.join(DIR, "gender-names.json");
  const fullName = (c: any) => (typeof c.fullName === "string" && c.fullName.trim() !== "Unnamed candidate" ? c.fullName : "");
  const learned = await learnNames(forText.map((p) => firstNameOf(fullName(p.c))), readKnown(GENDER_FILE), askNames);
  writeKnown(GENDER_FILE, learned.known);
  const known = learned.known;
  log(`first names: ${Object.keys(known).length} known, ${learned.asked} asked now, ${learned.left} left for next time${learned.failed ? ` (${learned.failed} batches failed)` : ""}`);
  const r2 = r2FromEnv();
  const out = fs.openSync(CVTEXT + ".new", "w");
  const gout = fs.openSync(path.join(DIR, "name-gender.jsonl.new"), "w");
  const got = { disk: 0, cloudflare: 0, none: 0, failed: 0 };
  let at = 0;
  await Promise.all(Array.from({ length: 16 }, async () => {
    while (at < forText.length) {
      const p = forText[at++];
      let raw = p.x;
      if (!raw && p.key) {
        try { const r = await rawText(p.key, RAW_DIR, r2); raw = r.text; got[r.from]++; }
        catch (e) { if (!got.failed++) log("a CV text could not be fetched (counted, the rest carry on):", String(e)); }
      } else if (!raw) got.none++;
      const t = searchText(p.c, p.jobs, raw);
      // The name, so "do we have Manish Mittal" can be asked of the agent. "Unnamed candidate" is what an empty name was filled with.
      const n = typeof p.c.fullName === "string" && p.c.fullName.trim() && p.c.fullName.trim() !== "Unnamed candidate" ? p.c.fullName.trim().slice(0, 120) : undefined;
      // e / p: whether the record holds an email / a phone (the cards get these only when a card is built).
      const f = contactFlags(p.c);
      const g = genderOfName(n, known);
      // k: where the CV's full text sits in Cloudflare, so a question about one person can read the whole CV
      // live (the bridge, 1 Dec 2026), not only the first part kept here.
      fs.writeSync(out, JSON.stringify({ id: p.id, t, n, e: f.hasEmail, p: f.hasPhone, ...(g ? { g } : {}), ...(p.key ? { k: p.key } : {}) }) + "\n");
      if (g) fs.writeSync(gout, JSON.stringify({ id: p.id, g }) + "\n");
    }
  }));
  fs.closeSync(out);
  fs.renameSync(CVTEXT + ".new", CVTEXT);
  fs.closeSync(gout);
  fs.renameSync(path.join(DIR, "name-gender.jsonl.new"), path.join(DIR, "name-gender.jsonl"));
  await toStore("cv");
  log(`cv text for ${forText.length} people: ${got.disk} CVs from this disk, ${got.cloudflare} fetched from Cloudflare, ${got.none} with no CV text, ${got.failed} failed${r2 ? "" : " (Cloudflare keys not set: only the disk copy was read)"}`);
}
// "text": names and CV text only, for a run by hand in the day. No card is built, so no AI is used.
if (mode === "text") process.exit(0);

// The cards we keep: every one whose candidate is still in the export.
const keep: string[] = [];
const have = new Set<string>();
let dropped = 0;
// Every kept card's place is checked again each night (9 Dec 2026): "Kelaniya, Colombo" stored as Colombo becomes
// Gampaha. Counted by district, old to new, so "nightly.sh plan" shows what a run would change before it does.
const moved = new Map<string, number>();
const districtOf = (id: string | null | undefined) => (id ? PLACE_BY_ID.get(lineage(id).find((x) => x.startsWith("lk-d-")) ?? id)?.name ?? id : "none");
const replaced = (o: any, rec: { text: string; c: any }) => {
  const from = districtOf(o.place);
  if (!correctPlace(o, rec)) return false;
  const k = `${from} -> ${districtOf(o.place)}`;
  moved.set(k, (moved.get(k) ?? 0) + 1);
  return true;
};
const fixedExtraction: any[] = [];
let gendersFilled = 0;
// The CV's own first part when the export has it (its address line), else the record text the card was built from.
const withCv = (id: string) => { const r = recs.get(id)!; return { c: r.c, text: hist.get(id)?.x || r.text }; };
// Cards built from the CV at extraction (POST /cards) live only in Postgres: kept as they are, never rebuilt here.
if (pg && mode !== "plan") {
  for (const { card: o } of (await pg.query("select card from cards where source = 'extraction'")).rows) {
    if (!recs.has(o.id)) { dropped++; continue; }
    const f = contactFlags(recs.get(o.id)!.c);
    const cv = withCv(o.id);
    const placeChanged = replaced(o, cv);
    const genderChanged = correctGender(o, cv);
    if (genderChanged) gendersFilled++;
    // Postgres keeps an extraction card over a nightly one, so a corrected place or gender is written back as extraction.
    if (placeChanged || genderChanged) fixedExtraction.push(o);
    keep.push(JSON.stringify(f.hasEmail === undefined ? o : Object.assign(o, f)));
    have.add(o.id);
  }
}
const rl = readline.createInterface({ input: fs.createReadStream(CARDS, "utf8"), crlfDelay: Infinity });
for await (const l of rl) {
  if (!l) continue;
  let o: any;
  try { o = JSON.parse(l); } catch { continue; }
  const id: string = o.id;
  if (have.has(id)) continue;
  if (!recs.has(id)) { dropped++; continue; }
  // A kept card is not rebuilt, but an email or phone can be added to the record any day.
  const f = contactFlags(recs.get(id)!.c);
  const cv = withCv(id);
  const placeChanged = replaced(o, cv);
  const genderChanged = correctGender(o, cv);
  if (genderChanged) gendersFilled++;
  keep.push(!placeChanged && !genderChanged && (f.hasEmail === undefined || (o.hasEmail === f.hasEmail && o.hasPhone === f.hasPhone)) ? l : JSON.stringify(Object.assign(o, f)));
  have.add(id);
}
const todo = [...recs.values()].filter((r) => !have.has(r.id));
log(`export ${recs.size}, cards kept ${keep.length}, dropped ${dropped}, to build ${todo.length} (this night at most ${MAX})`);
const movedAll = [...moved.values()].reduce((a, b) => a + b, 0);
log(`places corrected on kept cards: ${movedAll}${movedAll ? ` (${[...moved].sort((a, b) => b[1] - a[1]).slice(0, 15).map(([k, n]) => `${k} ${n}`).join(", ")})` : ""}`);
log(`genders filled on kept cards: ${gendersFilled}`);
if (mode === "plan") process.exit(0);

const now = todo.slice(0, MAX);
const built: string[] = [];
let next = 0, failed = 0;
await Promise.all(Array.from({ length: PARALLEL }, async () => {
  while (next < now.length) {
    const r = now[next++];
    const answer = merged(r.c) ? null : await haiku(profileUser(r.text, r.date));
    if (answer == null && !merged(r.c)) failed++;
    built.push(JSON.stringify(card(r, answer)));
  }
}));
const tmp = CARDS + ".new";
// 18 Dec 2026: the 17 Dec night died here (RangeError: Invalid string length) - 153k cards joined
// into one string pass Node's ~512 MB string limit. Written one card at a time instead.
const fd = fs.openSync(tmp, "w");
for (const line of keep) fs.writeSync(fd, line + "\n");
for (const line of built) fs.writeSync(fd, line + "\n");
fs.closeSync(fd);
fs.copyFileSync(CARDS, CARDS + ".prev");
fs.renameSync(tmp, CARDS);
await toStore("cards");
if (pg && fixedExtraction.length) log(`extraction cards with a corrected place: ${await upsertCards(pg, fixedExtraction, "extraction")}`);
log(`cards now ${keep.length + built.length} (built ${built.length}, model failed ${failed}, ${todo.length - now.length} wait for tomorrow)`);
