import assert from "node:assert/strict";
import { rowHasCv } from "../src/lib/linkRowHasCv.ts";

// Undecided possible match -> hasCv is false even if matched person has a CV
assert.equal(rowHasCv({ candidateId: null, cvMatch: { decided: null, hasCv: true } }), false);
assert.equal(rowHasCv({ candidateId: "cand_1", cvMatch: { decided: undefined, hasCv: true } }), false);

// Decided "same" -> hasCv is true
assert.equal(rowHasCv({ candidateId: null, cvMatch: { decided: "same", hasCv: true } }), true);
assert.equal(rowHasCv({ candidateId: "cand_1", cvMatch: { decided: "same" } }), true);

// Decided "different" -> only linked candidateId counts
assert.equal(rowHasCv({ candidateId: null, cvMatch: { decided: "different", hasCv: true } }), false);
assert.equal(rowHasCv({ candidateId: "cand_1", cvMatch: { decided: "different", hasCv: true } }), true);

// No cvMatch -> linked candidateId
assert.equal(rowHasCv({ candidateId: null, cvMatch: null }), false);
assert.equal(rowHasCv({ candidateId: "cand_1", cvMatch: null }), true);

console.log("linkRowHasCv ok");
