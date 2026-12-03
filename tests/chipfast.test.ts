/**
 * The fast search path (services/chip-search/fast.ts, 3 Dec 2026): rank, do not remove. The owner's
 * prompt ("operational profiles at Hirdaramani / Epic / Kenpark / FGL, minimum 10-15 years, preferably
 * current GM") showed 4 people of the 1,943 who fit; here the same shape on made-up cards.
 */
import { buildTable, runQuery } from "../services/chip-search/table";
import { CHECK, cleanReading, companyIndex, createFast, selfCheck, type Cond } from "../services/chip-search/fast";

// Nine cards, not 96,000: "too few left" scaled down with them.
CHECK.few = 3;

let pass = 0, fail = 0;
const ok = (l: string, cond: boolean, detail = "") => {
  if (cond) { pass++; console.log(`  ok   ${l}`); }
  else { fail++; console.log(`  FAIL ${l} ${detail}`); }
};

const card = (id: string, title: string, company: string, years: number, extra: Record<string, unknown> = {}) => ({
  id, searchable: true, title, roles: [], level: /general manager/i.test(title) ? 7 : 4, years, place: null, gender: null,
  jobs: [{ title, company, companyTypes: [], country: "LK", level: 4, start: "2015", end: "present" }], quals: [], skills: [], languages: [], cvDate: "2026-10-01", text: title.toLowerCase(), ...extra,
});
const cards = [
  card("gm-hird", "General Manager", "Hirdaramani Group", 14),
  card("gm-senior", "General Manager", "Kenpark Bangladesh", 24),
  card("ops-epic", "Operations Manager", "Epic Group", 12),
  card("prod-fgl", "Production Manager", "Fashion Garments (Pvt) Ltd", 11),
  card("hr-hird", "HR Executive", "Hirdaramani Group", 11),
  card("jr-hird", "Merchandiser", "Hirdaramani Group", 4),
  card("gm-other", "General Manager", "MAS Holdings", 20),
  card("female-hird", "Plant Manager", "Hirdaramani Group", 13, { gender: "female" }),
  card("male-hird", "Plant Manager", "Hirdaramani Group", 13, { gender: "male" }),
];
const db = buildTable(cards);
const query = async (sql: string, max?: number) => runQuery(db, sql, max);
const ids = (r: any) => r.candidates.map((c: any) => c.id);

const owner = {
  list: true, job: "General Manager operations, apparel, 10+ years",
  conds: [
    { kind: "employer", values: ["Hirdaramani", "Epic", "Kenpark", "FGL", "Fashion Garments"], must: true },
    { kind: "years", min: 10, max: null, must: true },
    { kind: "word", values: ["operation"], must: false },
    { kind: "title", values: ["General Manager"], must: false, current: true },
  ],
};
const asks = (reading: unknown) => async () => JSON.stringify(reading);

console.log("the owner's prompt");
{
  const r = await createFast({ ask: asks(owner), query })({ turns: ["operational profiles at Hirdaramani / Epic Group / Kenpark / FGL, minimum 10-15 years (preferably current GM)"] });
  const got = ids(r);
  ok("every senior person at the four groups is listed", ["gm-hird", "gm-senior", "ops-epic", "prod-fgl", "hr-hird", "female-hird", "male-hird"].every((id) => got.includes(id)), got.join());
  ok("the junior one and the other company are out", !got.includes("jr-hird") && !got.includes("gm-other"), got.join());
  ok("current GMs come first", got.slice(0, 2).sort().join() === "gm-hird,gm-senior", got.join());
  ok("24 years is kept (minimum is a floor)", got.includes("gm-senior"));
  ok("the Searched line says how it was read", /Hirdaramani/.test(r!.read) && /10\+ years/.test(r!.read) && /first/.test(r!.read), r!.read);
}

console.log("hard gates");
{
  const r = await createFast({ ask: asks({ ...owner, conds: [...owner.conds, { kind: "gender", values: ["female"], must: true }] }), query })({ turns: ["same, female only"] });
  const got = ids(r);
  ok("a man is never shown for female only", !got.includes("male-hird"), got.join());
  ok("the woman is first, not-on-file after and marked", got[0] === "female-hird" && r!.candidates.slice(1).every((c: any) => /Gender not on file/.test(c.reason)), JSON.stringify(r!.candidates.slice(0, 3)));
  const capped = await createFast({ ask: asks({ ...owner, conds: [owner.conds[0], { kind: "years", min: 10, max: 15, ceiling: true, must: true }] }), query })({ turns: ["10-15 years, not more than 15"] });
  ok("a named ceiling cuts", !ids(capped).includes("gm-senior") && ids(capped).includes("gm-hird"), ids(capped).join());
  const not = await createFast({ ask: asks({ ...owner, conds: [owner.conds[0], { kind: "employer", values: ["Epic"], not: true, must: true }] }), query })({ turns: ["not Epic"] });
  ok("a not-condition removes", !ids(not).includes("ops-epic") && ids(not).includes("gm-hird"), ids(not).join());
}

console.log("the self-check");
{
  // A must that keeps 1 of 7 (a describing word) is loosened: its people first, the rest after, marked.
  const strict = { ...owner, conds: [owner.conds[0], owner.conds[1], { kind: "word", values: ["operation"], must: true }] };
  const r = await createFast({ ask: asks(strict), query })({ turns: ["operational, must"] });
  ok("nobody lost when a describing must cuts too much", ids(r).length === 7, ids(r).join());
  ok("the one who meets it is first", ids(r)[0] === "ops-epic", ids(r).join());
  ok("the others say what they miss", r!.candidates.slice(1).every((c: any) => /not operation/.test(c.reason) && c.tier === "unconfirmed"));
  ok("the reply says it loosened, with both numbers", /Only 1 of 7/.test(r!.reply), r!.reply);
  // A named fact (an employer) is not loosened on the share rule.
  const musts: Cond[] = [{ kind: "employer", values: ["x"], must: true }, { kind: "years", values: [], min: 10, must: true }];
  const counts = new Map([[0, 90_000], [1, 500], [2, 40_000], [3, 400]]);
  ok("an employer that cuts 40,000 to 400 stays a must", selfCheck(musts, counts).loosened.length === 0, JSON.stringify(selfCheck(musts, counts)));
  CHECK.few = 20;
  ok("too few left loosens even a named fact", selfCheck(musts, new Map([[1, 5], [2, 40], [3, 3]])).loosened.length === 1);
}

console.log("routing and reading");
{
  const none = await createFast({ ask: async () => JSON.stringify({ list: false, conds: [] }), query })({ turns: ["what is Manish's phone"] });
  ok("not a list = the query agent answers", none === null);
  const junk = await createFast({ ask: async () => "sorry", query })({ turns: ["x"] });
  ok("an unreadable answer = the query agent answers", junk === null);
  const c = cleanReading({ list: true, job: "x", conds: [{ kind: "drop table", values: ["a"] }, { kind: "employer", values: ["O'Brien & Co"] }, { kind: "gender", values: ["unknown"] }] });
  ok("unknown kinds and bad genders are dropped", c!.conds.length === 1 && c!.conds[0].kind === "employer");
  const quoted = await createFast({ ask: asks({ list: true, job: "x", conds: [{ kind: "employer", values: ["O'Brien"], must: true }] }), query })({ turns: ["O'Brien"] });
  ok("a quote in a value cannot break the query", quoted !== null && quoted.total === 0, JSON.stringify(quoted?.reply));
}

console.log("company names from the cards");
{
  const rep = (n: string, k: number) => Array(k).fill(n);
  const expand = companyIndex([
    ...rep("Hirdaramani Group", 20), ...rep("Hirdramani (Pvt) Ltd", 2), ...rep("Kenpark Bangladesh (Hirdaramani Group)", 2),
    ...rep("Fashion Garments Ltd", 6), ...rep("Brandix", 10), ...rep("Brandex", 8), ...rep("Once (Hirdaramani Group)", 1),
  ]);
  const h = expand(["Hirdaramani"]);
  ok("a rare misspelling joins the name", h.spell.includes("hirdramani"), JSON.stringify(h));
  ok("a unit the cards name with its group is linked", h.linked.includes("kenpark bangladesh"), JSON.stringify(h));
  ok("a unit seen once is not", !h.linked.includes("once"), JSON.stringify(h));
  ok("a short form finds the full name", expand(["FGL"]).linked.includes("fashion garments"), JSON.stringify(expand(["FGL"])));
  ok("two common near names stay apart", expand(["Brandix"]).spell.length === 0, JSON.stringify(expand(["Brandix"])));

  const cs = [
    card("direct", "Plant Manager", "Hirdaramani Group", 12),
    card("typo", "Plant Manager", "Hirdramani (Pvt) Ltd", 12),
    card("unit", "Plant Manager", "Kenpark Bangladesh", 12),
    card("cv-only", "Plant Manager", "Lanka Mills", 12),
    card("referee-only", "Plant Manager", "Lanka Mills", 12),
    card("nobody", "Plant Manager", "MAS Holdings", 12),
  ];
  const extra = [
    { id: "cv-only", t: "Experience: production manager at Hirdaramani Group 2010-2018. References: Mr A" },
    { id: "referee-only", t: "Experience: Lanka Mills. Referees: Mr B, General Manager, Hirdaramani Group" },
  ];
  const tdb = buildTable(cs, ":memory:", extra);
  const r = await createFast({ ask: asks({ list: true, job: "plant manager", conds: [{ kind: "employer", values: ["Hirdaramani"], must: true }] }), query: async (sql, max) => runQuery(tdb, sql, max), employers: expand, cvText: true })({ turns: ["plant managers from Hirdaramani"] });
  const got = ids(r);
  ok("the name and its spelling come first", got.slice(0, 2).sort().join() === "direct,typo", got.join());
  ok("the unit and the CV-text mention come after, marked", got.slice(2).sort().join() === "cv-only,unit" && r!.candidates.slice(2).every((c: any) => /group company or the CV text/.test(c.reason) && c.tier === "unconfirmed"), JSON.stringify(r!.candidates));
  ok("a referee's employer is not where they worked", !got.includes("referee-only") && !got.includes("nobody"), got.join());
  ok("the reply says how many came that way", /2 more were found through/.test(r!.reply), r!.reply);
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
