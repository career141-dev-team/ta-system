/**
 * The fast path's title, level and industry matching (7 Dec 2026). The request: "a senior executive or
 * assistant manager in sales with experience in chemical related industries, 4 to 5 years". Before: the
 * exact match ("Assistant Manager - Sales" at Haycarb) came last, "chemical" matched nobody so an FMCG
 * person ranked with the chemical ones, and a GM passed "senior executive or assistant manager".
 * No CV text table here: the other chipfast suites need SQLite's FTS5, which some Node builds lack.
 */
import { buildTable, runQuery } from "../services/chip-search/table";
import { CHECK, cleanReading, createFast, label, predicate, type Cond } from "../services/chip-search/fast";

CHECK.few = 2; // eight cards, not 96,000

let pass = 0, fail = 0;
const ok = (l: string, cond: boolean, detail = "") => {
  if (cond) { pass++; console.log(`  ok   ${l}`); }
  else { fail++; console.log(`  FAIL ${l} ${detail}`); }
};

const card = (id: string, title: string, company: string, years: number, level: number, types: string[] = []) => ({
  id, searchable: true, title, roles: [], level, years, place: null, gender: null,
  jobs: [{ title, company, companyTypes: types, country: "LK", level, start: "2019", end: "present" }],
  quals: [], skills: [], languages: [], cvDate: "2026-10-01", text: `${title} ${company}`.toLowerCase(),
});
const db = buildTable([
  card("cic-senior-exec", "Senior Sales Executive", "Chemical Industries (Colombo) PLC", 5, 2),
  card("haycarb-asst-mgr", "Assistant Manager - Sales", "Haycarb PLC", 5, 3),
  card("cic-agri-asst-mgr", "Assistant Sales Manager", "CIC Agribusinesses", 6, 3),
  card("unilever-senior-exec", "Senior Sales Executive", "Unilever Sri Lanka", 5, 2, ["fmcg"]),
  card("chemanex-manager", "Sales Manager", "Chemanex PLC", 12, 4),
  card("hayleys-gm", "General Manager - Sales", "Hayleys Chemicals", 20, 7),
  card("hayleys-junior", "Sales Executive", "Hayleys Chemicals", 2, 1),
  card("items-clerk", "Items Clerk", "Hemas Hospitals", 5, 1, ["hospital"]),
]);
const query = async (sql: string, max?: number) => runQuery(db, sql, max);
const who = async (c: Cond) => {
  const r = await query(`select p.id from people p where ${predicate(c)} order by p.id`);
  return r.ok ? r.rows.map((x) => String(x[0])) : [`error: ${r.ok}`];
};

console.log("titles: every word, any order, punctuation ignored");
{
  const got = await who({ kind: "title", values: ["Assistant Manager Sales"], must: true });
  ok("'Assistant Manager Sales' finds 'Assistant Manager - Sales' and 'Assistant Sales Manager'", got.join() === "cic-agri-asst-mgr,haycarb-asst-mgr", got.join());
  const it = await who({ kind: "title", values: ["IT"], must: true });
  ok("a short word must be whole: 'IT' is not 'Items Clerk'", it.length === 0, it.join());
}

console.log("titles: the short forms CVs use");
{
  const abbr = buildTable([
    card("asst-dash", "Asst. Manager – Sales", "Unilever Sri Lanka", 5, 3),
    card("am-sales", "AM - Sales", "Hemas", 5, 3),
    card("sales-manager", "Sales Manager", "Hemas", 9, 4),
  ]);
  const find = async (c: Cond) => {
    const r = await runQuery(abbr, `select p.id from people p where ${predicate(c)} order by p.id`);
    return r.ok ? r.rows.map((x) => String(x[0])) : [];
  };
  const asst = await find({ kind: "title", values: ["Asst Manager Sales"], must: true });
  ok("'Asst Manager Sales' finds 'Asst. Manager – Sales' (dot and en dash ignored)", asst.join() === "asst-dash", asst.join());
  const am = await find({ kind: "title", values: ["AM Sales"], must: true });
  ok("'AM Sales' finds 'AM - Sales', not 'Sales Manager'", am.join() === "am-sales", am.join());
  const read = cleanReading({ conds: [{ kind: "title", values: Array.from({ length: 14 }, (_, i) => `Title ${i}`) }] });
  ok("the reader may give 12 title forms", read?.conds[0].values.length === 12, String(read?.conds[0].values.length));
}

console.log("level: the top of the range counts");
{
  const got = await who({ kind: "level", values: [], min: 2, max: 3, must: true });
  ok("levels 2-3 keep senior executives and assistant managers only", got.join() === "cic-agri-asst-mgr,cic-senior-exec,haycarb-asst-mgr,unilever-senior-exec", got.join());
  ok("label says the range", label({ kind: "level", values: [], min: 2, max: 3, must: true }) === "level 2-3");
  ok("no max is open above", label({ kind: "level", values: [], min: 4, max: null, must: true }) === "level 4+");
}

console.log("industry: a type, or the word or a named company in the employer's name");
{
  const got = await who({ kind: "industry", values: ["chemical"], must: true });
  ok("'chemical' finds Chemical Industries and Hayleys Chemicals", got.join() === "cic-senior-exec,hayleys-gm,hayleys-junior", got.join());
  const named = await who({ kind: "industry", values: ["chemical", "Haycarb", "CIC", "Chemanex"], must: true });
  ok("companies the reader names count as the industry", named.length === 6 && !named.includes("unilever-senior-exec"), named.join());
  const typed = await who({ kind: "industry", values: ["fmcg"], must: true });
  ok("an employer type still works", typed.join() === "unilever-senior-exec", typed.join());
}

console.log("the whole request");
{
  const reading = {
    list: true, job: "Senior Sales Executive or Assistant Manager Sales, chemical industry, 4-5 years",
    conds: [
      { kind: "title", values: ["Senior Sales Executive", "Assistant Manager Sales", "Assistant Sales Manager"], must: true },
      { kind: "level", values: [], min: 2, max: 3, must: true },
      { kind: "industry", values: ["chemical", "CIC", "Haycarb", "Chemanex"], must: true },
      { kind: "years", values: [], min: 4, max: 5, ceiling: false, must: true },
    ],
  };
  const r = await createFast({ ask: async () => JSON.stringify(reading), query })({ turns: ["senior executive or assistant manager in sales, chemical industries, 4 to 5 years"] });
  const top = (r?.candidates ?? []).map((c) => c.id);
  ok("the three right people, and only them", [...top].sort().join() === "cic-agri-asst-mgr,cic-senior-exec,haycarb-asst-mgr", top.join());
  ok("FMCG, the manager and the GM are not among them", !top.some((id) => ["unilever-senior-exec", "chemanex-manager", "hayleys-gm"].includes(id)), top.join());
}

console.log("places: 'Colombo District' and 'Western Province' read as the district and the province (9 Dec 2026)");
{
  const at = (id: string, place: string) => ({ ...card(id, "Accountant", "Acme", 5, 1), place, country: "LK" });
  const pdb = buildTable([at("nugegoda", "lk-nugegoda"), at("kelaniya", "lk-kelaniya"), at("kandy", "lk-kandy")]);
  const inPlace = async (v: string) => {
    const r = await runQuery(pdb, `select p.id from people p where ${predicate({ kind: "place", values: [v], must: true } as Cond)} order by p.id`);
    return r.ok ? r.rows.map((x) => String(x[0])).join() : "error";
  };
  ok("'Colombo' is the district, Kelaniya (Gampaha) is not in it", (await inPlace("Colombo")) === "nugegoda", await inPlace("Colombo"));
  ok("'Colombo District' means the same as 'Colombo'", (await inPlace("Colombo District")) === "nugegoda", await inPlace("Colombo District"));
  ok("'Western Province' holds Colombo and Gampaha, not Kandy", (await inPlace("Western Province")) === "kelaniya,nugegoda", await inPlace("Western Province"));
  // A card that holds Colombo for "Kelaniya, Colombo" is moved by the CV's own Location line when the table is built.
  const fixed = buildTable([at("misplaced", "lk-colombo"), at("real", "lk-nugegoda")], ":memory:", [{ id: "misplaced", t: "Location: Kelaniya, Colombo" }, { id: "real", t: "Location: Nugegoda, Colombo" }], { cvText: false });
  const inFixed = async (v: string) => {
    const r = await runQuery(fixed, `select p.id from people p where ${predicate({ kind: "place", values: [v], must: true } as Cond)} order by p.id`);
    return r.ok ? r.rows.map((x) => String(x[0])).join() : "error";
  };
  ok("the table puts 'Kelaniya, Colombo' in Gampaha, not Colombo", (await inFixed("Colombo")) === "real" && (await inFixed("Gampaha")) === "misplaced", `${await inFixed("Colombo")} / ${await inFixed("Gampaha")}`);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
