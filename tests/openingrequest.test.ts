/**
 * An opening as a chip-search request (convex/lib/search/openingRequest, 2 Dec 2026):
 * the words it writes, and that the search's own no-model reader reads them back
 * as the right chips - job, years, town, industry as a preference, must-haves.
 */
import { openingRequest } from "../convex/lib/search/openingRequest";
import { readConversation, chipLabel } from "../convex/lib/search/ruleReader";

let pass = 0, fail = 0;
const ok = (l: string, cond: boolean, detail = "") => {
  if (cond) { pass++; console.log(`  ok   ${l}`); }
  else { fail++; console.log(`  FAIL ${l} ${detail}`); }
};
const chips = (text: string) => readConversation([text]).chips.map((c) => chipLabel(c));

console.log("a full opening");
const full = openingRequest({
  title: "Finance Manager",
  similarTitles: ["Head of Finance", "Financial Controller", "finance manager", "Head of Finance", "Finance Lead", "Accounts Manager", "Sixth"],
  workLocations: [{ name: "Kandy", radiusKm: 15 }, { name: "Galle" }, { name: "Jaffna", archived: true }],
  location: "Colombo",
  experienceMinYears: 5,
  experienceMaxYears: 8,
  seniorityLevel: "manager",
  clientIndustry: "Apparel",
  requiredSkills: ["CIMA", "IFRS", "Budgeting", "cima", "Tax", "Audit", "SAP"],
  educationLevel: "bachelor",
  languagesRequired: ["English", "Sinhala"],
  targetGender: "Female",
})!;
console.log(`  ${full}`);
ok("title first, with up to 4 other names, no repeats, not its own", full.startsWith("Finance Manager (also called Head of Finance, Financial Controller, Finance Lead, Accounts Manager) in "));
ok("towns with their km, archived left out, free text ignored when towns are set", full.includes("in Kandy (within 15 km) or Galle.") && !full.includes("Jaffna") && !full.includes("Colombo"));
ok("years as a range", full.includes("5-8 years experience."));
ok("no level line when the title says it", !full.includes("Level:"));
ok("industry as a preference", full.includes("Preferably from the Apparel industry."));
ok("five must-haves at most, no repeats", full.includes("Must have: CIMA, IFRS, Budgeting, Tax, Audit.") && !full.includes("SAP"));
ok("education, languages, gender", full.includes("Should hold a bachelor's degree.") && full.includes("Speaks English, Sinhala.") && full.includes("Female candidates only."));
ok("no client name, salary or JD prose fields exist to leak", !/client|salary|LKR/i.test(full));

const read = chips(full);
console.log(`  read as: ${read.join(" | ")}`);
ok("reader: years 5-8", read.includes("5–8 years"));
ok("reader: a Kandy place chip", read.some((c) => /Kandy/.test(c)));
ok("reader: finance role", read.some((c) => /Finance/.test(c)));
ok("reader: apparel only as a preference", read.includes("apparel (preferred)"));
ok("reader: CIMA and IFRS", read.includes("CIMA") && read.includes("IFRS"));
ok("reader: female", read.some((c) => /female/i.test(c)));

console.log("sparse openings");
ok("no title = nothing to search", openingRequest({ title: "  " }) === null);
ok("title alone", openingRequest({ title: "Senior Accountant" }) === "Senior Accountant.");
ok("free-text location when no work location", openingRequest({ title: "Driver", location: "Negombo", workLocations: [] }) === "Driver in Negombo.");
ok("0 years = not stated", openingRequest({ title: "Driver", experienceMinYears: 0 }) === "Driver.");
ok("min only", openingRequest({ title: "Driver", experienceMinYears: 3 })!.includes("3+ years experience."));
ok("max only", openingRequest({ title: "Intern", experienceMaxYears: 1 })!.includes("up to 1 years experience."));
ok("max below min is dropped", openingRequest({ title: "Driver", experienceMinYears: 5, experienceMaxYears: 2 })!.includes("5+ years experience."));
ok("same min and max", openingRequest({ title: "Driver", experienceMinYears: 3, experienceMaxYears: 3 })!.includes("3 years experience."));
ok("level said only when the title names none", openingRequest({ title: "Driver", seniorityLevel: "senior_executive" })!.includes("Level: senior executive."));
// The 2 Dec 2026 live comparison: the stored level contradicted the title on these.
for (const [title, stored] of [["Manager Purchasing", "senior_executive"], ["Head of Operations", "senior_executive"], ["Chief Marketing Officer", "executive"], ["Head of Finance", "director"], ["Accountant", "senior_executive"]]) {
  ok(`the title wins: ${title} never says the stored ${stored}`, !openingRequest({ title, seniorityLevel: stored })!.includes("Level"));
}
ok("JD sentences are not must-haves", openingRequest({ title: "Head of Operations", requiredSkills: ["operational leadership across multiple manufacturing sites", "Chartered Accountancy (CA) qualification", "Lean", "knitwear production", "ISO 9001", "Quality management; audits"] })!.includes("Must have: Lean, knitwear production, ISO 9001."));
ok("no must-have line when only sentences", !openingRequest({ title: "Head of Finance", requiredSkills: ["Financial planning and analysis for the group"] })!.includes("Must have"));
ok("'Other' industry says nothing", !openingRequest({ title: "Accountant", clientIndustry: "Other" })!.includes("industry"));
ok("'Any' gender says nothing", !openingRequest({ title: "Accountant", targetGender: "Any" })!.includes("only"));
ok("same opening, same words", openingRequest({ title: "Driver", location: "Kandy" }) === openingRequest({ title: "Driver", location: "Kandy" }));

const small = chips(openingRequest({ title: "Senior Accountant", location: "Colombo", experienceMinYears: 3 })!);
ok("reader: senior accountant in Colombo, 3+", small.includes("3+ years") && small.some((c) => /Colombo/.test(c)) && small.some((c) => /Accountant/.test(c)), small.join(" | "));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
