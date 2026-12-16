/**
 * The chip search service (26 Nov 2026). Holds every candidate's search card in
 * memory and answers the new UI's Database chat with the Run 7 chip search
 * (convex/lib/search/chipSearch.ts): ~0.3 s for the search itself plus three
 * short Haiku reads (the request, the job, the final check of the top 60).
 *
 * Why a service of its own: 94,830 cards cannot be searched inside one Convex
 * query, and the old Next server is the slow part of AURA. This runs beside
 * them on the same server, on the app's Docker network only (no public port),
 * and reads nothing but its cards file. It never writes anywhere.
 *
 *   POST /search  { turns: string[] }  -> the ranked people (ids, never names)
 *   POST /facts   { ids: string[] }    -> non-identifying chip facts for up to 200 listed candidates
 *   POST /reload                        -> read the cards file again (?agent=1: and rebuild the agent's tables)
 *   POST /cards   { id, cvText, ... }   -> build one card from a CV just read (Postgres store only, secret header)
 *   GET  /health                        -> card count and when they were read
 *
 * CHIP_STORE=postgres (8 Dec 2026): the cards and the agent's tables come from the chip_search database
 * (pg.ts, pgtable.ts) instead of the files and the SQLite copy; the default keeps the files.
 */
import http from "node:http";
import fs from "node:fs";
import readline from "node:readline";
import { createSearch } from "../../convex/lib/search/chipSearch";
import os from "node:os";
import { fork } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { cacheLast, createAgent, type AgentModelCaller, type AgentModelResponse, type AgentResult } from "./agent";
import { createQueryAgent, type LastSearch } from "./agent2";
import { companyIndex, createFast, type Reading } from "./fast";
import { createQuerier } from "./query";
import { createSimilar } from "./vectors";
import { agentOpenRouter } from "./openrouter";
import { r2FromEnv, r2Get, cachePath } from "./r2";
import { scrub, searchText } from "./read";
import { cleanChipSettings, type ChipSettings } from "../../convex/lib/search/chipSettings";
import { storeIsPg, writerPool, readerPool, pgQuerier, ensureSchema, readCards, upsertCards, upsertCvRows, withNameGender, fillDerivedIfEmpty } from "./pg";
import { engineIsPg, countCards, cardsByIds, cardsWithTextByIds, poolCards, distinctCompanies, wordScan } from "./pool";
import { answerFacts } from "./facts";
import { genderOfName } from "./gender";
import { agentTablesExist, upsertPerson } from "./pgtable";
import { describeTableWith } from "./table";
import { card as cardOf, correctPlace } from "../../convex/lib/search/card";
import { PROFILE_SYSTEM, profileUser } from "../../convex/lib/search/profile";

const FILE = process.env.CHIP_CARDS || "/data/cards.jsonl";
// Each candidate's CV text for the query agent's word search, written nightly by build.ts beside the cards.
const CVTEXT_FILE = process.env.CHIP_CVTEXT || path.join(path.dirname(FILE), "cvtext.jsonl");
const PORT = Number(process.env.CHIP_PORT || 3311);
// One line per Database chat search, kept beside the cards so a restart does not lose it (2 Dec 2026: the
// owner's search that showed 4 people could not be read back - the container log starts empty on every
// restart and the app log holds no question). The question, how it was read and what came back; no names.
const SEARCH_LOG = process.env.CHIP_SEARCH_LOG || path.join(path.dirname(FILE), "searches.log");
const SEARCH_LOG_MAX = 20 * 1024 * 1024;
function searchLogLine(x: { turns: string[]; agent: string; r: any; ms: number }): string {
  const r = x.r ?? {};
  return JSON.stringify({
    at: new Date().toISOString(),
    q: String(x.turns[x.turns.length - 1] ?? "").slice(0, 600),
    messages: x.turns.length,
    agent: x.agent,
    ms: Math.round(x.ms),
    rounds: r.steps ?? null,
    found: Array.isArray(r.candidates) ? r.candidates.length : 0,
    total: typeof r.total === "number" ? r.total : null,
    read: typeof r.read === "string" ? r.read.slice(0, 300) : null,
    unfinished: !!r.unfinished,
  });
}
function keepSearchLine(line: string) {
  fs.stat(SEARCH_LOG, (_e, st) => {
    const write = () => fs.appendFile(SEARCH_LOG, `${line}\n`, () => {});
    if (st && st.size > SEARCH_LOG_MAX) fs.rename(SEARCH_LOG, `${SEARCH_LOG}.1`, write); else write();
  });
}
const KEY = (process.env.ANTHROPIC_API_KEY || "").trim();
const OPENROUTER_KEY = (process.env.OPENROUTER_API_KEY || "").trim();
const PREFER_OPENROUTER = (process.env.C141_LLM_PROVIDER || "").trim().toLowerCase() === "openrouter";
const MODEL = process.env.CHIP_MODEL || "claude-haiku-5-5";
// Both agents on Sonnet 5.5 again (2 Dec 2026, owner: the Database chat on Haiku was much less accurate;
// 1 Dec it had been moved to Haiku for the $100 a month API credit). The owner switches between Sonnet and
// Haiku day to day WITHOUT a release: CHIP_AGENT_MODEL / CHIP_AGENT2_MODEL / CHIP_AGENT2_EFFORT in
// /opt/chip-search/agent.env (start.sh passes it), then a restart. /health says which model is running.
// Sonnet 5.5 is $2/$10 per million tokens, Haiku 5.5 $0.10/$0.50; the $10 a day cap (CHIP_DAILY_USD) still holds.
const AGENT_MODEL = process.env.CHIP_AGENT_MODEL || "claude-sonnet-5-5";
// The query agent (agent2.ts, 28 Nov 2026), on for everyone since 30 Nov (start.sh):
// "on" = every /agent call, "test" = only calls that ask for it (body.v2), anything else = the first agent.
const AGENT2_MODE = (process.env.C141_CHIP_AGENT2 || "").trim().toLowerCase();
const AGENT2_MODEL = process.env.CHIP_AGENT2_MODEL || "claude-sonnet-5-5";
// "medium" with Sonnet (owner, 2 Dec 2026), as it ran before 1 Dec. On Haiku, medium misread a
// notice-period follow-up (1 Dec) and high took 46-61 s a search; medium on Sonnet is not yet measured.
// CHIP_AGENT2_EFFORT in /opt/chip-search/agent.env overrides it without a release.
const AGENT2_EFFORT = process.env.CHIP_AGENT2_EFFORT || "medium";
// The dashboard switch (2 Dec 2026, owner: switch Sonnet/Haiku from the Convex dashboard, no server):
// the same three names set in the Convex dashboard's environment variables win over agent.env. Read from
// the backend's GET /chip-settings at most once a minute; a failed read keeps the last good answer,
// a name taken out of the dashboard falls back to agent.env, then the defaults above.
const SETTINGS_URL = process.env.C141_CHIP_SETTINGS_URL || "https://api.career141.com/http/chip-settings";
let dash: ChipSettings = {};
let dashAt = 0;
function refreshSettings() {
  if (!SETTINGS_URL || SETTINGS_URL === "off" || Date.now() - dashAt < 60_000) return;
  dashAt = Date.now();
  fetch(SETTINGS_URL, { signal: AbortSignal.timeout(3000) })
    .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`settings ${r.status}`))))
    .then((j) => { dash = cleanChipSettings(j); })
    .catch((e) => console.warn("[chip-search] settings:", (e as Error).message));
}
const agentModel = () => (refreshSettings(), dash.agentModel || AGENT_MODEL);
const agent2Model = () => (refreshSettings(), dash.agent2Model || AGENT2_MODEL);
const agent2Effort = () => (refreshSettings(), dash.agent2Effort || AGENT2_EFFORT);
refreshSettings();
const DEEPSEEK_MODEL = process.env.CHIP_FALLBACK_MODEL || "deepseek/deepseek-v4-flash";
// A day's AI spend stops at this; the search then runs on the word rules alone.
const DAILY_USD = Number(process.env.CHIP_DAILY_USD || 10);
const MAX_TURNS = 8;
const MAX_CHARS = 12000;

const log = (...a: unknown[]) => console.log(new Date().toISOString(), ...a);

/*
 * Claude refuses for hours once its usage limit or credit runs out (30 Nov 2026: every call from 13:33
 * Colombo). Each refused call still cost a round trip before DeepSeek answered, and the agents ask
 * once a round, so Claude is left alone for 15 minutes after such a refusal.
 */
let claudeOutUntil = 0;
const claudeOut = () => Date.now() < claudeOutUntil;
// An outage (overloaded, server errors, no connection; 2 Dec 2026, owner): each part asked Claude, waited for
// it to fail, then the next part asked it again - a TA waited a minute and more before DeepSeek answered.
// Now Claude is left alone for 3 minutes and every call goes straight to DeepSeek, then Claude is tried
// again. A slow answer (our own time limit) is NOT an outage: a hard search can think long.
const OUTAGE_MS = 3 * 60_000;
const claudeDown = () => { claudeOutUntil = Math.max(claudeOutUntil, Date.now() + OUTAGE_MS); log("claude looks down, DeepSeek for 3 min"); };
const noteClaude = (status: number, message: string) => {
  if (status === 401 || status === 403 || (status === 400 && /usage limit|credit|billing/i.test(message))) claudeOutUntil = Date.now() + 15 * 60_000;
  else if (status >= 500) claudeDown();
};
/** A thrown call: no connection (fetch's TypeError) or a 5xx raised as "Error: 5xx" counts as an outage. */
const noteClaudeError = (e: unknown) => {
  if (e instanceof TypeError || /^Error: 5\d\d$/.test(String(e))) claudeDown();
};

let spend = { day: "", usd: 0 };
const today = () => new Date().toISOString().slice(0, 10);
const addSpend = (u: { input_tokens?: number; output_tokens?: number; prompt_tokens?: number; completion_tokens?: number; cache_creation_input_tokens?: number; cache_read_input_tokens?: number } | undefined, model = MODEL) => {
  if (spend.day !== today()) spend = { day: today(), usd: 0 };
  // Cached prompt text (the query agent's table description) is billed apart from input_tokens: 1.25x to write, 0.1x to read.
  const inTok = (u?.input_tokens ?? u?.prompt_tokens ?? 0) + 1.25 * (u?.cache_creation_input_tokens ?? 0) + 0.1 * (u?.cache_read_input_tokens ?? 0);
  const outTok = u?.output_tokens ?? u?.completion_tokens ?? 0;
  const sonnet = /sonnet/i.test(model);
  const deepseek = /deepseek/i.test(model);
  // Haiku 5.5 is $0.10 / $0.50 (up to 100K tokens a prompt); older Haiku was $1 / $5.
  const haiku55 = /haiku-5-5/i.test(model);
  const inRate = sonnet ? 2 : deepseek ? 0.3 : haiku55 ? 0.1 : 1;
  const outRate = sonnet ? 10 : deepseek ? 1.2 : haiku55 ? 0.5 : 5;
  spend.usd += (inTok * inRate + outTok * outRate) / 1e6;
};

/** One text read: Anthropic primary, automatic fallback to OpenRouter DeepSeek V4 Flash. */
async function ask(system: string, user: string, opts: { claudeOnly?: boolean } = {}): Promise<string | null> {
  if (!KEY && !OPENROUTER_KEY) return null;
  if (spend.day === today() && spend.usd >= DAILY_USD) return null;

  if (KEY && !PREFER_OPENROUTER && !claudeOut()) {
    for (let t = 0; t < 2; t++) {
      try {
        const r = await fetch("https://api.anthropic.com/v1/messages", {
          method: "POST",
          headers: { "x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
          // No temperature: the API refuses it for this model (26 Nov 2026), and a refused call is a lost check.
          body: JSON.stringify({ model: MODEL, max_tokens: 6000, thinking: { type: "disabled" }, system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }], messages: [{ role: "user", content: user }] }),
          signal: AbortSignal.timeout(25_000),
        });
        if (r.status === 429 || r.status >= 500) throw new Error(String(r.status));
        const j = (await r.json()) as { content?: { type: string; text?: string }[]; usage?: { input_tokens?: number; output_tokens?: number }; error?: { message?: string } };
        addSpend(j.usage, MODEL);
        if (!r.ok) {
          log("ask refused", r.status, j?.error?.message ?? "");
          noteClaude(r.status, j?.error?.message ?? "");
          break; // Immediately fall back to OpenRouter DeepSeek on 4xx (e.g. billing/auth).
        }
        const text = (j.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
        if (text) return text;
        break;
      } catch (e) {
        if (t === 1) { log("ask failed", String(e)); noteClaudeError(e); break; }
        await new Promise((s) => setTimeout(s, 1500));
      }
    }
  }

  // A card is Haiku's (the profile prompt was tuned on it): no DeepSeek card, the nightly run builds it instead.
  if (OPENROUTER_KEY && !opts.claudeOnly) {
    try {
      const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
        method: "POST",
        headers: { authorization: `Bearer ${OPENROUTER_KEY}`, "content-type": "application/json" },
        body: JSON.stringify({
          model: DEEPSEEK_MODEL,
          max_tokens: 6000,
          temperature: 0,
          reasoning: { enabled: false },
          provider: { zdr: true, data_collection: "deny" },
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        }),
        signal: AbortSignal.timeout(25_000),
      });
      const j = (await r.json()) as { choices?: { message?: { content?: string } }[]; usage?: { prompt_tokens?: number; completion_tokens?: number }; error?: { message?: string } };
      addSpend(j.usage, DEEPSEEK_MODEL);
      if (!r.ok) {
        log("ask openrouter refused", r.status, j?.error?.message ?? "");
        return null;
      }
      return j.choices?.[0]?.message?.content ?? null;
    } catch (e) {
      log("ask openrouter failed", String(e));
    }
  }

  return null;
}

const callAgentOpenRouter = (system: string, messages: { role: string; content: unknown }[], tools: unknown[], finish?: string) =>
  agentOpenRouter({ key: OPENROUTER_KEY, model: DEEPSEEK_MODEL, onUsage: (u) => addSpend(u, DEEPSEEK_MODEL), log }, system, messages, tools, finish);

/** One tool-calling turn for the Database chat agent: Anthropic primary, automatic fallback to OpenRouter DeepSeek. */
const callAgentModel: AgentModelCaller = async ({ system, messages, tools, finish }) => {
  const m1 = agentModel();
  if (!KEY && !OPENROUTER_KEY) return null;
  if (spend.day === today() && spend.usd >= DAILY_USD) return null;
  if (KEY && !PREFER_OPENROUTER && !claudeOut()) {
    try {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: m1, max_tokens: 4096, system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }], messages: cacheLast(messages), tools }),
        signal: AbortSignal.timeout(25_000),
      });
      if (r.status >= 500) throw new Error(String(r.status));
      const j = (await r.json()) as AgentModelResponse & { error?: { message?: string } };
      addSpend(j.usage, m1);
      if (r.ok) return j;
      log("agent refused", r.status, j?.error?.message ?? "");
      noteClaude(r.status, j?.error?.message ?? "");
    } catch (e) {
      log("agent failed", String(e));
      noteClaudeError(e);
    }
  }
  return callAgentOpenRouter(system, messages, tools, finish);
};

/**
 * One turn for the query agent (agent2.ts). Thinking is on (adaptive is the only mode this
 * model takes; no temperature, it is refused). The system text, which holds the table
 * description, is the same for every search until the cards reload, so it is cached together
 * with the tools. A refusal or any failure answers null and the caller falls back.
 */
const callAgent2Model: AgentModelCaller = async ({ system, messages, tools, finish }) => {
  const m2 = agent2Model();
  if (!KEY && !OPENROUTER_KEY) return null;
  if (spend.day === today() && spend.usd >= DAILY_USD) return null;
  if (KEY && !PREFER_OPENROUTER && !claudeOut()) {
    try {
      const r = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        headers: { "x-api-key": KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({
          model: m2,
          max_tokens: 16000,
          thinking: { type: "adaptive" },
          output_config: { effort: agent2Effort() },
          system: [{ type: "text", text: system, cache_control: { type: "ephemeral" } }],
          messages: cacheLast(messages),
          tools,
        }),
        signal: AbortSignal.timeout(45_000),
      });
      if (r.status >= 500) throw new Error(String(r.status));
      const j = (await r.json()) as AgentModelResponse & { error?: { message?: string } };
      addSpend(j.usage, m2);
      if (r.ok && j.stop_reason !== "refusal") return j;
      log("agent2 refused", r.status, j?.error?.message ?? j.stop_reason ?? "");
      noteClaude(r.status, j?.error?.message ?? "");
    } catch (e) {
      log("agent2 failed", String(e));
      noteClaudeError(e);
    }
  }
  return callAgentOpenRouter(system, messages, tools, finish);
};

type Search = ReturnType<typeof createSearch>;
type Agent = ReturnType<typeof createAgent>;
let search: Search | null = null;
let agent: Agent | null = null;
let agent2: ReturnType<typeof createQueryAgent> | null = null;
// The fast path (fast.ts, 3 Dec 2026): CHIP_FAST in the dashboard or agent.env, off | test (admins) | on.
let fast: ReturnType<typeof createFast> | null = null;
const fastMode = () => (refreshSettings(), dash.fast || (process.env.CHIP_FAST || "off").trim().toLowerCase());
const lastReading = new Map<string, { at: number; reading: Reading }>();
let querier: ReturnType<typeof createQuerier> | null = null;
let tableFile = "";
let cards = 0;
let loadedAt = "";
let tableRows: number | null = null;
let cvTextRows: number | null = null;
let meaningSearch = false;
let loading: Promise<void> | null = null;
// The cards the search holds (POST /cards adds to it), and whether the next load rebuilds the agent's Postgres tables.
let cardList: any[] = [];
let cardById = new Map<string, any>();
let wantAgent = false;
// Where the cards came from at the last load: "file" also when the store was switched on but empty.
let storeNow: "postgres" | "file" = "file";
let engineNow: "postgres" | "memory" = "memory";
// Ranked lists waiting for their AI check (/check), by the search words.
const ranked = new Map<string, any>();
// Cached agent answers (15 min) so repeating the exact same prompt returns consistent results.
const agentCache = new Map<string, { at: number; r: AgentResult }>();
const AGENT_CACHE_MS = 15 * 60_000;
// The query agent's last search per chat (28 Nov 2026), kept under the chat's words so far. The next
// message (the same words plus one) finds it, so a follow-up changes that search instead of starting
// over. In memory only: after a restart the agent reads the conversation alone, which also works.
const lastSearch = new Map<string, { at: number; last: LastSearch }>();
const LAST_MS = 2 * 60 * 60_000;

// The bridge (owner, 1 Dec 2026): a question about one person reads that person's whole CV, from the disk
// copy the nightly job keeps, else straight from Cloudflare. Nothing is written (the data folder is read
// only here); a slow or refused fetch leaves the person to the table's own copy.
const R2 = r2FromEnv();
const RAW_DIR = path.join(path.dirname(FILE), "raw");
async function cvFull(ids: string[]): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!querier || !ids.length) return out;
  const a = await querier.query(`select person_id, key from cv_keys where person_id in (${ids.map((id) => `'${id.replace(/'/g, "''")}'`).join(",")})`, ids.length);
  if (!a.ok) return out;
  await Promise.all(a.rows.map(async ([id, key]) => {
    const k = String(key ?? "");
    const file = cachePath(RAW_DIR, k);
    let text: string | null = null;
    if (file) try { text = fs.readFileSync(file, "utf8"); } catch { /* not on disk */ }
    if (text == null && R2) {
      try { text = await Promise.race([r2Get(R2, k), new Promise<null>((done) => setTimeout(() => done(null), 8000))]); } catch { /* left to the table */ }
    }
    if (text) out.set(String(id), scrub(text.replace(/\s+/g, " ").trim()));
  }));
  return out;
}

/** Reads the cards line by line (the file is ~400 MB); the model's raw answer is dropped to save memory. */
/** Gender read from the first name, only where a card has none of its own (pg.ts, shared with the Stage 2 pool). */
const byName = withNameGender;

/** The cards from the chip_search database, with gender by name from its cv_rows. */
async function loadFromPg(): Promise<any[]> {
  const pool = writerPool();
  await ensureSchema(pool);
  const list = await readCards(pool);
  for (const c of list) delete c.raw;
  const byId = new Map(list.map((c) => [c.id, c]));
  let filled = 0;
  for (const r of (await pool.query("select id, g from cv_rows where g in ('f', 'm')")).rows) if (byName(byId.get(r.id), r.g)) filled++;
  log(`gender from first names: ${filled} cards`);
  return list;
}

async function load(): Promise<void> {
  const t0 = Date.now();
  let pgStore = storeIsPg();
  let pgEngine = pgStore && engineIsPg();
  let pgCount = 0;
  let list: any[] = [];
  if (pgEngine) {
    try {
      const pool = writerPool();
      await ensureSchema(pool);
      pgCount = await countCards(pool);
      // A store filled before Stage 2 gets its title words and text once (about a minute at 96k cards).
      const filled = pgCount >= 1000 ? await fillDerivedIfEmpty(pool) : 0;
      if (filled) log(`title words and text built for ${filled} cards`);
      if (pgCount < 1000) {
        log(`the Postgres store holds ${pgCount} cards - reading the cards file instead`);
        pgStore = false;
        pgEngine = false;
      }
    } catch (e) {
      log("the Postgres store could not be read", String(e));
      pgStore = false;
      pgEngine = false;
    }
  } else if (pgStore) {
    list = await loadFromPg().catch((e) => { log("the Postgres store could not be read", String(e)); return []; });
    // An empty or unreadable store (switched on before the first import finished) must not empty the search:
    // the cards file answers, as before the switch (8 Dec 2026).
    if (list.length < 1000) {
      log(`the Postgres store holds ${list.length} cards - reading the cards file instead`);
      pgStore = false;
      list = [];
    }
  }
  storeNow = pgStore ? "postgres" : "file";
  engineNow = pgEngine ? "postgres" : "memory";
  if (!pgStore) {
    const rl = readline.createInterface({ input: fs.createReadStream(FILE, "utf8"), crlfDelay: Infinity });
    for await (const line of rl) {
      if (!line) continue;
      try {
        const c = JSON.parse(line);
        delete c.raw;
        list.push(c);
      } catch { /* a broken line is skipped, never the whole file */ }
    }
    // Gender read from first names (gender.ts, written by build.ts), only where a card has none of its own:
    // the backup search and the first agent read the cards, so "female only" reaches them too.
    try {
      const byId = new Map(list.map((c) => [c.id, c]));
      let filled = 0;
      for (const l of fs.readFileSync(path.join(path.dirname(FILE), "name-gender.jsonl"), "utf8").split("\n")) {
        if (!l) continue;
        const { id, g } = JSON.parse(l);
        if (byName(byId.get(id), g)) filled++;
      }
      log(`gender from first names: ${filled} cards`);
    } catch { /* no file yet: the cards keep their own */ }
  }
  cardList = pgEngine ? [] : list;
  cardById = pgEngine ? new Map() : new Map(list.map((c) => [String(c.id), c]));
  const cardFetcher = pgEngine ? { byIds: (ids: string[]) => cardsByIds(writerPool(), ids), wordScan: (must: string[], any: string[], limit: number) => wordScan(writerPool(), must, any, limit) } : list;
  search = createSearch(pgEngine ? { cardsFor: (q) => poolCards(writerPool(), q) } : list, ask);
  agent = createAgent(cardFetcher, search, callAgentModel);
  agentCache.clear();
  cards = pgEngine ? pgCount : list.length;
  loadedAt = new Date().toISOString();
  log(`loaded ${cards} cards (${engineNow}) in ${Date.now() - t0} ms`);
  // 28 Nov 2026: the same cards as a table the query agent searches (table.ts, agent2.ts).
  // Built into a file in the container's own temp folder, which the query worker opens
  // read-only (query.ts); the old file goes once the new one is in use.
  // Built by table-build.ts in a process of its own: with the CV text and its word index it is
  // many seconds of work that would otherwise hold every search. Until it is ready the table
  // from the last load (if any) keeps answering.
  // A child process's answer: the SQLite file build (table-build.ts) or the Postgres one (agent-build.ts).
  const child = <T,>(script: string, args: string[]) => new Promise<T>((done, fail) => {
    const c = fork(fileURLToPath(new URL(script, import.meta.url)), args, { stdio: ["ignore", "inherit", "inherit", "ipc"] });
    // 30 minutes (8 Dec 2026): the Postgres rebuild took 9.5 of the old 10 on the server. The old tables answer until
    // the swap, so a slow build harms nothing; a killed one leaves the chat without the night's changes.
    const timer = setTimeout(() => { c.kill("SIGKILL"); fail(new Error("the build took over 30 minutes")); }, 30 * 60_000);
    c.once("message", (m) => { clearTimeout(timer); done(m as T); });
    c.once("error", (e) => { clearTimeout(timer); fail(e); });
    c.once("exit", (code) => { if (code) { clearTimeout(timer); fail(new Error(`the build ended with code ${code}`)); } });
  });
  try {
    let built: { rows: number; names: number; cvRows: number; tables: string; note: string; ms: number };
    const old = { querier, tableFile };
    if (pgStore) {
      // The tables are rebuilt when the nightly run asks (?agent=1) or have never been built; a restart reuses them.
      const rebuild = wantAgent || !(await agentTablesExist(writerPool()));
      wantAgent = false;
      const b = rebuild ? await child<{ rows: number; names: number; cvRows: number; ms: number }>("./agent-build.ts", []) : null;
      const query = pgQuerier(readerPool());
      querier = { query, close: () => {} };
      tableFile = "";
      const n = await query("select (select count(*) from people), (select count(*) from people where name is not null), (select count(*) from cv_text)");
      const [rows, names, cvRows] = n.ok ? n.rows[0].map(Number) : [0, 0, 0];
      built = { rows, names, cvRows, tables: await describeTableWith(query), note: b ? "rebuilt in Postgres" : "Postgres, as built before", ms: b?.ms ?? 0 };
    } else {
      const file = path.join(os.tmpdir(), `chip-table-${Date.now()}.db`);
      built = await child("./table-build.ts", [FILE, CVTEXT_FILE, file]);
      querier = createQuerier(file);
      tableFile = file;
    }
    // The chip search's own scoring, for the agent to order a big list with (agent2.ts Extras).
    const scorer = search;
    const similar = createSimilar();
    const rank = async (ids: Set<string>, job: string, max = 60) => {
      const r = await scorer!([job], { inspect: false, keepAll: true, ids: [...ids] });
      const hits = (r.all as any[]).filter((h) => ids.has(h.card.id));
      return { placed: hits.length, hits: hits.slice(0, max).map((h) => ({ id: h.card.id, score: h.score, why: h.why })) };
    };
    const employers = companyIndex(pgEngine ? await distinctCompanies(writerPool()) : list.flatMap((c) => (Array.isArray(c.jobs) ? c.jobs.map((j: any) => String(j?.company ?? "")) : [])));
    fast = createFast({ ask, query: querier.query, rank, employers, cvText: built.cvRows > 0, pg: pgStore });
    agent2 = createQueryAgent(cardFetcher, querier.query, built.tables, callAgent2Model, {
      rank,
      ...(similar ? { similar } : {}),
      cvFull: async (ids) => cvFull(ids),
    });
    meaningSearch = !!similar;
    tableRows = built.rows;
    cvTextRows = built.cvRows;
    old.querier?.close();
    if (old.tableFile) fs.rm(old.tableFile, { force: true, maxRetries: 10, retryDelay: 200 }, () => {});
    log(`table built: ${tableRows} people, ${built.names} with a name, ${cvTextRows} with CV text, in ${built.ms} ms${built.note ? ` (${built.note})` : ""}`);
  } catch (e) {
    log("table not built", String(e));
  }
}
const reload = () => (loading ??= load().catch((e) => log("load failed", String(e))).finally(() => { loading = null; }));

/** What the Database chat needs: ids and the reasons, never a name, email or phone (cards hold none). */
function answer(r: any, max = 200) {
  return {
    ok: true,
    total: r.hits.length,
    removed: r.removed.length,
    hits: r.hits.slice(0, max).map((h: any) => ({ id: h.card.id, score: h.score, why: h.why, ai: h.ai ?? null, aiWhy: h.aiWhy ?? "", gender: h.card.gender ?? null })),
    // Near matches for a short list: those the AI check turned down first (their title fits), then
    // those outside a strict part of the request.
    near: [...r.removed, ...(r.near ?? [])].slice(0, 60).map((h: any) => ({ id: h.card.id, score: h.score, why: h.aiWhy ? [h.aiWhy] : h.why, ai: h.ai ?? null, aiWhy: h.aiWhy ?? "", gender: h.card.gender ?? null })),
    job: r.job,
    not: r.not,
    industry: r.industry,
    level: r.level,
    mustQuals: r.mustQuals ?? [],
    years: r.years,
    holders: r.holders,
    missing: r.missing,
    ai: r.ai,
    ms: Math.round(r.ms),
  };
}

/**
 * POST /cards (8 Dec 2026): one card built from a CV the backend has just read (convex/search/chipCard.ts), so
 * the person is found the same day, not after the next night. Haiku only. It goes into the store as an
 * "extraction" card (the nightly run never replaces it), the agent's tables and the search in memory.
 * The service's only write, so it needs the shared secret (CHIP_CARD_SECRET in db.env and in the backend).
 */
const CARD_SECRET = (process.env.CHIP_CARD_SECRET || "").trim();
async function newCard(secret: unknown, b: any): Promise<{ code: number; body: unknown }> {
  if (CARD_SECRET.length < 16 || secret !== CARD_SECRET) return { code: 401, body: { ok: false, message: "Not allowed." } };
  if (storeNow !== "postgres") return { code: 503, body: { ok: false, message: "Cards are built here only with the Postgres store (CHIP_STORE=postgres)." } };
  const id = typeof b?.id === "string" ? b.id.trim() : "";
  const text = typeof b?.cvText === "string" ? b.cvText : "";
  if (!/^[a-z0-9]{10,40}$/i.test(id) || text.trim().length < 50) return { code: 400, body: { ok: false, message: "A candidate id and the CV's text are needed." } };
  const rec = b.record && typeof b.record === "object" ? b.record : {};
  const date = typeof b.cvDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(b.cvDate) ? b.cvDate : new Date().toISOString().slice(0, 10);
  // A card already built (16 Dec 2026, the CV import: pastWork/cvSave sends the card made at the
  // read, so no AI is asked here). Anything else is built from the CV with Haiku as before.
  const built = b.card && typeof b.card === "object" && Array.isArray(b.card.jobs) && Array.isArray(b.card.roles) ? b.card : null;
  const answer = built ? null : await ask(PROFILE_SYSTEM, profileUser(text, date), { claudeOnly: true });
  if (!built && answer == null) return { code: 502, body: { ok: false, message: "The card could not be built now; the nightly run builds it." } };
  const c = built ? { ...built, id, builtAt: new Date().toISOString() } : cardOf({ id, text, date, c: rec }, answer!);
  // A built card's place was read before the record existed: check it against the record's town and the CV's
  // address as every other card is (16 Dec 2026: 22 of the first 200 import cards held only "Sri Lanka").
  if (built) correctPlace(c, { text, c: rec });
  const pool = writerPool();
  await upsertCards(pool, [c], "extraction");
  const name = typeof rec.fullName === "string" && rec.fullName.trim() && rec.fullName.trim() !== "Unnamed candidate" ? rec.fullName.trim().slice(0, 120) : undefined;
  const g = genderOfName(name, {});
  const extra = { id, t: searchText(rec, Array.isArray(b.jobs) ? b.jobs : undefined, text), n: name, ...(g ? { g } : {}), e: typeof rec.hasEmail === "boolean" ? rec.hasEmail : undefined, p: rec.hasPhone === true, k: typeof rec.rawTextKey === "string" && rec.rawTextKey ? rec.rawTextKey : undefined };
  await upsertCvRows(pool, [extra]);
  try { if (await agentTablesExist(pool)) await upsertPerson(pool, c, extra); } catch (e) { log("card: the agent's tables were not updated (the next rebuild has it)", String(e)); }
  if (engineNow === "memory") {
    const i = cardList.findIndex((x) => x.id === id);
    if (i >= 0) cardList[i] = c; else cardList.push(c);
    cardById.set(String(id), c);
    search?.add(c);
    agent?.add(c);
    agent2?.add(c);
    cards = cardList.length;
  } else {
    cards = await countCards(pool);
  }
  agentCache.clear();
  log(`card built at extraction${c.searchable ? "" : " (not searchable)"}`);
  return { code: 200, body: { ok: true, builtAt: c.builtAt } };
}

const send = (res: http.ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};

const server = http.createServer(async (req, res) => {
  try {
    if (req.method === "GET" && req.url === "/health") return send(res, 200, { ok: !!search, store: storeNow, engine: engineNow, cards, loadedAt, tableRows, cvTextRows, meaningSearch, agent2: agent2 ? AGENT2_MODE || "off" : "not built", agentModel: agentModel(), agent2Model: agent2Model(), agent2Effort: agent2Effort(), fast: fastMode(), settingsFrom: Object.keys(dash).length ? "dashboard" : "agent.env", spendUsd: spend.day === today() ? Number(spend.usd.toFixed(3)) : 0 });
    if (req.method === "POST" && (req.url === "/reload" || req.url === "/reload?agent=1")) { if (req.url.endsWith("agent=1")) wantAgent = true; reload(); return send(res, 202, { ok: true }); }
    if (req.method !== "POST" || (req.url !== "/search" && req.url !== "/check" && req.url !== "/agent" && req.url !== "/cards" && req.url !== "/facts")) return send(res, 404, { ok: false, message: "Not found." });
    let raw = "";
    // A card's CV text is up to 150,000 characters (the extraction's cap); a search is far shorter.
    const most = req.url === "/cards" ? 400_000 : MAX_CHARS * 8;
    for await (const chunk of req) { raw += chunk; if (raw.length > most) return send(res, 413, { ok: false, message: req.url === "/cards" ? "That CV is too long." : "That search is too long." }); }
    const body = JSON.parse(raw || "{}");
    if (req.url === "/cards") {
      const status = await newCard(req.headers["x-chip-secret"], body);
      return send(res, status.code, status.body);
    }
    if (req.url === "/facts") {
      if (!search && engineNow !== "postgres") return send(res, 503, { ok: false, message: "The cards are still loading." });
      const status = await answerFacts(body, async (ids) => {
        if (engineNow === "postgres" || storeNow === "postgres") return cardsWithTextByIds(writerPool(), ids);
        const out = new Map<string, { card: any; cvText?: string | null }>();
        let texts = new Map<string, string>();
        if (querier && ids.some((id) => { const c = cardById.get(id); return c && (!c.place || String(c.place).startsWith("c-")); })) {
          const q = await querier.query(`select person_id, body from cv_text where person_id in (${ids.map((id) => `'${id.replace(/'/g, "''")}'`).join(",")})`, ids.length).catch(() => null);
          if (q?.ok) texts = new Map(q.rows.map(([pid, b]) => [String(pid), String(b ?? "")]));
        }
        for (const id of ids) {
          const c = cardById.get(id);
          if (c) out.set(id, { card: c, cvText: texts.get(id) ?? null });
        }
        return out;
      });
      return send(res, status.code, status.body);
    }
    const turns = (Array.isArray(body.turns) ? body.turns : []).map((t: unknown) => String(t ?? "").trim()).filter(Boolean).slice(-MAX_TURNS);
    if (!turns.length) return send(res, 400, { ok: false, message: "Say who you are looking for." });
    if (!search || !agent) return send(res, 503, { ok: false, message: "The cards are still loading." });
    const key = turns.join("\n");
    if (req.url === "/agent") {
      if (process.env.C141_CHIP_AGENT === "off") return send(res, 503, { ok: false, message: "Agent disabled." });
      const currentIds = Array.isArray(body.currentIds) ? body.currentIds.map(String).filter(Boolean).slice(0, 40) : [];
      const genders = body.genders && typeof body.genders === "object" ? body.genders : {};
      const names: Record<string, string> = {};
      if (body.names && typeof body.names === "object") for (const id of currentIds) if (typeof body.names[id] === "string") names[id] = body.names[id].slice(0, 80);
      const wantGender = body.wantGender === "female" || body.wantGender === "male" ? body.wantGender : null;
      const limit = Number.isFinite(Number(body.limit)) && Number(body.limit) > 0 ? Math.min(200, Math.round(Number(body.limit))) : null;
      // The query agent when it is switched on; if it cannot answer, the first agent does, so the chat is never worse off.
      const v2 = !!agent2 && (AGENT2_MODE === "on" || (AGENT2_MODE === "test" && body.v2 === true));
      // 2 Dec 2026: answers and the last search are kept per chat. A new chat with the same first message got the
      // last chat's answer back at once, good or bad, for 15 minutes (TAs deleted and retried 3-4 times).
      const chatId = typeof body.chatId === "string" ? body.chatId.slice(0, 80) : "";
      const cacheKey = JSON.stringify({ chatId, turns, currentIds, wantGender, limit, g: Object.keys(genders).length, n: Object.keys(names).length, v2 });
      const cached = agentCache.get(cacheKey);
      if (cached && Date.now() - cached.at < AGENT_CACHE_MS) return send(res, 200, cached.r);
      const lastKey = chatId ? `chat:${chatId}` : key;
      const before = lastSearch.get(chatId ? lastKey : turns.slice(0, -1).join("\n"));
      const tSearch = Date.now();
      // The fast path first when it is on; a prompt it cannot answer as a list (or any failure) goes to the query agent.
      const useFast = !!fast && (fastMode() === "on" || (fastMode() === "test" && body.v2 === true));
      const lastR = useFast ? lastReading.get(lastKey) : undefined;
      const rf = useFast ? await fast!({ turns, wantGender, limit, last: lastR && Date.now() - lastR.at < LAST_MS ? lastR.reading : null }).catch((e) => { log("fast failed", String(e)); return null; }) : null;
      if (rf) {
        if (lastReading.size > 500) lastReading.clear();
        lastReading.set(lastKey, { at: Date.now(), reading: rf.reading });
      }
      const r2 = rf ? null : v2 ? await agent2!({ turns, currentIds, genders, names, wantGender, limit, last: before && Date.now() - before.at < LAST_MS ? before.last : null }) : null;
      if (r2?.last) {
        if (lastSearch.size > 500) lastSearch.clear();
        lastSearch.set(lastKey, { at: Date.now(), last: r2.last });
      }
      const r = rf ?? r2 ?? (await agent({ turns, currentIds, genders, names, wantGender, limit }));
      // One line per search, so a slow or unfinished one can be read afterwards (1 Dec 2026: no trace of a
      // "ran out of time" run). No words of the search, only its shape.
      if (v2) log(`agent2: ${r2 ? `${r2.steps} rounds, ${r2.ms} ms, ${r2.candidates.length} people${r2.unfinished ? ", unfinished" : ""}` : "no answer"}, ${turns.length} messages, ${claudeOut() ? "DeepSeek" : "Claude first"}`);
      keepSearchLine(searchLogLine({ turns, agent: rf ? "fast" : r2 ? "query agent" : r ? "first agent" : "none", r, ms: Date.now() - tSearch }));
      if (!r) return send(res, 502, { ok: false, message: "Agent could not answer." });
      // An unfinished answer is not kept: its reply says "ask again", which must search again.
      if (!(r as { unfinished?: boolean }).unfinished) {
        if (agentCache.size > 100) agentCache.clear();
        agentCache.set(cacheKey, { at: Date.now(), r });
      }
      return send(res, 200, r);
    }
    if (req.url === "/check") {
      // The AI check over the people the caller kept (26 Nov 2026: men removed by name for
      // "female only" before the check, so the check is spent on the right people).
      const held = ranked.get(key);
      if (!held) return send(res, 409, { ok: false, message: "Search first." });
      const byId = new Map(held.all.map((h: any) => [h.card.id, h]));
      const list = (Array.isArray(body.ids) ? body.ids : []).map((id: unknown) => byId.get(String(id))).filter(Boolean);
      const genders = body.genders && typeof body.genders === "object" ? body.genders : {};
      const c = await search.checkAll(key, list, genders);
      return send(res, 200, answer({ ...held, hits: c.final, removed: c.removed }));
    }
    if (body.inspect === false) {
      // Ranked, no AI check yet: the caller narrows the list and asks /check.
      const r = await search(turns, { inspect: false });
      if (ranked.size > 50) ranked.clear();
      ranked.set(key, r);
      return send(res, 200, answer({ ...r, hits: r.all }, 400));
    }
    return send(res, 200, answer(await search(turns)));
  } catch (e) {
    log("search failed", String(e));
    return send(res, 500, { ok: false, message: "The search failed." });
  }
});

server.listen(PORT, () => log(`chip search on :${PORT}, cards ${FILE}`));
reload();
