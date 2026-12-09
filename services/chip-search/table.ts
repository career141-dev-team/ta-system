/**
 * The cards as a table the agent can query (28 Nov 2026, step 1 of the
 * "chat like ChatGPT" plan). The owner's complaint: "Eastern", "Batticaloa",
 * "female", "with email" did not filter, and every fix so far was one more
 * rule in our code, so the next prompt nobody had thought of failed again.
 * The cure is that the AI writes its own query. This file gives it something
 * to query: an in-memory SQLite database built from the cards when the
 * service loads them (Node's own node:sqlite, no new dependency).
 *
 * Read only: `pragma query_only` is set once the rows are in, and `runQuery`
 * (sql.ts) takes one SELECT. The agent's queries run in a worker with a time
 * limit (query.ts), on a file copy opened read-only. No emails or phones:
 * has_email / has_phone are yes/no flags from the nightly export. The person's name is
 * here (owner, 28 Nov 2026: "Manish Mittal where is his location" must be answerable),
 * from the same nightly file as the CV text; the cards themselves still hold none.
 *
 * Used by the query agent (agent2.ts).
 */
import { DatabaseSync } from "node:sqlite";
import { PLACE_BY_ID, COUNTRY_BY_CODE, lineage } from "../../convex/lib/search/lists/places";
import { LEVELS } from "../../convex/lib/search/lists/levels";
import { placeOfText } from "../../convex/lib/search/lkPlaces";
import { placeIdFor } from "../../convex/lib/search/candidatePlace";
import { runQuery, type QueryAnswer } from "./sql";
export { runQuery, type QueryAnswer } from "./sql";

const SCHEMA = `
create table people (
  id text primary key,
  name text,             -- full name as on the record; null when it has none
  title text,            -- job title now
  role text,             -- role group id, e.g. accountant
  family text,           -- e.g. Finance & Accounting
  level integer,         -- 0 trainee .. 8 c-suite (see levels)
  level_name text,
  years real,            -- years of experience
  age integer,
  gender text,           -- 'female' | 'male' | null = not on file
  town text, district text, province text, country text, country_code text,
  nationality text,
  notice_days integer,
  salary_usd_month real,
  current_company text,
  has_email integer,     -- 1 | 0 | null = not known yet
  has_phone integer,
  cv_date text,          -- YYYY-MM-DD
  search_text text,      -- titles, employers, skills, qualifications as words
  gender_from text       -- 'record' = on the CV or NIC | 'name' = read from the first name (likely) | null
);
create table jobs (
  person_id text, n integer,   -- n = 0 is the newest job
  title text, company text, country text, level integer,
  start text, "end" text,      -- 'YYYY-MM' | 'YYYY' | 'present' | null
  is_current integer, internship integer
);
create table job_company_types (person_id text, n integer, type text);  -- bank, hotel, hospital ...
create table qualifications (person_id text, qual text, status text);
create table skills (person_id text, skill text);
create table languages (person_id text, language text);
create table levels (level integer primary key, name text);
`;
const INDEXES = `
create index people_place on people (province, district, town);
create index people_role on people (role);
create index jobs_person on jobs (person_id);
create index jct_type on job_company_types (type);
create index jct_person on job_company_types (person_id, n);
create index quals_qual on qualifications (qual);
create index quals_person on qualifications (person_id);
create index skills_person on skills (person_id);
create index languages_person on languages (person_id);
`;

const flag = (v: unknown) => (v === true ? 1 : v === false ? 0 : null);
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : null);

// Where an "Address" line in the CV's own text stops: the next contact or personal detail.
const ADDRESS_END = /\b(?:tel|telephone|phone|mobile|mob|contact|e-?mail|nic|n\.i\.c|date of birth|d\.o\.b|dob|nationality|gender|sex|marital|religion|linkedin|\[email\]|\[number\])\b/i;

/**
 * A Sri Lankan town or district for a card that has none (4 Dec 2026, owner: a
 * "Gampaha" search missed people whose CV says only "Mabole" or "Kiribathgoda").
 * First the record's Location line, then the "Address:" line in the CV's own text,
 * each read against every place in Sri Lanka, which carries its district. Only a
 * line labelled as an address is read - a town named in a job or a school is not
 * where the person lives. Code only, no AI.
 */
export function placeFromText(t: string) {
  const loc = /^Location: (.+)$/m.exec(t)?.[1];
  const tries = [loc];
  for (const m of t.matchAll(/\b(?:permanent |postal |home |residential |private |current )?address\s*[:\-–]\s*(?=(.{3,160}))/gi)) {
    // An employer's address is not where the person lives.
    if (/\b(?:company|office|business|work|employer|official)\s*$/i.test(t.slice(Math.max(0, m.index - 14), m.index))) continue;
    const at = m[1].search(ADDRESS_END);
    tries.push(at > 0 ? m[1].slice(0, at) : m[1]);
    if (tries.length > 4) break;
  }
  for (const s of tries) {
    if (!s) continue;
    const p = placeOfText(s);
    if (p.precision === "town" || p.precision === "district") return p;
  }
  return null;
}

/**
 * The place to read from the CV for a person row, or null (shared by the SQLite and Postgres builds). The CV's
 * when the card has no town, and since 9 Dec 2026 also when the CV puts a person held in Sri Lanka in another
 * district than the card ("Kelaniya, Colombo" held as Colombo): a "Colombo" search brought people from Gampaha.
 */
export function placeToRead(held: { town?: string | null; district?: string | null; country_code?: string | null }, t: string | null | undefined) {
  if (!t) return null;
  if (!held.town) return placeFromText(t);
  if (!held.district || (held.country_code && held.country_code !== "LK")) return null;
  const from = placeFromText(t);
  const same = (s: string) => s.toLowerCase().replace(/^monaragala$/, "moneragala");
  return from?.district && same(from.district) !== same(held.district) ? from : null;
}

/** The card's place id checked against the CV's own Location line and address (9 Dec 2026; candidatePlace.placeIdFor). */
export const placeIdOfCv = (cardPlace: string | null | undefined, t: string | null | undefined): string | null =>
  placeIdFor(cardPlace, { location: /^Location: (.+)$/m.exec(t ?? "")?.[1], rawText: t });

/** Town, district, province, country as words, from the card's place id. Other countries' regions go in province. */
export function placeColumns(placeId: string | null | undefined, countryCode?: string | null) {
  const out = { town: null as string | null, district: null as string | null, province: null as string | null, country: null as string | null, country_code: countryCode ?? null };
  for (const id of placeId ? lineage(placeId) : []) {
    const p = PLACE_BY_ID.get(id)!;
    if (p.kind === "city") out.town ??= p.name;
    else if (p.kind === "region") { if (id.startsWith("lk-d-")) out.district ??= p.name.replace(/ District$/, ""); else out.province ??= p.name.replace(/ Province$/, ""); }
    out.country_code ??= p.country ?? null;
  }
  out.country = out.country_code ? COUNTRY_BY_CODE.get(out.country_code)?.name ?? out.country_code : null;
  return out;
}

/**
 * The CV text table (28 Nov 2026), for what no column holds: a language, a
 * tool, a school, "led a team of 20". Full-text indexed (FTS5), so a word
 * search over every CV takes milliseconds. Left out, with the reason logged by
 * the caller, when this Node's SQLite has no FTS5 or no text file exists yet.
 */
const CV_TEXT = `create virtual table cv_text using fts5(person_id unindexed, body, tokenize = 'unicode61 remove_diacritics 2')`;
const CV_TEXT_NOTE = `
Table cv_text (person_id, body): each person's CV as text, with contact details removed. Use it for anything no column holds - a language, a tool, a school, an employer's kind of work, a kind of experience.
  Search: select person_id from cv_text where cv_text match 'tamil'          -- a word
          ... match '"team of 20"'    -- an exact phrase     ... match 'sap OR oracle'     ... match 'audit NEAR/5 bank'
  See why it matched: select person_id, snippet(cv_text, 1, '[', ']', ' ... ', 12) from cv_text where cv_text match '...'
  Join it to the other tables on person_id = people.id. A CV that does not mention something is not proof the person lacks it: say "not mentioned" rather than "no".`;

/** The people columns, in SCHEMA order. */
export const PEOPLE_COLS = ["id", "name", "title", "role", "family", "level", "level_name", "years", "age", "gender", "town", "district", "province", "country", "country_code", "nationality", "notice_days", "salary_usd_month", "current_company", "has_email", "has_phone", "cv_date", "search_text", "gender_from"] as const;
export type PersonRow = Record<(typeof PEOPLE_COLS)[number], any>;
/** One card's rows for every table. Null for a card that is left out (merged duplicate, CV file lost). */
export type AgentRows = { person: PersonRow; jobs: unknown[][]; jct: unknown[][]; quals: unknown[][]; skills: unknown[][]; langs: unknown[][] };
/** A line of cvtext.jsonl: CV text, name, contact flags, gender by name, R2 key. */
export type CvExtra = { id: string; t?: string; n?: string; e?: boolean; p?: boolean; g?: string; k?: string };

/** The rows one card gives (shared by the SQLite build below and the Postgres one, pgtable.ts). */
export function rowsFor(c: any, year = Date.now() / (365.25 * 864e5)): AgentRows | null {
  if (!c?.id || c.searchable === false) return null;
  const pl = placeColumns(c.place, c.country);
  const jobs: any[] = Array.isArray(c.jobs) ? c.jobs : [];
  const lv = num(c.level) ?? num(jobs[0]?.level);
  // A CV headline read as an undated first job while a dated job is "present" (129 cards; 1 Dec 2026: a
  // machine operator listed as a civil engineer from "Civil Site Supervisor" at the top of his CV): the
  // present job is the title, and the role group read from the headline is not trusted.
  const now = !jobs[0]?.start && !jobs[0]?.end ? jobs.find((j, i) => i > 0 && j.end === "present" && j.start) : undefined;
  const age = c.dob && Number.isFinite(Date.parse(c.dob)) ? Math.floor(year - Date.parse(c.dob) / (365.25 * 864e5)) : null;
  const person: PersonRow = {
    id: c.id, name: null, title: now ? str(now.title) : str(c.title) ?? str(jobs[0]?.title), role: now ? null : str(c.roles?.[0]), family: str(c.family), level: lv, level_name: lv != null ? LEVELS[lv]?.label ?? null : null,
    years: num(c.years), age, gender: c.gender === "female" || c.gender === "male" ? c.gender : null,
    town: pl.town, district: pl.district, province: pl.province, country: pl.country, country_code: pl.country_code, nationality: str(c.nationality),
    notice_days: num(c.noticeDays), salary_usd_month: num(c.salary?.usdMonthly), current_company: str(jobs[0]?.company),
    has_email: flag(c.hasEmail), has_phone: flag(c.hasPhone), cv_date: str(c.cvDate), search_text: str(c.text),
    gender_from: c.gender === "female" || c.gender === "male" ? "record" : null,
  };
  const out: AgentRows = { person, jobs: [], jct: [], quals: [], skills: [], langs: [] };
  jobs.forEach((j, n) => {
    out.jobs.push([c.id, n, str(j.title), str(j.company), str(j.country), num(j.level), str(j.start), str(j.end), j.end === "present" ? 1 : 0, j.internship ? 1 : 0]);
    for (const t of new Set<string>(j.companyTypes ?? [])) out.jct.push([c.id, n, String(t)]);
  });
  for (const q of c.quals ?? []) out.quals.push([c.id, String(q.id ?? q), str(q.status)]);
  for (const s of new Set<string>((c.skills ?? []).map((x: unknown) => String(x).toLowerCase().trim()).filter(Boolean))) out.skills.push([c.id, s]);
  for (const g of new Set<string>((c.languages ?? []).map((x: unknown) => String(x).toLowerCase().trim()).filter(Boolean))) out.langs.push([c.id, g]);
  return out;
}

/**
 * A cvtext line applied to a person row, by the rules the SQLite build applies with its updates below: a town
 * from the CV's address when the card has none, the name, the contact flags, gender by name when the card has
 * none. False when the person is then unreachable (no name, no email, no phone) and leaves the table.
 */
export function applyExtra(p: PersonRow, r: CvExtra): boolean {
  const pl = placeToRead(p, r.t);
  if (pl) Object.assign(p, { town: pl.precision === "town" ? pl.name ?? null : null, district: pl.district ?? null, province: pl.province?.replace(/ Province$/, "") ?? null, country: "Sri Lanka", country_code: "LK" });
  if (r.n) p.name = String(r.n);
  if (typeof r.e === "boolean") { p.has_email = r.e ? 1 : 0; p.has_phone = r.p === true ? 1 : 0; }
  if ((r.g === "f" || r.g === "m") && p.gender == null) { p.gender = r.g === "f" ? "female" : "male"; p.gender_from = "name"; }
  return !(p.name == null && p.has_email === 0 && p.has_phone === 0);
}

/** Builds the read-only table from the cards. Merged duplicates and people whose CV file is lost are left out. */
export function buildTable(cards: Iterable<any>, file = ":memory:", extra?: Iterable<CvExtra>, opts: { cvText?: boolean } = {}): DatabaseSync {
  const db = new DatabaseSync(file);
  // A throwaway copy rebuilt from the cards on every load: no journal, no waiting for the disk.
  db.exec("pragma journal_mode = off");
  db.exec("pragma synchronous = off");
  db.exec(SCHEMA);
  const person = db.prepare("insert or ignore into people values (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)");
  const job = db.prepare("insert into jobs values (?,?,?,?,?,?,?,?,?,?)");
  const jct = db.prepare("insert into job_company_types values (?,?,?)");
  const qual = db.prepare("insert into qualifications values (?,?,?)");
  const skill = db.prepare("insert into skills values (?,?)");
  const lang = db.prepare("insert into languages values (?,?)");
  const level = db.prepare("insert into levels values (?,?)");
  db.exec("begin");
  for (const l of LEVELS) level.run(l.rank, l.label);
  const year = Date.now() / (365.25 * 864e5);
  for (const c of cards) {
    const r = rowsFor(c, year);
    if (!r) continue;
    person.run(...PEOPLE_COLS.map((k) => r.person[k]));
    for (const x of r.jobs) job.run(...(x as any[]));
    for (const x of r.jct) jct.run(...(x as any[]));
    for (const x of r.quals) qual.run(...(x as any[]));
    for (const x of r.skills) skill.run(...(x as any[]));
    for (const x of r.langs) lang.run(...(x as any[]));
  }
  db.exec("commit");
  db.exec(INDEXES);
  // Names and CV text come from one file (build.ts writes it nightly; the cards hold neither).
  // The names go in even when the CV text cannot (`cvText: false`: no FTS5 in this Node).
  if (extra) {
    const withText = opts.cvText !== false;
    if (withText) db.exec(CV_TEXT);
    const name = db.prepare("update people set name = ? where id = ?");
    const contact = db.prepare("update people set has_email = ?, has_phone = ? where id = ?");
    // Gender read from the first name (gender.ts), only where the card has none of its own.
    const byName = db.prepare("update people set gender = ?, gender_from = 'name' where id = ? and gender is null");
    const known = db.prepare("select town, district, country_code from people where id = ?");
    // A card with no town (29% of cards: built once, from the CV as it was, against a short place list) takes
    // its place from the record's Location line, read against every place in Sri Lanka with its spellings
    // (1 Dec 2026, live: "Koswatta, Battharamulla" on screen, "no town on file" from the AI). Code only.
    const placed = db.prepare("update people set town = ?, district = ?, province = ?, country = 'Sri Lanka', country_code = 'LK' where id = ?");
    const put = withText ? db.prepare("insert into cv_text (person_id, body) values (?, ?)") : null;
    // Where each CV's full text sits in Cloudflare (the bridge, 1 Dec 2026). Not in SCHEMA: the agent never queries it.
    db.exec("create table cv_keys (person_id text primary key, key text)");
    const keyOf = db.prepare("insert or replace into cv_keys values (?, ?)");
    db.exec("begin");
    for (const r of extra) {
      const row = r?.id ? (known.get(r.id) as { town: string | null; district: string | null; country_code: string | null } | undefined) : undefined;
      if (!row) continue;
      const p = placeToRead(row, r.t);
      if (p) placed.run(p.precision === "town" ? p.name ?? null : null, p.district ?? null, p.province?.replace(/ Province$/, "") ?? null, r.id);
      if (r.n) name.run(String(r.n), r.id);
      if (typeof r.e === "boolean") contact.run(r.e ? 1 : 0, r.p === true ? 1 : 0, r.id);
      if (r.g === "f" || r.g === "m") byName.run(r.g === "f" ? "female" : "male", r.id);
      if (put && r.t) put.run(r.id, r.t);
      if (typeof r.k === "string" && r.k) keyOf.run(r.id, r.k);
    }
    db.exec("commit");
    // People a recruiter cannot reach - no name, no email, no phone (the Aug-Sep import, ~29%) - are never
    // shown (route.ts `reachable`), so they leave the table too (1 Dec 2026, live: "154 civil engineers"
    // counted and picked them, the screen hid them, and 8 rows showed). Counts and picks now match the rows.
    db.exec("begin");
    db.exec("delete from people where name is null and has_email = 0 and has_phone = 0");
    for (const t of ["jobs", "job_company_types", "qualifications", "skills", "languages"]) db.exec(`delete from ${t} where person_id not in (select id from people)`);
    if (withText) db.exec("delete from cv_text where person_id not in (select id from people)");
    db.exec("delete from cv_keys where person_id not in (select id from people)");
    db.exec("commit");
  }
  db.exec("pragma query_only = on");
  return db;
}

/** The same CV text table in Postgres (pgtable.ts): a word index instead of FTS5. */
const CV_TEXT_NOTE_PG = `
Table cv_text (person_id, body, body_tsv): each person's CV as text, with contact details removed. Use it for anything no column holds - a language, a tool, a school, an employer's kind of work, a kind of experience.
  Search: select person_id from cv_text where body_tsv @@ websearch_to_tsquery('simple', 'tamil')          -- a word
          ... websearch_to_tsquery('simple', '"team of 20"')    -- an exact phrase     ... websearch_to_tsquery('simple', 'sap or oracle')
  See why it matched: select person_id, ts_headline('simple', body, websearch_to_tsquery('simple', '...'), 'StartSel=[,StopSel=],MaxWords=12,MinWords=4') from cv_text where body_tsv @@ websearch_to_tsquery('simple', '...')
  Join it to the other tables on person_id = people.id. A CV that does not mention something is not proof the person lacks it: say "not mentioned" rather than "no".`;
const PG_NOTE = "PostgreSQL: text columns compare and LIKE without case; use string_agg (not group_concat), strpos or instr, least/greatest; a condition must be true/false, not 1/0.";

const DESCRIBE = {
  total: "select count(*) from people",
  cv: "select count(*) from cv_text",
  provinces: "select province, count(*) from people where country_code='LK' and province is not null group by 1 order by 2 desc",
  districts: "select district, count(*) from people where district is not null group by 1 order by 2 desc",
  countries: "select country, count(*) from people where country is not null group by 1 order by 2 desc limit 25",
  gender: "select coalesce(gender,'not on file'), count(*) from people group by 1",
  email: "select case has_email when 1 then 'yes' when 0 then 'no' else 'not known yet' end, count(*) from people group by 1",
  types: "select type, count(distinct person_id) from job_company_types group by 1 order by 2 desc",
  quals: "select qual, count(*) from qualifications group by 1 order by 2 desc limit 40",
  roles: "select role, count(*) from people where role is not null group by 1 order by 2 desc limit 80",
};
type Described = Record<keyof typeof DESCRIBE, QueryAnswer>;

function describeText(a: Described, pg: boolean): string {
  const list = (x: QueryAnswer) => (x.ok ? x.rows.map((r) => `${r[0]} (${r[1]})`).join(", ") : "");
  const { total, cv } = a;
  return [
    `Tables (${pg ? "PostgreSQL" : "SQLite"}, read only), ${total.ok ? total.rows[0][0] : "?"} people:`,
    SCHEMA.trim(),
    ...(cv.ok && Number(cv.rows[0][0]) > 0 ? [`${(pg ? CV_TEXT_NOTE_PG : CV_TEXT_NOTE).trim()}\n  ${cv.rows[0][0]} people have CV text.`] : []),
    ...(pg ? [PG_NOTE] : []),
    "A null means not on file, never 'no'.",
    "Names are spelled many ways (initials first or last, a middle name, Mohamed / Mohammed): match each word of a name on its own with LIKE, and show near matches as 'maybe' rather than saying nobody is there.",
    `Sri Lanka provinces: ${list(a.provinces)}`,
    `Sri Lanka districts: ${list(a.districts)}`,
    `Countries: ${list(a.countries)}`,
    `Gender: ${list(a.gender)}. gender_from says how it is known: 'record' (on the CV or NIC) or 'name' (read from the first name - likely, not certain). Use gender for a gender asked, whatever gender_from says.`,
    `Has an email: ${list(a.email)}`,
    `Employer types: ${list(a.types)}`,
    `Qualifications: ${list(a.quals)}`,
    `Role groups: ${list(a.roles)}`,
  ].join("\n");
}

/** What the agent is told about the table: the columns, and the values the short columns really hold. */
export function describeTable(db: DatabaseSync): string {
  return describeText(Object.fromEntries(Object.entries(DESCRIBE).map(([k, sql]) => [k, runQuery(db, sql, 80)])) as Described, false);
}

/** The same description, read through a query function (the Postgres tables, pgtable.ts). */
export async function describeTableWith(query: (sql: string, maxRows?: number) => Promise<QueryAnswer>): Promise<string> {
  const entries = await Promise.all(Object.entries(DESCRIBE).map(async ([k, sql]) => [k, await query(sql, 80)] as const));
  return describeText(Object.fromEntries(entries) as Described, true);
}
