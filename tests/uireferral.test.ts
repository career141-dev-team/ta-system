/**
 * The new UI's Referees chat on the real referees (2 Dec 2026): what it sends and what it draws.
 */
import { readReferralBody, uiReferees } from "../src/lib/uiReferral";

let pass = 0, fail = 0;
const eq = (l: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log(`${ok ? "  ok  " : "  FAIL"} ${l}${ok ? "" : `  got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`);
};

console.log("\nwhat the chat sends");
eq("one message", readReferralBody({ q: "HR Managers at Dialog" }), { ok: true, body: { q: "HR Managers at Dialog", drop: [] } });
eq("last three messages, newest last", readReferralBody({ q: "a\nb\nc\nd" }), { ok: true, body: { q: "b. c. d", drop: [] } });
eq("empty refused", readReferralBody({ q: "  " }).ok, false);
eq("no q refused", readReferralBody({}).ok, false);
eq("long kept to the newest 500", (readReferralBody({ q: "x".repeat(900) }) as { body: { q: string } }).body.q.length, 500);
eq("drop cleaned and unique", (readReferralBody({ q: "a", drop: [" Dialog ", "Dialog", 5, ""] }) as { body: { drop: string[] } }).body.drop, ["Dialog"]);

console.log("\nwhat the chat draws");
const found = {
  criteria: { designations: ["HR Manager", "Head of HR"], companies: ["Dialog"], name: null, loose: null, needsContact: false, industry: null, summary: "" },
  people: [
    { id: "r1", name: "Nimal Perera", designation: "HR Manager", company: "Dialog", phone: "0771234567", email: null, relationship: null, at: Date.UTC(2025, 2, 10), why: [], namedByCount: 2, namedBy: [{ id: "c1", fullName: "Kasun Silva", title: "", employer: "" }, { id: "c2", fullName: "Ama Dias", title: "", employer: "" }] },
    { id: "r2", name: "Sunil Fernando", designation: null, company: "Dialog", phone: null, email: "s@x.lk", relationship: "Former manager", at: 0, why: [], namedByCount: 1, namedBy: [{ id: "c3", fullName: "Ruwan", title: "", employer: "" }] },
  ],
};
const cv = { id: "k1", name: "Nimal Perera", title: "HR Lead", company: "Dialog", city: "Colombo" };
const out = uiReferees(found, ["head of hr"], (n) => (n === "Nimal Perera" ? cv : null));
eq("chips from the reading, a dropped one left out", out.chips, [{ label: "HR Manager", kind: "title" }, { label: "Dialog", kind: "company" }]);
eq("first referee", out.referees[0], { id: "r1", name: "Nimal Perera", title: "HR Manager", company: "Dialog", phone: "0771234567", namedBy: ["Kasun Silva", "Ama Dias"], read: "Mar 2025", cv });
eq("missing fields left out, no date, no CV", out.referees[1], { id: "r2", name: "Sunil Fernando", company: "Dialog", email: "s@x.lk", relationship: "Former manager", namedBy: ["Ruwan"], read: "", cv: null });

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
