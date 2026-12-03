/**
 * A referee is a person (30 Sep): the CV reading returned a Security Manager's
 * duty bullets as seven referees. These are those lines, word for word.
 */
import { cleanRefereeName, cvTextForModel, hasRefereeSection, isPlausibleReferee, looksLikePersonName } from "../convex/lib/refereeCheck";

let pass = 0, fail = 0;
const eq = (l: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log(`${ok ? "  ok  " : "  FAIL"} ${l}${ok ? "" : `  got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`);
};

console.log("\nduty bullets are not referees");
for (const line of [
  "Took part in active Battle Operation Duties northern area in Sri Lanka.",
  "Delivered regular training sessions on safety and SOPs for security guards",
  "Established and enforced Standard Operating Procedures (SOPs) for:",
  "Screened daily incident/security reports and addressed any abnormalities promptly.",
  "Monitored and maintained CCTV and intruder alarm systems across all facilities.",
  "Monitored and controlled CAPEX and OPEX using SAP",
  "Handled local and international procurement operations:",
]) {
  eq(line.slice(0, 40), isPlausibleReferee({ name: line, company: "Somewhere" }), false);
}

console.log("\nreal referees are kept");
eq("name + phone", isPlausibleReferee({ name: "Nimal Perera", contactNo: "+94 77 123 4567" }), true);
eq("initials and a title", isPlausibleReferee({ name: "Mr. K. A. Perera", designation: "General Manager" }), true);
eq("rank", isPlausibleReferee({ name: "Col. S. Fernando", company: "Sri Lanka Army" }), true);
eq("Dr.", looksLikePersonName("Dr. Anura Silva"), true);
eq("a name with nothing to reach or place them is not a referee", isPlausibleReferee({ name: "Nimal Perera" }), false);
eq("empty", isPlausibleReferee({ name: "", email: "a@b.com" }), false);

console.log("\nnumbered and noted names are kept, cleaned (2 Dec 2026)");
eq("01. numbered", cleanRefereeName("01. Mr. Gihan Fernando"), "Mr. Gihan Fernando");
eq("1) numbered", cleanRefereeName("1) Ms. Nilanthi Fonseka"), "Ms. Nilanthi Fonseka");
eq("(2) numbered", cleanRefereeName("(2) Mr. Bryan Baptist"), "Mr. Bryan Baptist");
eq("(Retd) note", cleanRefereeName("Mr. S. Weeraratne (Retd)"), "Mr. S. Weeraratne");
eq("plain name unchanged", cleanRefereeName("Kanchana Panditha"), "Kanchana Panditha");
eq("numbered referee is a person", isPlausibleReferee({ name: "02. Mr. Kithsiri Perera", contactNo: "0771234567" }), true);
eq("(Retd) referee is a person", isPlausibleReferee({ name: "Mr. S. Weeraratne (Retd)", designation: "General Manager" }), true);
eq("a duty bullet with a number is still not", isPlausibleReferee({ name: "1. Monitored CCTV systems", company: "X" }), false);

console.log("\nthe end of a long CV reaches the reader (2 Dec 2026)");
const short = "SKILLS\nJava\nREFEREES\nMr. A";
eq("short CV sent whole", cvTextForModel(short), short);
const long = "Work ".repeat(5000) + "\nREFEREES\nMr. Nimal Perera, Manager, X Ltd, 0771234567";
const sent = cvTextForModel(long);
eq("long CV keeps its referees", sent.includes("Mr. Nimal Perera, Manager, X Ltd, 0771234567"), true);
eq("long CV keeps its start", sent.startsWith("Work Work"), true);
eq("long CV stays bounded", sent.length <= 16_000 + 4_000 + 60, true);

console.log("\na referee section in the CV text (2 Dec 2026)");
eq("heading line", hasRefereeSection("SKILLS\nJava\n\nREFEREES\nMr. A Perera, Manager"), true);
eq("non-related heading", hasRefereeSection("x\n Non related referees\n01. Mr. Gihan"), true);
eq("inline heading", hasRefereeSection("REFEREES: Mr. Jude, Head of Marketing"), true);
eq("available on request", hasRefereeSection("REFERENCES\nAvailable upon request."), false);
eq("no section", hasRefereeSection("SKILLS\nJava\nEDUCATION\nBSc"), false);

console.log(`\n${pass} passed, ${fail} failed\n`);
process.exit(fail ? 1 : 0);
