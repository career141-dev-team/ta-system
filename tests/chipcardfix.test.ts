/**
 * The card fixes of 15 Dec 2026 (found on a real run of the owner's own CV and
 * on read-only counts of the 96,684 live cards): freelance years apart, 30
 * skills with ranking on 15, certifications and awards kept, gender from the
 * person's own title or he/she after the NIC, level from the title when the
 * model gives none, strange years marked.
 */
import { finishProfile, jsonOf, skillName } from "../convex/lib/search/profile";
import { card } from "../convex/lib/search/card";
import { IMPORT_SYSTEM, batchUsd, filled, detailsOf, cvAsOf, importUser, committedUsd, mayAddBatch, PER_CV_TRIAL } from "../convex/lib/search/importRead";

let pass = 0, fail = 0;
const ok = (l: string, cond: boolean, detail = "") => {
  if (cond) { pass++; console.log(`  ok   ${l}`); }
  else { fail++; console.log(`  FAIL ${l} ${detail}`); }
};
const rec = (cvText = "") => ({ id: "a", cvText, cvDate: "2026-12-01", taYears: null, mergedInto: null, cvFileMissing: false });
const job = (o: object) => ({ role: "software_engineer", level: 1, title: "Developer", company: "X", start: "2025-06", end: "present", internship: false, ...o });

const p = finishProfile(rec(), {
  roles: ["software_engineer"], level: 1, title: "Developer",
  jobs: [job({ type: "full_time", start: "2026-06" }), job({ title: "Freelance developer", type: "freelance", start: "2020-01", end: "present" }), job({ type: "internship", start: "2024-01", end: "2024-06" })],
  skills: ["MS Excel", "Excel", ...Array.from({ length: 40 }, (_, i) => `Skill ${i}`)],
  certifications: [{ name: "AWS Cloud Practitioner", issuer: "AWS", year: 2024 }, { name: "" }],
  awards: ["Best Intern 2024"],
} as never);
ok("freelance years kept apart, not in years", p.years != null && p.freelanceYears != null && p.years < p.freelanceYears - 3, `${p.years} / ${p.freelanceYears}`);
ok("internship type marks the job as internship", p.jobs[2].internship === true);
ok("MS Excel and Excel are one skill", p.skills.filter((s) => s === "Excel").length === 1 && !p.skills.includes("MS Excel"));
ok("ranking keeps 15 skills, 16-30 kept apart", p.skills.length === 15 && p.moreSkills?.length === 15);
ok("skills 16-30 are in the search text", p.text.includes("skill 20"));
ok("certification and award kept, empty one dropped", p.certifications?.length === 1 && p.awards?.[0] === "Best Intern 2024");
ok("certification name is searchable", p.text.includes("aws cloud practitioner"));
ok("skillName maps spellings", skillName("Microsoft PowerPoint") === "PowerPoint" && skillName("nodejs") === "Node.js");

const g = (raw: object, text = "") => finishProfile(rec(text), { jobs: [], ...raw } as never);
ok("gender line counts as cv", g({ gender: "female", genderFrom: "line" }).genderSource === "cv");
ok("own title used when no line and no NIC", g({ gender: "female", genderFrom: "title" }).genderSource === "cv_title");
ok("he/she used last", g({ gender: "male", genderFrom: "pronoun" }).genderSource === "cv_pronoun");
const nicWins = g({ gender: "female", genderFrom: "title" }, "NIC NO : 922420300V");
ok("the NIC wins over the title", nicWins.gender === "male" && nicWins.genderSource === "nic");
ok("an old answer with no genderFrom still reads as a gender line", g({ gender: "male" }).genderSource === "cv");

const noLevel = finishProfile(rec(), { title: "Finance Manager", jobs: [] } as never);
ok("level from the title when the model gives none", noLevel.level === 4 && !noLevel.gaps.includes("level"), String(noLevel.level));
const farLevel = finishProfile(rec(), { title: "Finance Manager", level: 0, jobs: [] } as never);
ok("a level far from the title is marked for a look", farLevel.level === 0 && !!farLevel.checks?.includes("level"));

const c = card({ id: "b", text: "", date: "2026-12-01", c: {} }, JSON.stringify({ title: "Driver", statedYears: 42, jobs: [] }));
ok("years over 40 marked for a look", c.years === 42 && c.checks?.includes("years"));
const old = card({ id: "c", text: "", date: "2026-12-01", c: {} }, jsonOf<string>(null));
ok("a card with no answer still builds", old.answered === false && Array.isArray(old.skills));

console.log("\nthe import read");
ok("import prompt carries the card rules and the details", IMPORT_SYSTEM.includes("ROLE ids") && IMPORT_SYSTEM.includes('"details"'));
ok("batch cost is half price", Math.abs(batchUsd({ input_tokens: 1e6, output_tokens: 1e6 }) - 0.3) < 1e-9);
const ans = JSON.stringify({ title: "Accountant", roles: ["accountant"], jobs: [], details: { name: "A B", emails: ["a@b.lk"], phones: [], referees: [{ name: "R" }] } });
const f = filled(card({ id: "d", text: "", date: "2026-12-01", c: {} }, ans), detailsOf(ans));
ok("fill counts name, email and referees, not phone", f.name && f.email && f.referees && !f.phone && f.role);
ok("no details in an old answer is null, not a crash", detailsOf("not json") === null);
ok("an answer that is only the details object is read as the details", detailsOf(JSON.stringify({ isCv: false, name: null }))?.isCv === false);
ok("a card answer with details null stays null", detailsOf(JSON.stringify({ jobs: [], details: null })) === null);
ok("prompt asks for details always and short duties", IMPORT_SYSTEM.includes("always, even when this is not a CV") && IMPORT_SYSTEM.includes("at most 15 words"));
ok("no today's date sent with an imported CV", importUser("CV text") === "CV text");

// Years stop at the CV's own date (15 Dec 2026 trial: "2012 to present" on a ~2013 CV gave 17.9).
const oldCv = { roles: ["accountant"], title: "Accountant", jobs: [{ role: "accountant", level: 2, title: "Accountant", company: "Y", start: "2012-01", end: "present", internship: false }, { role: "accountant", level: 1, title: "Clerk", company: "Z", start: "2010-01", end: "2011-12", internship: false }] };
const at = cvAsOf({ cvDate: "2013-06" }, oldCv);
ok("CV date read as the end of that month", at?.toISOString().slice(0, 10) === "2013-06-30", String(at?.toISOString()));
const stopped = card({ id: "e", text: "", date: "2013-06-30", asOf: at, c: {} }, JSON.stringify(oldCv));
ok("years stop at the CV's date", stopped.years != null && stopped.years > 3 && stopped.years < 4, String(stopped.years));
ok("without a CV date, the latest job date is used", cvAsOf({ cvDate: null }, oldCv)?.toISOString().slice(0, 7) === "2012-01");
ok("a CV date after today is ignored", cvAsOf({ cvDate: "2099-01" }, { jobs: [] }) === null);
// readAll's $55 cap (owner 15 Dec 2026).
const money = (usd: number, read: number, open: { cvs: number; line: number }[] = []) => ({ capUsd: 55, total: { usd, read }, batches: open.map((b) => ({ ...b, done: false })) });
ok("a fresh run may send a batch", mayAddBatch(money(0, 0), 2000));
ok("sent-but-not-collected batches count towards the cap", Math.abs(committedUsd(money(0, 0, [{ cvs: 2000, line: 0 }])) - 2000 * PER_CV_TRIAL) < 1e-9);
ok("half-collected batch counts only the rest", Math.abs(committedUsd(money(0.5, 1000, [{ cvs: 2000, line: 1000 }])) - (0.5 + 1000 * 0.0005)) < 1e-9);
ok("no batch that would pass $55", !mayAddBatch(money(54, 80000), 2000) && mayAddBatch(money(50, 80000), 2000));
ok("a measured price lower than the trial still prices new batches at the trial", !mayAddBatch(money(53.95, 200000), 2000));
ok("prompt keeps every skill while short", IMPORT_SYSTEM.includes("never fewer items") && IMPORT_SYSTEM.includes("up to 30"));
ok("driving licence counted", "licence" in filled(card({ id: "g", text: "", date: "2026-12-01", c: {} }, JSON.stringify({ drivingLicence: "light", jobs: [] })), null));
ok("a live card (no asOf) still counts to today", card({ id: "f", text: "", date: "2026-12-01", c: {} }, JSON.stringify(oldCv)).years! > 14);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
