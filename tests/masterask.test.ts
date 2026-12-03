/** The Master Sheet chat read by AI: only known fields come through, and a filter keeps the
 *  rest of the search it narrows. Made-up answers only. */
import assert from "node:assert/strict";
import { cleanMaster, masterTurn, type MasterAsk } from "../convex/ui/masterAskRules";

const last: MasterAsk = { kind: "lists", q: "Marketing Lead", year: 2024, outcome: "interested" };

assert.deepEqual(cleanMaster({ do: "search", q: "COO", year: 2023, reply: "Here." })?.ask, { kind: "lists", q: "COO", year: 2023 });
assert.equal(cleanMaster({ do: "search", q: "", reply: "x" }), null, "a search needs words");

// "only the ones from Dialog with a phone": keeps the position, year and outcome.
const f = cleanMaster({ do: "filter", where: "Dialog", has: "phone", reply: "Narrowed." }, last)!;
assert.deepEqual(f.ask, { kind: "lists", q: "Marketing Lead", year: 2024, outcome: "interested", has: "phone", where: "Dialog", view: undefined, changed: "filter" });
// "everyone again": outcome cleared, the rest kept.
assert.equal((cleanMaster({ do: "filter", outcome: null, reply: "" }, last)!.ask as { outcome?: string }).outcome, undefined);
assert.equal((cleanMaster({ do: "filter", outcome: "hired", reply: "" }, last)!.ask as { outcome?: string }).outcome, undefined, "unknown outcome dropped");
assert.equal((cleanMaster({ do: "filter", view: "sheets", reply: "" }, last)!.ask as { view?: string }).view, "sheets");
assert.equal((cleanMaster({ do: "filter", year: 1850, reply: "" }, last)!.ask as { year?: number }).year, undefined, "a year out of range is dropped");

assert.deepEqual(cleanMaster({ do: "people", by: "company", q: "Hayleys", reply: "" })?.ask, { kind: "people", by: "company", q: "Hayleys" });
assert.equal(cleanMaster({ do: "people", by: "phone", q: "077" }), null);
assert.deepEqual(cleanMaster({ do: "answer", reply: "30 of them were interested." })?.ask, { kind: "chat", say: "30 of them were interested." });
assert.equal(cleanMaster({ do: "answer", reply: "" }), null);
assert.equal(cleanMaster({ do: "delete everything", reply: "ok" }), null, "nothing outside the list of things it may do");
assert.equal(cleanMaster("not json"), null);

const turn = masterTurn([{ said: "Marketing Lead", state: last }], "only Dialog", "Search: 40 people");
assert.ok(turn.includes("Marketing Lead") && turn.includes("only Dialog") && turn.includes("40 people"));

console.log("master sheet AI chat: ok");
