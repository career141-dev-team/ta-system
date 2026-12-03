// node src/app/master-sheet/ask.check.ts
import assert from "node:assert/strict";
import { readAsk } from "./ask.ts";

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
console.log("master sheet ask: ok");
