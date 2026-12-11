// node "src/app/openings/[id]/cvAgent.check.ts"
import assert from "node:assert/strict";
import { boxLines, fromSaved, runAgent, toSaved, MAX_W, type BoxContent } from "./cvAgent.ts";

const start: BoxContent = { designation: "UI/UX Designer", company: "MAS Bodyline", notice: "30 Days", notes: [] };
const cv = "Rashini. 5 years of experience. Skills: Figma, Prototyping.";

let r = runAgent("move it up", null, start, cv);
assert.equal(r.box, null);
assert.match(r.reply, /add the green box/);

r = runAgent("Add a green box and put expected salary 550k, note available for interviews after 5pm", null, start, cv);
assert.ok(r.box);
const lines = boxLines(r.box!.content);
assert.equal(lines[0], "CAREER141 CANDIDATE");
assert.ok(lines.includes("CURRENT DESIGNATION - UI/UX Designer"));
assert.ok(lines.includes("EXPECTED SALARY - 550k"), lines.join("|"));
assert.ok(lines.includes("NOTE:-") && lines.some((l) => /after 5pm/.test(l)), lines.join("|"));

let b = r.box!;
r = runAgent("set notice period to 1 month", b, start, cv);
assert.ok(boxLines(r.box!.content).includes("NOTICE PERIOD - 1 month"));
b = r.box!;

r = runAgent("move the box to the bottom left", b, start, cv);
assert.equal(r.box!.x, 2);
assert.equal(r.box!.y, 80);

for (let i = 0; i < 10; i++) b = runAgent("make the box wider", b, start, cv).box!;
assert.equal(b.w, MAX_W);

r = runAgent("remove the current company", b, start, cv);
assert.ok(!boxLines(r.box!.content).some((l) => l.startsWith("CURRENT COMPANY")));

r = runAgent("does she know Figma?", b, start, cv);
assert.equal(r.box, b);
assert.match(r.reply, /Figma/);

r = runAgent("remove the green box", b, start, cv);
assert.equal(r.box, null);
// A card with no CV: details typed plainly, no verb, fill the box; a question does not.
const blank = runAgent("add the green box", null, start, "").box!;
const plain = runAgent("expected salary 550k and notice period 1 month", blank, start, "");
assert.deepEqual([plain.box!.content.expectedSalary, plain.box!.content.notice], ["550k", "1 month"]);
const ask = runAgent("what is the notice period?", plain.box, start, "");
assert.equal(ask.asked, true);
assert.equal(ask.box!.content.notice, "1 month");

console.log("cv agent: ok");

// A saved position comes back where it was left.
const page = { width: 595, height: 842 };
const back = fromSaved(toSaved({ x: 40, y: 12, w: 45, content: start }, page), page, start);
assert.deepEqual([back.x, back.y, back.w].map((n) => Math.round(n * 100) / 100), [40, 12, 45]);
// Lines typed with Shift+Enter are separate details.
const two = runAgent("add the green box with expected salary 200k" + String.fromCharCode(10) + "notice 1 month", null, { notes: [] }, cv).box!;
assert.deepEqual([two.content.expectedSalary, two.content.notice], ["200k", "1 month"]);

// QA 11 Dec 2026: two notes typed together are two notes.
import { fromLines, splitNote, tidyNotes } from "./cvAgent.ts";
assert.deepEqual(splitNote("not sanjeev / second line"), ["not sanjeev", "second line"]);
assert.deepEqual(splitNote("- first\n- second"), ["first", "second"]);
assert.deepEqual(splitNote("salary 550k - 600k"), ["salary 550k - 600k"]);
assert.deepEqual(splitNote("came via 12/03 referral"), ["came via 12/03 referral"]);
assert.deepEqual(splitNote("ready now  open to travel"), ["ready now", "open to travel"]);
r = runAgent("add the green box, note: not sanjeev\nsecond line\nsanjeev test", null, start, cv);
assert.deepEqual(r.box!.content.notes, ["not sanjeev", "second line", "sanjeev test"]);
assert.deepEqual(tidyNotes({ notes: ["a / b"] }).notes, ["a", "b"]);
const edited = fromLines("CAREER141 CANDIDATE\nCURRENT DESIGNATION - Lead\nCURRENT COMPANY - \nNOTE:-\n- one\n- two / three", start);
assert.equal(edited.designation, "Lead");
assert.equal(edited.company, undefined);
assert.equal(edited.notice, undefined);
assert.deepEqual(edited.notes, ["one", "two", "three"]);
console.log("notes ok");

// QA 11 Dec 2026: one note, not all; delete the box.
{
  const b3 = runAgent("add the green box, note: alpha\nbeta\ngamma", null, start, cv).box!;
  assert.deepEqual(runAgent("remove the last note", b3, start, cv).box!.content.notes, ["alpha", "beta"]);
  assert.deepEqual(runAgent("remove note 1", b3, start, cv).box!.content.notes, ["beta", "gamma"]);
  assert.deepEqual(runAgent("delete the second note", b3, start, cv).box!.content.notes, ["alpha", "gamma"]);
  assert.deepEqual(runAgent("remove the note beta", b3, start, cv).box!.content.notes, ["alpha", "gamma"]);
  assert.deepEqual(runAgent("remove all notes", b3, start, cv).box!.content.notes, []);
  assert.equal(runAgent("delete the box", b3, start, cv).box, null);
  assert.equal(runAgent("delete it", b3, start, cv).box, null);
  console.log("remove ok");
}

// Gender (11 Dec 2026): kept through an edit in the box, never printed in it.
const g = fromLines("NOTE:-\n- x", { notes: [], gender: "Male" });
assert.equal(g.gender, "Male");
assert.ok(!boxLines(g).join("\n").includes("Male"));
console.log("gender ok");
