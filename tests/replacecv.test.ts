// A CV the TA replaced overwrites the candidate's details (owner, 11 Dec 2026).
// Was: the new file only filled what was empty (29 Sep).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const extraction = readFileSync("convex/cvs/cvExtraction.ts", "utf8");
assert.match(extraction, /keepDetails \? \{ replacedCv: true \} : \{\}/, "a replaced CV is saved with replacedCv");
assert.doesNotMatch(extraction, /keepDetails \? \{ fillBlanksOnly: true \}/, "a replaced CV no longer fills blanks only");

const save = readFileSync("convex/candidates/candidates.ts", "utf8");
assert.match(save, /isGhost = !keepDetails && !replacedCv/, "a replaced CV's person is never merged as a ghost");
assert.match(save, /else if \(replacedCv\) delete definedPatches\.status/, "their status stays");
console.log("replace cv: ok");
