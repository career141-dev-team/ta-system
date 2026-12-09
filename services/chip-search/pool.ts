/**
 * Stage 2 (8 Dec 2026, CHIP_ENGINE=postgres together with CHIP_STORE=postgres): no cards are held in memory.
 * Each search fetches only the people its keep rule would keep (chipSearch.ts CardPoolQuery):
 *   - a title now or before holding all the words of one of the job's names (card_titles, built from every
 *     card in the store - pg.ts cardDerived - so nobody the in-memory search sees is missing);
 *   - or one of the kept roles, from the card's own roles (all of them, as the in-memory search reads them);
 *   - everyone, when no job and no role was read;
 *   - only the given ids, for a list chosen elsewhere.
 * Every card comes with its gender read from the first name, as the in-memory cards get it at load.
 * The order is fixed (by id): equal scores then come out the same way on every run.
 */
import type pg from "pg";
import { withNameGender } from "./pg";

export const engineIsPg = () => (process.env.CHIP_ENGINE || "").trim().toLowerCase() === "postgres";

export type PoolQuery = { nameWords: string[][]; rolesKept: string[]; everyone: boolean; keepAll?: boolean; ids?: string[] };

// shortcut: past this many the rest are left out (logged); raise it, or narrow by place in SQL, if a search ever reaches it.
const POOL_MAX = 40_000;

const cardsOf = (rows: { card: any; g: unknown }[]) => rows.map((r) => { withNameGender(r.card, r.g); return r.card; });
const SELECT = "select c.card, r.g from cards c left join cv_rows r on r.id = c.id";

export async function countCards(pool: pg.Pool): Promise<number> {
  const r = await pool.query("select count(*) as n from cards");
  return Number(r.rows[0]?.n ?? 0);
}

export async function cardsByIds(pool: pg.Pool, ids: string[]): Promise<Map<string, any>> {
  const clean = [...new Set(ids.map(String).filter(Boolean))];
  const out = new Map<string, any>();
  if (!clean.length) return out;
  for (const c of cardsOf((await pool.query(`${SELECT} where c.id = any($1::text[])`, [clean])).rows)) out.set(String(c.id), c);
  return out;
}

export async function cardsWithTextByIds(pool: pg.Pool, ids: string[]): Promise<Map<string, { card: any; cvText: string | null }>> {
  const clean = [...new Set(ids.map(String).filter(Boolean))];
  const out = new Map<string, { card: any; cvText: string | null }>();
  if (!clean.length) return out;
  const rows = (await pool.query("select c.card, r.g, r.t from cards c left join cv_rows r on r.id = c.id where c.id = any($1::text[])", [clean])).rows;
  for (const r of rows) {
    withNameGender(r.card, r.g);
    out.set(String(r.card.id), { card: r.card, cvText: typeof r.t === "string" ? r.t : null });
  }
  return out;
}

export async function distinctCompanies(pool: pg.Pool): Promise<string[]> {
  const r = await pool.query("select j ->> 'company' as company from cards, jsonb_array_elements(case when jsonb_typeof(card -> 'jobs') = 'array' then card -> 'jobs' else '[]'::jsonb end) j where coalesce(j ->> 'company', '') <> ''");
  return r.rows.map((x) => String(x.company));
}

// One "everyone" search at a time: it is the one that fetches every card.
let everyoneLine: Promise<unknown> = Promise.resolve();

export async function poolCards(pool: pg.Pool, q: PoolQuery): Promise<any[]> {
  if (q.keepAll && q.ids?.length) return [...(await cardsByIds(pool, q.ids)).values()];
  if (q.everyone || (q.keepAll && !q.ids?.length)) {
    const run = everyoneLine.then(async () => cardsOf((await pool.query(`${SELECT} order by c.id`)).rows));
    everyoneLine = run.catch(() => undefined);
    return run;
  }
  const params: unknown[] = [];
  const branches: string[] = [];
  for (const nw of q.nameWords) {
    if (!nw.length) continue;
    params.push(nw);
    branches.push(`select id from card_titles where words @> $${params.length}::text[]`);
  }
  if (q.rolesKept.length) {
    params.push(q.rolesKept);
    branches.push(`select id from cards where card -> 'roles' ?| $${params.length}::text[]`);
  }
  if (!branches.length) return [];
  params.push(POOL_MAX + 1);
  const rows = (await pool.query(`${SELECT} where c.id in (${branches.join(" union ")}) order by c.id limit $${params.length}`, params)).rows;
  if (rows.length > POOL_MAX) console.warn(`[chip-search] a search kept over ${POOL_MAX} people; the rest are left out`);
  return cardsOf(rows.slice(0, POOL_MAX));
}

/**
 * The backup agent's word scan (agent.ts search_cv_text) over every card: each must word, and one of the any
 * words, anywhere in the card's text. Fetches a few over the limit so a gender check after still fills it.
 */
export async function wordScan(pool: pg.Pool, must: string[], any: string[], limit: number): Promise<any[]> {
  const like = (ws: string[]) => ws.map((w) => `%${w.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
  const where = ["true"];
  const params: unknown[] = [];
  if (must.length) { params.push(like(must)); where.push(`b.blob like all ($${params.length}::text[])`); }
  if (any.length) { params.push(like(any)); where.push(`b.blob like any ($${params.length}::text[])`); }
  params.push(limit * 3);
  return cardsOf((await pool.query(`${SELECT} join card_blobs b on b.id = c.id where ${where.join(" and ")} order by c.id limit $${params.length}`, params)).rows);
}
