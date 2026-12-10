/**
 * Gender from first names (services/chip-search/gender.ts, 30 Nov 2026): each first name asked once
 * and kept, unclear names give nobody a gender, and the table uses it only where the card has none.
 */
import { firstNameOf, genderOfName, learnNames, readAnswer } from "../services/chip-search/gender";
import { buildTable, runQuery } from "../services/chip-search/table";

let pass = 0, fail = 0;
const ok = (l: string, cond: boolean, detail = "") => {
  if (cond) { pass++; console.log(`  ok   ${l}`); } else { fail++; console.log(`  FAIL ${l} ${detail}`); }
};

console.log("first names");
ok("the given name, lower case", firstNameOf("Wasana Gayathree") === "wasana");
ok("initials are skipped", firstNameOf("K. Sivatharsan") === "sivatharsan" && firstNameOf("A B Perera") === "perera");
ok("no name, no first name", firstNameOf(null) === "" && firstNameOf("  ") === "");

console.log("the model's answer");
ok("read by number", JSON.stringify(readAnswer('{"1":"f","2":"m","3":"x"}', 3)) === '["f","m","?"]');
ok("not JSON is nothing", readAnswer("I think", 2) === null && readAnswer(null, 2) === null);

console.log("asked once, kept");
{
  const seen: string[] = [];
  const ask = async (_s: string, user: string) => {
    seen.push(user);
    const n = user.split("\n").length;
    return JSON.stringify(Object.fromEntries(Array.from({ length: n }, (_, i) => [String(i + 1), user.split("\n")[i].endsWith("a") ? "f" : "m"])));
  };
  const known: Record<string, "f" | "m" | "?"> = { nimal: "m" };
  const r = await learnNames(["nimal", "wasana", "kamal", "wasana", ""], known, ask);
  ok("only names never asked are asked, each once", seen.length === 1 && seen[0] === "1. wasana\n2. kamal", JSON.stringify(seen));
  ok("the answers are kept", known.wasana === "f" && known.kamal === "m" && r.asked === 2 && r.left === 0);
  const r2 = await learnNames(["wasana", "kamal"], known, ask);
  ok("the next run asks nothing", seen.length === 1 && r2.asked === 0);
  const bad = await learnNames(["zara"], known, async () => "no idea");
  ok("a failed batch is left for next time", !("zara" in known) && bad.failed === 1 && bad.left === 1);
  ok("a full name gives its first name's gender", genderOfName("Wasana Gayathree", known) === "f" && genderOfName("Unknown Person", known) === undefined);
  known.chamath = "?";
  ok("an unclear name gives no gender", genderOfName("Chamath Perera", known) === undefined);
  ok("curated Muslim/international given names work without cache (surname-safe)",
    genderOfName("Mohamed Ashfaq", {}) === "m" &&
    genderOfName("Fathima Mohamed", {}) === "f" &&
    genderOfName("Md. Tanvir Hossain", {}) === "m" &&
    genderOfName("Tharanga Perera", {}) === undefined);
}

console.log("the table");
{
  const card = (id: string, gender: string | null) => ({ id, searchable: true, title: "Accountant", roles: ["accountant"], level: 1, years: 4, place: null, gender, jobs: [], quals: [], skills: [], languages: [] });
  const db = buildTable([card("a", null), card("b", "male"), card("c", null)], ":memory:", [{ id: "a", g: "f" }, { id: "b", g: "f" }, { id: "c" }], { cvText: false });
  const row = (id: string) => { const q = runQuery(db, `select gender, gender_from from people where id='${id}'`); return q.ok ? q.rows[0].join("/") : q.error; };
  ok("no gender on the card: the name's", row("a") === "female/name", row("a"));
  ok("a recorded gender always wins", row("b") === "male/record", row("b"));
  ok("no answer for the name: still not on file", row("c") === "/", row("c"));
}

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
