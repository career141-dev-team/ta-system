/**
 * The AI reader's safety check and the set rebuilt from CV file names
 * (convex/lib/directorReplyAi.ts, 23 Oct). Pure — no model is called.
 */
import { readFileSync } from "node:fs";
import { combineReply, directorReplyPrompt, matchCvFiles, nameFromCvFile, readAiAnswer, someoneNamed } from "../convex/lib/directorReplyAi";

let pass = 0, fail = 0;
const eq = (l: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log(`${ok ? "  ok  " : "  FAIL"} ${l}${ok ? "" : `  got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`);
};

const roster = [
  { applicationId: "a1", name: "Rizny Ahamed" },
  { applicationId: "a2", name: "Kanishka Perera" },
  { applicationId: "a3", name: "Dinuksha Thanthriwaththa" },
  { applicationId: "a4", name: "Chamika Balasuriya" },
];

console.log("\nthe owner's rules, from the model's answer");
const r = readAiAnswer(JSON.stringify({
  decisions: [
    { n: 1, decision: "shortlisted", reason: "", task: "" },
    { n: 2, decision: "shortlisted", reason: "", task: "follow up on updated CV" },
    { n: 3, decision: "optional", reason: "expensive", task: "" },
    { n: 4, decision: "no_decision", reason: "", task: "what's her age?" },
  ],
  namesNotInList: [],
  confident: true,
}), roster);
eq("clear when every candidate is read once, confidently", r.clear, true);
eq("shortlisted and optional go to the shortlist; a question stays (hold)", r.decisions.map((d) => d.outcome), ["shortlisted", "shortlisted", "shortlisted", "hold"]);
eq("optional is noted", r.decisions[2].evidence, "Optional — expensive");
eq("the TA's task is kept", r.decisions[3].evidence, "TA task: what's her age?");
eq("not shortlisted becomes rejected", readAiAnswer({ decisions: [{ n: 1, decision: "not_shortlisted", reason: "sourced previously" }], confident: true }, roster.slice(0, 1)).decisions[0].outcome, "rejected");

console.log("\nnothing acts on a doubtful answer");
eq("not confident → review", readAiAnswer({ decisions: [{ n: 1, decision: "shortlisted" }], confident: false }, roster.slice(0, 1)).clear, false);
eq("a person missing → review", readAiAnswer({ decisions: [{ n: 1, decision: "shortlisted" }], confident: true }, roster.slice(0, 2)).clear, false);
eq("a name not in the set → review", readAiAnswer({ decisions: [{ n: 1, decision: "shortlisted" }], namesNotInList: ["Ruwan"], confident: true }, roster.slice(0, 1)).clear, false);
eq("a number outside the set → review", readAiAnswer({ decisions: [{ n: 9, decision: "shortlisted" }], confident: true }, roster.slice(0, 1)).clear, false);
eq("an unknown decision word → review", readAiAnswer({ decisions: [{ n: 1, decision: "maybe" }], confident: true }, roster.slice(0, 1)).clear, false);
eq("not JSON at all → review", readAiAnswer("sorry, I cannot", roster).clear, false);
eq("JSON in a code fence is read", readAiAnswer('```json\n{"decisions":[{"n":1,"decision":"shortlisted"}],"confident":true}\n```', roster.slice(0, 1)).clear, true);

console.log("\nthe set from the CV file names");
eq("the name of a CV file", nameFromCvFile("Rizny Ahamed - Career141.pdf"), "Rizny Ahamed");
eq("…in capitals too", nameFromCvFile("ANURA SHANTHA - CAREER141.pdf"), "ANURA SHANTHA");
const people = [
  { applicationId: "x1", name: "Rizny Ahamed" },
  { applicationId: "x2", name: "Kanishka Perera" },
  { applicationId: "x3", name: "Ilyas Mohamed" },
  { applicationId: "x4", name: "Kasun Perera" },
];
const m = matchCvFiles(["Rizny Ahamed - Career141.pdf", "KANISHKA PERERA - CAREER141.pdf", "ILYAS - CAREER141.pdf", "DeltaSpike - FINANCE MANAGER - 2026-10-22.xlsx", "image001.png"], people);
eq("each CV matched to its candidate; the table and images ignored", m.roster.map((x) => x.applicationId), ["x1", "x2", "x3"]);
eq("a surname two people share does not pick one", matchCvFiles(["Perera - Career141.pdf"], people).unmatched, ["Perera"]);
eq("a CV that matches nobody is reported", matchCvFiles(["Nimal Silva - Career141.pdf"], people).unmatched, ["Nimal Silva"]);

console.log("\nsomeone already on the opening");
const twice = [{ name: "Akalanka Samarawickrama" }, { name: "Akalanka Samarawickrama" }, { name: "Sameera Lokuwithana" }];
eq("the same person twice is still there", someoneNamed("Akalanka Samarawickrama - Career141.pdf", twice), true);
eq("one shared word is not enough for two", someoneNamed("Akalanka Perera.pdf", twice), false);
eq("nobody by that name", someoneNamed("Nimal Silva.pdf", twice), false);

console.log("\nwords and attached CVs read together (16 Dec; made-up names)");
const set4 = [
  { applicationId: "s1", name: "Aruna Testwala" },
  { applicationId: "s2", name: "Binu Sampleratne" },
  { applicationId: "s3", name: "Chathu Mockgoda" },
  { applicationId: "s4", name: "Dilan Fakesinghe" },
];
const all = set4.map((x) => ({ applicationId: x.applicationId, outcome: "shortlisted" as const, evidence: "All shortlisted" }));
const c1 = combineReply(set4, ["Aruna Testwala - Career141.pdf"], all);
eq("'All shortlisted' with one CV attached: all four shortlisted", c1.decisions.map((d) => d.outcome), ["shortlisted", "shortlisted", "shortlisted", "shortlisted"]);
eq("... and safe to apply", c1.clear, true);
const c2 = combineReply(set4, ["Binu Sampleratne.pdf", "Chathu Mockgoda - CV.pdf"], []);
eq("CVs only, words unread: attached shortlisted, nobody else decided", c2.decisions.map((d) => [d.applicationId, d.outcome]), [["s2", "shortlisted"], ["s3", "shortlisted"]]);
eq("... clear: silence never moves anybody", c2.clear, true);
const c3 = combineReply(set4, ["Binu Sampleratne.pdf"], [{ applicationId: "s2", outcome: "rejected", evidence: "not suitable" }, { applicationId: "s4", outcome: "rejected", evidence: "no relevance" }]);
eq("attached but the words say no: held for a lead; the rest as written", c3.decisions.map((d) => [d.applicationId, d.outcome]), [["s2", "hold"], ["s4", "rejected"]]);
eq("... and named as a conflict", c3.conflicts, ["Binu Sampleratne"]);
const c4 = combineReply(set4, ["Aruna Testwala.pdf"], [{ applicationId: "s1", outcome: "shortlisted", evidence: "Optional" }]);
eq("the words' note rides with the attached CV", c4.decisions[0].evidence, "CV attached in the reply - Optional");
const c5 = combineReply(set4, ["Aruna Testwala.pdf", "Nobody Elsewhere.pdf"], []);
eq("a CV of somebody not in the set: not safe", c5.clear, false);
eq("... and said", c5.problems, ['The attached CV "Nobody Elsewhere" is not anybody in this set.']);
eq("re-saved CV with a different file look still matches", combineReply(set4, ["DILAN FAKESINGHE (1).docx"], []).decisions.map((d) => d.applicationId), ["s4"]);
eq("the model is told whose CVs came back", directorReplyPrompt(set4, "Other two shortlisted", "director", ["Binu Sampleratne"]).includes("attached the CVs of: Binu Sampleratne"), true);
eq("no attachments, no such line", directorReplyPrompt(set4, "ok").includes("attached the CVs"), false);

console.log("\nthe mail reader tries the set's thread first (16 Dec)");
const proc = readFileSync("convex/mailIntake/process.ts", "utf8");
const dec = readFileSync("convex/mailIntake/decisions.ts", "utf8");
eq("a reply with CVs is read in its thread, with the CV names", /attachedFiles: cvs\.map/.test(proc), true);
eq("only the Director or a client, never a TA's own resend", /const threadReply = cvs\.length > 0 && reviewerWrote/.test(proc), true);
eq("a reply in no set's thread writes nothing and falls back to the subject", /if \(args\.attachedFiles\?\.length && \(!chosen \|\| matched\.method === "subject"/.test(dec), true);
eq("the repair can read replies with CVs", /withCvs: v\.optional\(v\.boolean\(\)\)/.test(dec), true);

console.log(`\n${pass} passed, ${fail} failed`);
process.exitCode = fail ? 1 : 0;
