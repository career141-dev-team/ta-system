/**
 * The chip search on Postgres (services/chip-search/pg.ts, pgtable.ts; 8 Dec 2026).
 * Runs only against a test database: CHIP_TEST_PG_URL (a writer login) and
 * CHIP_TEST_PG_READ_URL (a reader login) on a chip_search database with citext,
 * set up as on the server. Skipped otherwise. Never point it at the server.
 *
 * The checks: the agent's tables hold exactly the rows the SQLite copy holds,
 * the reader cannot write, one card goes in and out on its own, a nightly card
 * never replaces one built at extraction, and the fast path's SQL runs here.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import pg from "pg";
import { buildTable, runQuery } from "../services/chip-search/table";
import { writeAgentTables, upsertPerson, agentTablesExist } from "../services/chip-search/pgtable";
import { pgQuerier, ensureSchema, upsertCards, readCards, syncFile, pgJson } from "../services/chip-search/pg";
import { predicate, linkedPredicate } from "../services/chip-search/fast";
import { describeTableWith } from "../services/chip-search/table";
import { resolvePlace } from "../convex/lib/search/lists/places";

let pass = 0, fail = 0;
const ok = (l: string, cond: boolean, detail = "") => {
  if (cond) { pass++; console.log(`  ok   ${l}`); }
  else { fail++; console.log(`  FAIL ${l} ${detail}`); }
};

// Pure: what Postgres refuses never reaches it (no database needed).
ok("half a character is dropped from a card", JSON.parse(pgJson({ t: "ab\ud835" })).t === "ab");
ok("a whole bold letter stays", JSON.parse(pgJson({ t: "𝗮" })).t === "𝗮");

const W = process.env.CHIP_TEST_PG_URL, R = process.env.CHIP_TEST_PG_READ_URL;
if (!W || !R || /career141|213\.136|94\.136/.test(`${W}${R}`)) {
  console.log("  skip the Postgres checks: CHIP_TEST_PG_URL / CHIP_TEST_PG_READ_URL not set to a test database");
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail ? 1 : 0);
}
const writer = new pg.Pool({ connectionString: W, max: 2 });
const reader = new pg.Pool({ connectionString: R, max: 2, options: "-c statement_timeout=2000 -c default_transaction_read_only=on -c search_path=agent,public" });
const q = pgQuerier(reader);
const ids = async (sql: string) => { const a = await q(sql); return a.ok ? a.rows.map((r) => String(r[0])).sort().join(",") : `ERROR ${a.error}`; };

const place = (name: string) => resolvePlace(name);
const person = (id: string, town: string | null, extra: Record<string, unknown> = {}) => ({
  id, searchable: true, title: "Accountant", roles: ["accountant"], family: "Finance & Accounting", level: 1, years: 4,
  place: town ? place(town) : null, gender: null, jobs: [], quals: [], skills: [], languages: [], cvDate: "2026-10-01", text: "accountant", ...extra,
});
const cards = [
  person("batti-f", "Batticaloa", { gender: "female", hasEmail: true, hasPhone: true, quals: [{ id: "acca", status: "member" }], skills: ["SAP FICO", "Excel"] }),
  person("katt-m", "Kattankudy", { gender: "male", hasEmail: false, hasPhone: true }),
  person("ampara", "Ampara", { gender: "female", hasEmail: true, noticeDays: 30.5 }),
  person("colombo", "Colombo", {
    gender: "male", level: 6, title: "Head of Finance",
    jobs: [
      { title: "Head of Finance", company: "Lanka Hospitals", companyTypes: ["hospital"], country: "LK", level: 6, start: "2021", end: "present" },
      { title: "Finance Manager", company: "Cinnamon Hotels", companyTypes: ["hotel"], country: "LK", level: 4, start: "2015", end: "2021" },
    ],
  }),
  person("ras", null, { place: place("Sri Lanka") }),
  person("gone", "Colombo"),
  person("amee", "Ampara", { title: "Civil Site Supervisor/Site Engineer", roles: ["civil_engineer"], jobs: [{ title: "Civil Site Supervisor/Site Engineer", company: "JK Garment" }, { title: "Machine Operator", company: "JK Garment", start: "2022", end: "present" }] }),
  person("merged", "Batticaloa", { searchable: false }),
];
const extras = [
  { id: "ras", n: "R W", e: true, p: true, t: "Location: No 249/8, Pipe Road, Koswatta, Battharamulla. Worked with SAP and Oracle.", k: "cv-rawtext/x/x.txt" },
  { id: "gone", e: false, p: false, t: "Location: Colombo" },
  { id: "amee", n: "A S", e: true, p: true },
  { id: "batti-f", n: "Fathima", g: "f", t: "Team of 20 in audit at a bank \ud835" },
  { id: "katt-m", n: "Mohamed", g: "f" },
];

try {
  // The SQLite copy, built the old way (no CV text index: not every Node has FTS5), is the yardstick.
  await ensureSchema(writer);
  const lite = buildTable(cards, ":memory:", extras, { cvText: false });
  const built = await writeAgentTables(writer, cards, extras);
  ok("the tables are built and swapped in", await agentTablesExist(writer) && built.rows > 0, JSON.stringify(built));

  console.log("the same rows as the SQLite copy");
  for (const [t, order] of [["people", "id"], ["jobs", "person_id, n"], ["job_company_types", "person_id, n, type"], ["qualifications", "person_id, qual"], ["skills", "person_id, skill"], ["languages", "person_id, language"], ["levels", "level"]] as const) {
    const a = runQuery(lite, `select * from ${t} order by ${order}`, 1000);
    const b = await q(`select * from ${t} order by ${order}`, 1000);
    // SQLite keeps 30.5 notice days; the integer column rounds it. Numbers compared as numbers.
    const norm = (rows: unknown[][]) => JSON.stringify(rows.map((r) => r.map((v) => (typeof v === "number" ? Math.round(v * 1000) / 1000 : v))));
    const same = a.ok && b.ok && norm(a.rows.map((r, i) => (t === "people" ? r.map((v, j) => (a.columns[j] === "notice_days" && typeof v === "number" ? Math.round(v) : v)) : r))) === norm(b.rows);
    ok(`${t}: identical`, same, a.ok && b.ok ? `\n   sqlite ${norm(a.rows).slice(0, 400)}\n   pg     ${norm(b.rows).slice(0, 400)}` : JSON.stringify({ a, b }).slice(0, 300));
  }
  ok("gender by name fills only where the card has none", (await ids("select id from people where gender_from = 'name'")) === "", await ids("select id || ':' || gender from people"));
  ok("the unreachable left, with no CV text behind", (await ids("select id from people where id = 'gone'")) === "" && (await ids("select person_id from cv_text where person_id = 'gone'")) === "");

  console.log("the agent's SQL, unchanged");
  ok("LIKE ignores case, as in SQLite", (await ids("select id from people where title like '%head OF fin%'")) === "colombo");
  ok("= ignores case too", (await ids("select id from people where district = 'batticaloa'")) === "batti-f,katt-m");
  ok("hospital and hotel, worked at both", (await ids("select person_id from job_company_types group by person_id having sum(case when type='hospital' then 1 else 0 end)>0 and sum(case when type='hotel' then 1 else 0 end)>0")) === "colombo");
  { const i = await ids("select id from people where instr(lower(title), 'machine') > 0"); ok("SQLite's instr works", i === "amee", i); }
  ok("CV text by word", (await ids("select person_id from cv_text where body_tsv @@ websearch_to_tsquery('simple', 'sap or oracle')")) === "ras");
  ok("CV text by phrase", (await ids(`select person_id from cv_text where body_tsv @@ websearch_to_tsquery('simple', '"team of 20"')`)) === "batti-f");
  const count = await q("select count(*) from people");
  ok("a count is a number, not text", count.ok && typeof count.rows[0][0] === "number", JSON.stringify(count));
  const capped = await q("select id from people order by id", 2);
  ok("rows are capped, in order, and say there are more", capped.ok && capped.rows.length === 2 && capped.more && String(capped.rows[0][0]) === "amee", JSON.stringify(capped));
  const d = await describeTableWith(q);
  ok("the agent is told it is PostgreSQL, with the real values", /PostgreSQL/.test(d) && /Eastern \(\d\)/.test(d) && /websearch_to_tsquery/.test(d), d.slice(0, 300));

  console.log("read only");
  for (const bad of ["delete from people", "select 1; delete from people", "update people set gender='male'"]) ok(`refused: ${bad}`, !(await q(bad)).ok);
  let wrote = false;
  try { await reader.query("delete from agent.people"); wrote = true; } catch { /* the login refuses */ }
  ok("the reader's login refuses a write even past the check", !wrote);
  const slow = await q("select count(*) from generate_series(1, 200000000)");
  ok("a query over 2 seconds is stopped", !slow.ok && /2 seconds/.test(slow.error), JSON.stringify(slow));

  console.log("the fast path's SQL runs here");
  const cond = (kind: string, values: string[], more: Record<string, unknown> = {}) => ({ kind, values, must: true, ...more }) as any;
  for (const c of [cond("title", ["Head of Finance"]), cond("employer", ["Lanka Hospitals"]), cond("industry", ["hospital"]), cond("years", [], { min: 3 }), cond("level", [], { min: 4, max: 6 }), cond("qualification", ["acca"]), cond("skill", ["sap"]), cond("place", ["Batticaloa"]), cond("gender", ["female"]), cond("word", ["accountant"])]) {
    const a = await q(`select p.id from people p where ${predicate(c)}`);
    ok(`${c.kind}`, a.ok, a.ok ? "" : a.error);
  }
  const lk = await q(`select p.id from people p where ${linkedPredicate(cond("employer", ["Oracle"], { linked: ["Lanka Hospitals"] }), true, true)}`);
  ok("an employer found in the CV text or a group unit", lk.ok && lk.rows.map((r) => String(r[0])).sort().join(",") === "colombo,ras", lk.ok ? JSON.stringify(lk.rows) : lk.error);
  ok("an empty condition is false, not 0", (await q(`select p.id from people p where ${predicate(cond("title", []))}`)).ok);

  console.log("one card at a time");
  await upsertPerson(writer, person("new1", "Kandy", { title: "Chief Accountant", hasEmail: true }), { id: "new1", n: "New One", t: "Kandy accountant with Tally", k: "k1" });
  ok("a new card is in the tables at once", (await ids("select id from people where id = 'new1'")) === "new1" && (await ids("select person_id from cv_text where body_tsv @@ websearch_to_tsquery('simple', 'tally')")) === "new1");
  await upsertPerson(writer, person("new1", "Galle", { title: "Finance Manager", hasEmail: true }), { id: "new1", n: "New One" });
  ok("a rebuilt card replaces the old rows", (await ids("select district from people where id = 'new1'")) === "Galle" && (await ids("select person_id from cv_text where person_id = 'new1'")) === "");
  await upsertPerson(writer, person("new1", "Galle", { hasEmail: false, hasPhone: false }), { id: "new1", e: false, p: false });
  ok("unreachable now: gone from the tables", (await ids("select id from people where id = 'new1'")) === "");

  console.log("the store");
  await ensureSchema(writer);
  await writer.query("truncate cards, cv_rows");
  await upsertCards(writer, [{ id: "s1", title: "from the CV" }], "extraction");
  await upsertCards(writer, [{ id: "s1", title: "from the summary" }, { id: "s2", title: "nightly" }], "nightly");
  const got = Object.fromEntries((await readCards(writer)).map((c) => [c.id, c.title]));
  ok("a nightly card never replaces one built at extraction", got.s1 === "from the CV" && got.s2 === "nightly", JSON.stringify(got));
  await upsertCards(writer, [{ id: "s3", t: "cut through a letter \ud835" }], "nightly");
  ok("a card with half a character goes in", (await readCards(writer)).some((c) => c.id === "s3"));

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "chippg-"));
  const file = path.join(dir, "cards.jsonl");
  const since: Date = (await writer.query("select now() as t")).rows[0].t;
  fs.writeFileSync(file, Array.from({ length: 1000 }, (_, i) => JSON.stringify({ id: `f${i}`, title: "x", raw: "dropped" })).join("\n") + "\n");
  await upsertCards(writer, [{ id: "late" }], "extraction");
  const s = await syncFile(writer, file, "cards", since);
  const after = new Set((await readCards(writer)).map((c) => c.id));
  ok("the file goes in, the model's raw answer left out", s.written === 1000 && after.has("f999") && !(await readCards(writer)).some((c) => c.raw));
  ok("people no longer in the file leave", !after.has("s2") && !after.has("s3"));
  ok("but a card written after the night started stays", after.has("late"));
  fs.writeFileSync(file, `${JSON.stringify({ id: "only" })}\n`);
  let refused = false;
  try { await syncFile(writer, file, "cards", since); } catch { refused = true; }
  ok("a file of a handful of rows is not trusted to empty the store", refused && (await readCards(writer)).length > 1000);
  fs.rmSync(dir, { recursive: true, force: true });
} finally {
  await writer.end();
  await reader.end();
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
