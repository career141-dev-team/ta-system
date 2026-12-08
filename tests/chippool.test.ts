/**
 * Stage 2 Postgres pool mode (services/chip-search/pool.ts, chipSearch.ts,
 * agent2.ts, pg.ts): verifies that `cardDerived` builds normalized singular/plural
 * title words, `createSearch({ cardsFor })` matches in-memory `createSearch`,
 * and `createQueryAgent({ byIds })` runs without holding cards in memory.
 * The same rule against real Postgres: tests/chippg.test.ts.
 */
import assert from "node:assert/strict";
import { createSearch } from "../convex/lib/search/chipSearch";
import { cardDerived } from "../services/chip-search/pg";
import { createQueryAgent } from "../services/chip-search/agent2";

const cards = [
  {
    id: "c1",
    searchable: true,
    roles: ["accountant"],
    family: "Finance",
    level: 4,
    title: "Senior Accountant",
    place: "lk-colombo",
    country: "LK",
    years: 6,
    jobs: [{ role: "accountant", level: 4, title: "Senior Accountant", company: "Brandix", companyTypes: ["apparel"], country: "LK", start: "2020-01", end: "present", internship: false }],
    quals: [{ id: "cima", status: "member" }],
    skills: ["Excel", "SAP"],
    companyTypesNow: ["apparel"],
    companyTypesEver: ["apparel"],
    employers: ["Brandix"],
    languages: ["English"],
    cvDate: "2026-11-01",
    text: "senior accountant brandix excel sap cima",
  },
  {
    id: "c2",
    searchable: true,
    roles: ["software_engineer"],
    family: "IT & Software",
    level: 3,
    title: "Software Engineer",
    place: "lk-kandy",
    country: "LK",
    years: 4,
    jobs: [{ role: "software_engineer", level: 3, title: "Software Engineer", company: "WSO2", companyTypes: ["software"], country: "LK", start: "2022-01", end: "present", internship: false }],
    quals: [],
    skills: ["TypeScript", "React"],
    companyTypesNow: ["software"],
    companyTypesEver: ["software"],
    employers: ["WSO2"],
    languages: ["English"],
    cvDate: "2026-11-01",
    text: "software engineer wso2 typescript react",
  },
];

// 1. cardDerived gives each title's words, singular and plural, for the GIN match
const d1 = cardDerived(cards[0]);
assert.ok(d1.titles.length >= 1, "titles should be populated");
const tokSet = new Set(d1.titles[0]);
assert.ok(tokSet.has("accountant") && tokSet.has("accountants"), "should include singular and plural");

// 2. createSearch({ cardsFor }) matches in-memory createSearch(cards)
const askNull = async () => null;
const memSearch = createSearch(cards, askNull);
const poolSearch = createSearch(
  {
    cardsFor: async (q) => {
      if (q.keepAll && q.ids) return cards.filter((c) => q.ids!.includes(c.id));
      if (q.everyone) return cards;
      return cards.filter((c) => {
        const titleHit = cardDerived(c).titles.some((t) => q.nameWords.some((nw) => nw.every((w) => t.includes(w))));
        const roleHit = q.rolesKept.some((r) => c.roles.includes(r));
        return titleHit || roleHit;
      });
    },
  },
  askNull,
);

const memRes = await memSearch(["accountant colombo"], { inspect: false });
const poolRes = await poolSearch(["accountant colombo"], { inspect: false });
assert.deepEqual(
  poolRes.hits.map((h: any) => h.card.id),
  memRes.hits.map((h: any) => h.card.id),
);
assert.equal(poolRes.hits[0]?.card.id, "c1");

// 3. createQueryAgent({ byIds }) resolves cards on demand
let fetchedBatches = 0;
const agent = createQueryAgent(
  {
    byIds: async (ids) => {
      fetchedBatches++;
      return new Map(cards.filter((c) => ids.includes(c.id)).map((c) => [c.id, c]));
    },
  },
  async () => ({ ok: true, columns: ["id"], rows: [["c1"]], more: false }),
  "Table people (id, title)",
  async ({ messages }) => {
    const step = messages.length;
    if (step === 1) {
      return {
        stop_reason: "tool_use",
        content: [{ type: "tool_use", id: "t1", name: "query", input: { sql: "select id from people", why: "All accountants" } }],
      };
    }
    return {
      stop_reason: "tool_use",
      content: [
        {
          type: "tool_use",
          id: "t2",
          name: "finish",
          input: {
            reply: "1 accountant found.",
            searched: "Accountant: 1",
            final_sql: "select id from people",
            candidates: [{ id: "c1", fit: 90, reason: "Senior Accountant at Brandix" }],
          },
        },
      ],
    };
  },
);

const ans = await agent({ turns: ["accountant"] });
assert.ok(ans && ans.candidates.length === 1);
assert.equal(ans.candidates[0].id, "c1");
assert.ok(fetchedBatches >= 1, "byIds should be called");

console.log("3 passed, 0 failed");
