/**
 * Referee calls made from an Excel Tables row (2 Dec 2026): several calls per person, each
 * one a Referee Call / Profile Feedback row that goes into the End of day; a call of today
 * can be changed by its id and taken off with empty feedback.
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "c141-linkcalls-"));
process.chdir(tmp);
const { repo } = await import("@/data/store");

let pass = 0, fail = 0;
const eq = (l: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log(`${ok ? "  ok  " : "  FAIL"} ${l}${ok ? "" : `  got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`);
};

repo.reset();
const openingId = repo.openings()[0].id;
const scope = { openingId, addedBy: "u_test", date: "2026-12-02", linkVaultId: "lv_1" };
const calls = () => repo.refereeCalls(openingId, { userId: "u_test", date: "2026-12-02" }).filter((c) => c.linkVaultId === "lv_1");

const first = repo.saveLinkCall(scope, { company: "Lanka Tiles", referral: "Ishara Gamage", contactNumber: "077 400 1122", feedback: "Will share the contact", result: null });
repo.saveLinkCall(scope, { company: "Lanka Tiles", referral: "Reception", feedback: "No answer", result: null });
eq("two calls for one person", calls().map((c) => c.referral), ["Ishara Gamage", "Reception"]);
eq("the referee's own number is kept, not the person's", calls()[0].contactNumber, "077 400 1122");
eq("the row's company", calls()[0].company, "Lanka Tiles");

repo.saveLinkCall(scope, { callId: first!.id, company: "Lanka Tiles", referral: "Ishara Gamage", contactNumber: "077 400 1122", feedback: "Shared the number", result: "positive" });
eq("a change keeps one call", calls().length, 2);
eq("and holds the new words and result", [calls()[0].feedback, calls()[0].result], ["Shared the number", "positive"]);

repo.saveLinkCall(scope, { callId: first!.id, company: "Lanka Tiles", referral: "", feedback: "", result: null });
eq("empty takes it off", calls().map((c) => c.referral), ["Reception"]);

repo.saveLinkCall({ ...scope, addedBy: "u_other" }, { callId: calls()[0].id, company: "Lanka Tiles", referral: "", feedback: "", result: null });
eq("another TA cannot take it off", calls().length, 1);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
