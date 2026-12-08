/**
 * Old against new (8 Dec 2026): the same requests to two chip-search services
 * and the top 10 of each side by side - the check before CHIP_STORE=postgres
 * goes live (Stage 1) and before the search reads from Postgres (Stage 2).
 * Run by compare.sh, which starts the two services; it prints ids, counts and
 * overlaps only, never a name or a reply.
 *
 *   node compare.ts <url A> <url B> search [requests file]
 *     /search without its AI check, both services without AI keys: the word
 *     rules alone, so the two lists must be the same. Exit 1 when any differs.
 *   node compare.ts <url A> <url B> agent [requests file]
 *     the Database chat (/agent, the query agent). Its AI answers differently
 *     run to run, so A is asked twice: a request is flagged only when A and B
 *     share clearly fewer people than A shares with itself.
 */
import fs from "node:fs";
import { fileURLToPath } from "node:url";

export type Side = { ok: boolean; ids: string[]; total: number | null; error?: string };

/** One request's two answers: identical top 10, how many of the top 10 both hold, and the totals. */
export function diffTop(a: Side, b: Side, n = 10) {
  const ta = a.ids.slice(0, n), tb = b.ids.slice(0, n);
  const shared = ta.filter((id) => tb.includes(id)).length;
  return { same: a.ok && b.ok && ta.join() === tb.join() && a.total === b.total, shared, of: Math.max(ta.length, tb.length) };
}

/**
 * The ids best first, equal scores by id: the file and the database hold the cards in a different order, and the
 * search keeps that order among equals - not a difference between the two.
 */
export const byScore = (hits: { id: unknown; score?: unknown }[]) =>
  [...hits].sort((x, y) => Number(y.score ?? 0) - Number(x.score ?? 0) || String(x.id).localeCompare(String(y.id))).map((h) => String(h.id));

/** The requests: one a line, ">>" between the messages of one chat, "#" lines and blanks skipped. */
export function readRequests(text: string): string[][] {
  return text.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith("#")).map((l) => l.split(">>").map((t) => t.trim()).filter(Boolean));
}

async function post(url: string, body: unknown): Promise<any> {
  const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(180_000) });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${r.status} ${j?.message ?? ""}`.trim());
  return j;
}

async function ask(base: string, mode: string, turns: string[], chat: string): Promise<Side> {
  try {
    if (mode === "search") {
      const j = await post(`${base}/search`, { turns, inspect: false });
      return { ok: true, ids: byScore(j.hits ?? []), total: j.total ?? null };
    }
    const j = await post(`${base}/agent`, { turns, v2: true, chatId: chat });
    return { ok: true, ids: (j.candidates ?? []).map((c: any) => String(c.id)), total: j.total ?? (j.candidates ?? []).length };
  } catch (e) {
    return { ok: false, ids: [], total: null, error: e instanceof Error ? e.message : String(e) };
  }
}

async function main() {
  const [a, b, mode = "search", file] = process.argv.slice(2);
  if (!a || !b || !["search", "agent"].includes(mode)) {
    console.log("usage: node compare.ts <url A> <url B> search|agent [requests file]");
    process.exit(2);
  }
  const requests = readRequests(fs.readFileSync(file || fileURLToPath(new URL("./compare-requests.txt", import.meta.url)), "utf8"));
  console.log(`${requests.length} requests, ${mode}: A ${a}  B ${b}`);
  let same = 0, flagged = 0, failed = 0;
  for (const [i, turns] of requests.entries()) {
    const label = `${String(i + 1).padStart(2)}. ${turns.join(" >> ").slice(0, 60)}`;
    const run = Date.now();
    const [sa, sb, again] = await Promise.all([
      ask(a, mode, turns, `cmp-a-${run}-${i}`),
      ask(b, mode, turns, `cmp-b-${run}-${i}`),
      mode === "agent" ? ask(a, mode, turns, `cmp-a2-${run}-${i}`) : Promise.resolve(null),
    ]);
    if (!sa.ok || !sb.ok || (again && !again.ok)) {
      failed++;
      console.log(`FAILED ${label}  A: ${sa.error ?? "ok"}  B: ${sb.error ?? "ok"}${again && !again.ok ? `  A again: ${again.error}` : ""}`);
      continue;
    }
    const d = diffTop(sa, sb);
    if (mode === "search") {
      if (d.same) same++;
      console.log(`${d.same ? "same  " : "DIFFER"} ${label}  total ${sa.total}/${sb.total}, top 10 shared ${d.shared}/${d.of}`);
      continue;
    }
    // The agent: B is flagged when it shares 3 or more fewer of the top 10 with A than A shares with itself.
    const noise = diffTop(sa, again!);
    const off = noise.shared - d.shared >= 3;
    if (off) flagged++; else same++;
    console.log(`${off ? "CHECK " : "ok    "} ${label}  A-B shared ${d.shared}/${d.of}, A-A shared ${noise.shared}/${noise.of}, found ${sa.total}/${sb.total}`);
  }
  console.log(`\n${same} of ${requests.length} ${mode === "search" ? "identical" : "within the agent's own variation"}, ${mode === "search" ? requests.length - same - failed : flagged} ${mode === "search" ? "different" : "to check by hand"}, ${failed} failed`);
  process.exit(same === requests.length ? 0 : 1);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) await main();
