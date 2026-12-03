// node src/app/master-sheet/ask.check.ts
import assert from "node:assert/strict";
import { readAsk, readTurns } from "./ask.ts";

assert.deepEqual(readAsk("Show me old lists for Finance Manager in 2023"), { kind: "lists", q: "Finance Manager", year: 2023 });
assert.deepEqual(readAsk("finance manager"), { kind: "lists", q: "finance manager", year: undefined });
assert.deepEqual(readAsk("2024"), { kind: "lists", q: "", year: 2024 });
assert.deepEqual(readAsk("Who did we headhunt from Sample Holdings?"), { kind: "people", by: "company", q: "Sample Holdings" });
assert.deepEqual(readAsk("people at Acme"), { kind: "people", by: "company", q: "Acme" });
assert.deepEqual(readAsk("who is Nimal Perera"), { kind: "people", by: "name", q: "Nimal Perera" });
assert.deepEqual(readAsk("people who are accountants"), { kind: "people", by: "title", q: "accountants" });
assert.deepEqual(readAsk("show analytics"), { kind: "insights" });
assert.deepEqual(readAsk("how many people do we hold"), { kind: "insights" });
assert.deepEqual(readAsk("my saved lists"), { kind: "saved" });
assert.deepEqual(readAsk("  "), { kind: "help" });

// Follow-ups keep the search (owner, 3 Dec: "Marketing Lead", then "Only the Master Sheet").
const mk = (texts: string[]) => readTurns(texts).at(-1)!;
assert.deepEqual(mk(["Marketing Lead", "Only the Master Sheet"]), { kind: "lists", q: "Marketing Lead", year: undefined, view: "sheets", changed: "the old lists" });
assert.equal((mk(["Marketing Lead", "only interested"]) as { outcome?: string }).outcome, "interested");
assert.equal((mk(["Marketing Lead", "not interested ones"]) as { outcome?: string }).outcome, "not");
assert.equal((mk(["Marketing Lead", "with phone numbers"]) as { has?: string }).has, "phone");
assert.equal((mk(["Marketing Lead", "only interested", "2024"]) as { outcome?: string; year?: number }).year, 2024);
assert.equal((mk(["Marketing Lead", "only interested", "2024"]) as { outcome?: string }).outcome, "interested");
assert.equal((mk(["Marketing Lead", "only the sheets", "show the people"]) as { view?: string }).view, undefined);
assert.equal((mk(["Marketing Lead", "only interested", "everyone"]) as { outcome?: string }).outcome, undefined);
assert.deepEqual(mk(["Marketing Lead", "Finance Manager"]), { kind: "lists", q: "Finance Manager", year: undefined });
assert.equal(mk(["Marketing Lead", "people at Acme"]).kind, "people");
console.log("master sheet ask: ok");
assert.deepEqual(
  (({ outcome, view }) => ({ outcome, view }))(mk(["Finance Manager", "Only the Master Sheet", "only interested"]) as { outcome?: string; view?: string }),
  { outcome: "interested", view: undefined },
);
assert.equal(readAsk("hi").kind, "chat");
assert.equal(readAsk("Hello there").kind, "chat");
assert.equal(readAsk("thanks").kind, "chat");
assert.equal(readAsk("how are you?").kind, "chat");
assert.equal(readAsk("HR Manager").kind, "lists");
assert.equal(mk(["Finance Manager", "thanks"]).kind, "chat");
console.log("master sheet follow-ups: ok");
