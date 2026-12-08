/**
 * Stage 2 Postgres card pool (8 Dec 2026): when CHIP_ENGINE=postgres, no cards
 * are held in memory. Each search narrows candidates in SQL using
 * `agent.people_titles` (GIN on normalized title words) and `agent.people`
 * (role, gender, age), then fetches only the matching `card` jsonb rows
 * (capped at 20,000) for ranking.
 */
import type pg from "pg";

export const engineIsPg = () => (process.env.CHIP_ENGINE || "").trim().toLowerCase() === "postgres";

const POOL_MAX = 20_000;

export type PoolQuery = {
  nameWords: string[][];
  rolesKept: string[];
  keepAll?: boolean;
  ids?: string[];
  gender?: "male" | "female" | null;
};

export async function countCards(pool: pg.Pool): Promise<number> {
  const r = await pool.query("select count(*) as n from cards");
  return Number(r.rows[0]?.n ?? 0);
}

export async function cardsByIds(pool: pg.Pool, ids: string[]): Promise<Map<string, any>> {
  const clean = [...new Set(ids.map(String).filter(Boolean))];
  const out = new Map<string, any>();
  if (!clean.length) return out;
  const r = await pool.query("select id, card from cards where id = any($1::text[])", [clean]);
  for (const row of r.rows) out.set(String(row.id), row.card);
  return out;
}

export async function distinctCompanies(pool: pg.Pool): Promise<string[]> {
  const r = await pool.query("select distinct company from agent.jobs where company is not null and company <> ''");
  return r.rows.map((x) => String(x.company));
}

export async function poolCards(pool: pg.Pool, q: PoolQuery): Promise<any[]> {
  if (q.keepAll && q.ids?.length) {
    return [...(await cardsByIds(pool, q.ids)).values()];
  }
  if (!q.nameWords.length && !q.rolesKept.length) {
    return [];
  }

  const params: unknown[] = [];
  const branches: string[] = [];

  for (const nw of q.nameWords) {
    if (!nw.length) continue;
    params.push(nw);
    branches.push(`select pt.person_id as id from agent.people_titles pt where pt.words @> $${params.length}::text[]`);
  }
  if (q.rolesKept.length) {
    params.push(q.rolesKept);
    branches.push(`select p.id from agent.people p where p.role = any($${params.length}::text[])`);
  }
  if (!branches.length) return [];

  let sql = `select c.card from cards c join (select distinct id from (${branches.join(" union all ")}) u) m on m.id = c.id`;
  const where: string[] = [];
  if (q.gender) {
    params.push(q.gender);
    where.push(`(c.card->>'gender' is null or c.card->>'gender' = $${params.length})`);
  }
  if (where.length) sql += ` where ${where.join(" and ")}`;
  params.push(POOL_MAX);
  sql += ` limit $${params.length}`;

  const r = await pool.query(sql, params);
  return r.rows.map((row) => row.card);
}
