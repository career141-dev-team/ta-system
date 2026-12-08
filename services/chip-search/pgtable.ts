/**
 * The query agent's tables in Postgres (8 Dec 2026), replacing the throwaway
 * SQLite copy (table.ts buildTable) when CHIP_STORE=postgres. Same tables,
 * same columns, same rows (rowsFor / applyExtra in table.ts), so the agent's
 * SQL and the fast path need no change beyond the dialect notes. Text columns
 * are citext: LIKE ignores case, as SQLite's did.
 *
 * A full build goes into the schema "agent_new" and is swapped in for "agent"
 * in one step, so a search never reads half a table. One new card goes
 * straight into "agent" (upsertPerson).
 */
import type pg from "pg";
import { rowsFor, applyExtra, PEOPLE_COLS, type CvExtra, type AgentRows, type PersonRow } from "./table";
import { LEVELS } from "../../convex/lib/search/lists/levels";
import { pgText } from "./pg";

type Col = [name: string, type: "text" | "citext" | "integer" | "real"];
const PEOPLE_TYPES: Record<(typeof PEOPLE_COLS)[number], Col[1]> = {
  id: "text", name: "citext", title: "citext", role: "citext", family: "citext", level: "integer", level_name: "citext",
  years: "real", age: "integer", gender: "citext", town: "citext", district: "citext", province: "citext", country: "citext",
  country_code: "text", nationality: "citext", notice_days: "integer", salary_usd_month: "real", current_company: "citext",
  has_email: "integer", has_phone: "integer", cv_date: "text", search_text: "citext", gender_from: "text",
};
const TABLES: Record<string, Col[]> = {
  people: PEOPLE_COLS.map((c) => [c, PEOPLE_TYPES[c]] as Col),
  jobs: [["person_id", "text"], ["n", "integer"], ["title", "citext"], ["company", "citext"], ["country", "citext"], ["level", "integer"], ["start", "text"], ["end", "text"], ["is_current", "integer"], ["internship", "integer"]],
  job_company_types: [["person_id", "text"], ["n", "integer"], ["type", "citext"]],
  qualifications: [["person_id", "text"], ["qual", "citext"], ["status", "citext"]],
  skills: [["person_id", "text"], ["skill", "citext"]],
  languages: [["person_id", "text"], ["language", "citext"]],
  levels: [["level", "integer"], ["name", "citext"]],
  cv_text: [["person_id", "text"], ["body", "text"]],
  cv_keys: [["person_id", "text"], ["key", "text"]],
};
const ddl = (s: string) =>
  [
    ...Object.entries(TABLES).map(([t, cols]) => {
      const body = cols.map(([n, ty]) => `"${n}" ${ty}`).join(", ");
      const extra = t === "people" ? `, primary key (id)` : t === "levels" ? ", primary key (level)" : t === "cv_text" ? ", body_tsv tsvector generated always as (to_tsvector('simple', coalesce(body, ''))) stored" : "";
      return `create table ${s}.${t} (${body}${extra});`;
    }),
    `create table ${s}.people_titles (person_id text, words text[], now integer);`,
  ].join("\n");
// table.ts INDEXES, plus the CV text's word index and Stage 2 title-words GIN index.
const indexes = (s: string) => `
create index on ${s}.people (province, district, town);
create index on ${s}.people (role);
create index on ${s}.jobs (person_id);
create index on ${s}.job_company_types (type);
create index on ${s}.job_company_types (person_id, n);
create index on ${s}.qualifications (qual);
create index on ${s}.qualifications (person_id);
create index on ${s}.skills (person_id);
create index on ${s}.languages (person_id);
create index on ${s}.cv_text (person_id);
create index on ${s}.cv_text using gin (body_tsv);
create index on ${s}.cv_keys (person_id);
create index on ${s}.people_titles using gin (words);
create index on ${s}.people_titles (person_id);`;

const value = (v: unknown, t: Col[1]) => (v == null ? null : t === "integer" ? Math.round(Number(v)) : t === "real" ? Number(v) : pgText(String(v)));

/** Rows into one table, 5,000 to a statement (one array per column). */
async function insert(c: pg.PoolClient | pg.Pool, schema: string, table: string, rows: unknown[][]): Promise<void> {
  const cols = TABLES[table];
  for (let i = 0; i < rows.length; i += 5000) {
    const part = rows.slice(i, i + 5000);
    await c.query(
      `insert into ${schema}.${table} (${cols.map(([n]) => `"${n}"`).join(", ")}) select * from unnest(${cols.map(([, t], j) => `$${j + 1}::${t}[]`).join(", ")})`,
      cols.map(([, t], j) => part.map((r) => value(r[j], t))),
    );
  }
}
const personValues = (p: PersonRow) => PEOPLE_COLS.map((k) => p[k]);
const reachable = (p: PersonRow) => !(p.name == null && p.has_email === 0 && p.has_phone === 0);

async function insertPeople(c: pg.PoolClient, schema: string, rs: AgentRows[]): Promise<void> {
  await insert(c, schema, "people", rs.map((r) => personValues(r.person)));
  await insertChildren(c, schema, rs);
}
/** Every row but the person's own. */
async function insertChildren(c: pg.PoolClient, schema: string, rs: AgentRows[]): Promise<void> {
  await insert(c, schema, "jobs", rs.flatMap((r) => r.jobs));
  await insert(c, schema, "job_company_types", rs.flatMap((r) => r.jct));
  await insert(c, schema, "qualifications", rs.flatMap((r) => r.quals));
  await insert(c, schema, "skills", rs.flatMap((r) => r.skills));
  await insert(c, schema, "languages", rs.flatMap((r) => r.langs));
  const titles = rs.flatMap((r) => r.titles);
  for (let i = 0; i < titles.length; i += 5000) {
    const part = titles.slice(i, i + 5000);
    await c.query(
      `insert into ${schema}.people_titles (person_id, words, now) select x.pid, string_to_array(x.w, ' '), x.n from unnest($1::text[], $2::text[], $3::integer[]) as x(pid, w, n)`,
      [part.map((r) => r[0]), part.map((r) => r[1]), part.map((r) => r[2])],
    );
  }
}

/**
 * Builds every table from the cards and the cvtext rows, then swaps it in. Same rows as buildTable with its
 * cvtext file: the extras first (town from the address, name, contact, gender by name), then the unreachable
 * (no name, no email, no phone) leave, with their CV text.
 */
export async function writeAgentTables(pool: pg.Pool, cards: AsyncIterable<any> | Iterable<any>, extras: AsyncIterable<CvExtra> | Iterable<CvExtra>): Promise<{ rows: number; names: number; cvRows: number; ms: number }> {
  const t0 = Date.now();
  const year = Date.now() / (365.25 * 864e5);
  // Only the person rows are kept (the CV text pass changes them); every other row goes in as the cards are read,
  // so 96k cards are never held at once (the build shares the service's 4 GB).
  const byId = new Map<string, PersonRow>();
  const c = await pool.connect();
  try {
    await c.query("drop schema if exists agent_new cascade; create schema agent_new;");
    await c.query(ddl("agent_new"));
    await insert(c, "agent_new", "levels", LEVELS.map((l) => [l.rank, l.label]));
    let part: AgentRows[] = [];
    const children = async () => {
      await insertChildren(c, "agent_new", part);
      part = [];
    };
    for await (const card of cards) {
      const r = rowsFor(card, year);
      // The first card for an id wins ("insert or ignore" in the SQLite build).
      if (!r || byId.has(r.person.id)) continue;
      byId.set(r.person.id, r.person);
      part.push(r);
      if (part.length >= 2000) await children();
    }
    await children();
    // CV text goes in as it is read (550 MB in all): never held whole. Rows of people who leave are deleted after.
    let any = false;
    const cv: unknown[][] = [], keys: unknown[][] = [];
    const flush = async () => { await insert(c, "agent_new", "cv_text", cv.splice(0)); await insert(c, "agent_new", "cv_keys", keys.splice(0)); };
    for await (const x of extras) {
      any = true;
      const p = x?.id ? byId.get(x.id) : undefined;
      if (!p) continue;
      applyExtra(p, x);
      if (x.t) cv.push([x.id, x.t]);
      if (typeof x.k === "string" && x.k) keys.push([x.id, x.k]);
      if (cv.length >= 2000) await flush();
    }
    await flush();
    await insert(c, "agent_new", "people", [...byId.values()].filter((p) => !any || reachable(p)).map(personValues));
    // The people who left (unreachable) take their other rows with them, as in the SQLite build.
    await c.query(["jobs", "job_company_types", "qualifications", "skills", "languages", "cv_text", "cv_keys", "people_titles"]
      // NOT EXISTS is an anti-join; NOT IN (subquery) ran as a nested scan, over 10 minutes on 564k job rows (8 Dec 2026 test).
      .map((t) => `delete from agent_new.${t} as x where not exists (select 1 from agent_new.people p where p.id = x.person_id);`).join("\n"));
    await c.query(indexes("agent_new"));
    // Read by the agent's login. CONNECT on this database is only the two chip logins (the setup revoked PUBLIC).
    await c.query("grant usage on schema agent_new to public; grant select on all tables in schema agent_new to public; analyze;");
    await c.query("begin; drop schema if exists agent cascade; alter schema agent_new rename to agent; commit;");
    const n = await c.query("select (select count(*) from agent.people) as rows, (select count(*) from agent.people where name is not null) as names, (select count(*) from agent.cv_text) as cv");
    return { rows: n.rows[0].rows, names: n.rows[0].names, cvRows: n.rows[0].cv, ms: Date.now() - t0 };
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}

/** Whether the agent's tables have been built yet. */
export async function agentTablesExist(pool: pg.Pool): Promise<boolean> {
  const r = await pool.query("select to_regclass('agent.people') is not null as ok");
  return r.rows[0].ok === true;
}

/** One person's rows replaced in the live tables (a card built at extraction). Unreachable people are only removed. */
export async function upsertPerson(pool: pg.Pool, card: any, extra?: CvExtra): Promise<boolean> {
  const id = String(card?.id ?? "");
  if (!id) return false;
  const r = rowsFor(card);
  if (r && extra) applyExtra(r.person, extra);
  const keep = !!r && (!extra || reachable(r.person));
  const c = await pool.connect();
  try {
    await c.query("begin");
    await c.query("delete from agent.people where id = $1", [id]);
    for (const t of ["jobs", "job_company_types", "qualifications", "skills", "languages", "cv_text", "cv_keys", "people_titles"]) await c.query(`delete from agent.${t} where person_id = $1`, [id]);
    if (keep) {
      await insertPeople(c, "agent", [r!]);
      if (extra?.t) await insert(c, "agent", "cv_text", [[id, extra.t]]);
      if (extra?.k) await insert(c, "agent", "cv_keys", [[id, extra.k]]);
    }
    await c.query("commit");
    return keep;
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
