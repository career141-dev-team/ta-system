/**
 * The CV backfill rules (convex/lib/cvBackfillRules.ts, owner 1 Dec 2026): who counts as
 * unreachable, what is read from a CV's text, and that a field already holding something is never
 * overwritten. Plus the job file's own promises (dry runs print counts only).
 */
import fs from "node:fs";
import { unreachable, emailFrom, phoneFrom, readDetails, fillPatch, neverFullyRead, ownPart, linkedinFrom } from "../convex/lib/cvBackfillRules";

let pass = 0, fail = 0;
const ok = (l: string, c: boolean, d = "") => { if (c) { pass++; console.log(`  ok   ${l}`); } else { fail++; console.log(`  FAIL ${l} ${d}`); } };

ok("no name, email or phone = unreachable", unreachable({}) && unreachable({ fullName: "Unnamed candidate" }) && unreachable({ fullName: "  " }));
ok("any one of them = reachable", !unreachable({ fullName: "K Perera" }) && !unreachable({ email: "a@b.lk" }) && !unreachable({ phoneClean: "0771234567" }));

ok("email read and lower-cased", emailFrom("Email: Kasun.Perera@Gmail.com | Tel") === "kasun.perera@gmail.com");
ok("no email = null", emailFrom("Accountant, Colombo") === null);
ok("phone read with its digits", JSON.stringify(phoneFrom("Mobile: +94 77 123 4567, Colombo")) === JSON.stringify({ phone: "+94 77 123 4567", digits: "94771234567" }));
ok("a year span is not a phone", phoneFrom("Worked 2015 - 2020 at ABC") === null);
ok("a date is not a phone", phoneFrom("Born 1990-05-12") === null);
ok("too short is not a phone", phoneFrom("Ref 12345") === null);

const d = readDetails('Here: {"fullName":"Kasun Perera","currentJobTitle":"Accountant","currentEmployer":"","location":"N/A"}');
ok("model answer read; empty and placeholder fields left out", d.fullName === "Kasun Perera" && d.currentJobTitle === "Accountant" && !d.currentEmployer && !d.location, JSON.stringify(d));
ok("a heading or an email is never a name", !readDetails('{"fullName":"Curriculum Vitae"}').fullName && !readDetails('{"fullName":"a@b.com"}').fullName);
ok("broken answer = nothing", JSON.stringify(readDetails("no json")) === "{}" && JSON.stringify(readDetails(null)) === "{}");

const patch = fillPatch({ fullName: "Unnamed candidate", currentJobTitle: "Senior Accountant", location: "" },
  { fullName: "Kasun Perera", currentJobTitle: "Accountant", location: "Kandy", email: "k@p.lk", phone: { phone: "077 123 4567", digits: "0771234567" } });
ok("only empty fields are filled; a title already there is kept", JSON.stringify(patch) === JSON.stringify({ fullName: "Kasun Perera", email: "k@p.lk", phone: "077 123 4567", phoneClean: "0771234567", location: "Kandy" }), JSON.stringify(patch));
ok("nothing found = nothing written", JSON.stringify(fillPatch({}, {})) === "{}");

const job = fs.readFileSync("convex/admin/cvBackfill.ts", "utf8");
ok("every job has a dry run", ["vectors", "details", "retry"].every((n) => new RegExp(`export const ${n} = internalAction\\(\\{\\s*args: \\{ dryRun: v\\.boolean\\(\\)`).test(job)));
ok("the scanned 'needs review' CVs are not retried here (job 3)", !/"needs_review"/.test(job));
ok("lost files are not retried", /File URL not found/.test(job));
ok("an email or phone another record holds is left out", /by_email/.test(job) && /by_phoneClean/.test(job));

// Never fully read (2 Dec 2026): CV text on file, no job history on any CV row.
const long = "x".repeat(300);
ok("text but no job history = never fully read", neverFullyRead([{ rawText: long, jobHistory: [] }]) && neverFullyRead([{ rawTextKey: "cv-rawtext/a/a.txt" }]));
ok("any CV row with jobs = read", !neverFullyRead([{ rawText: long }, { rawTextKey: "k", jobHistory: [{}] }]));
ok("no text at all (a scan) = not this job", !neverFullyRead([{ rawText: "short" }]) && !neverFullyRead([]));
const reread = fs.readFileSync("convex/admin/cvRereadRun.ts", "utf8") + fs.readFileSync("convex/admin/cvReread.ts", "utf8");
ok("the re-read adds referees only to people with none", /onlyIfNone: true/.test(reread) && !/ctx\.db\.(insert|delete)\(/.test(reread));
ok("job history is written only where none is on file", /resumes\.some\(\(x\) => \(x\.jobHistory\?\.length \?\? 0\) > 0\)\) return false/.test(reread));
ok("the dry run stops before the model", /if \(a\.dryRun\) return;\s*\n\s*try \{\s*\n\s*const got = await callOpenRouterLLM/.test(reread));

// The contacts job (17 Dec 2026): LinkedIn PDF wrap, referees left out, NIC not a phone, LinkedIn only into an empty field.
const lpdf = "Contact\nwww.linkedin.com/in/k-\nperera-123 (LinkedIn)\nTop Skills\nCAREER141 CANDIDATE\nContact number-0770000000";
ok("a wrapped LinkedIn address is read whole", linkedinFrom(lpdf) === "https://www.linkedin.com/in/k-perera-123", String(linkedinFrom(lpdf)));
ok("a plain LinkedIn address", linkedinFrom("https://lk.linkedin.com/in/Kamal-Perera/ x") === "https://www.linkedin.com/in/kamal-perera");
ok("no LinkedIn = null", linkedinFrom("linkedin profile on request") === null);
ok("the phone in the CAREER141 box is read", phoneFrom(ownPart(lpdf))?.digits === "0770000000");
const withRefs = "Kamal Perera\nkamal@mail.com\nREFEREES\nMr S Silva 0712223334 silva@bank.lk";
ok("a referee's phone and email are not the person's", phoneFrom(ownPart(withRefs)) === null && emailFrom(ownPart(withRefs)) === "kamal@mail.com");
ok("a NIC number is not a phone", phoneFrom("NIC: 199012345678") === null);
ok("LinkedIn fills only an empty field", fillPatch({ linkedinUrl: "x" }, { linkedinUrl: "https://www.linkedin.com/in/a-b" }).linkedinUrl === undefined && fillPatch({}, { linkedinUrl: "https://www.linkedin.com/in/a-b" }).linkedinUrl === "https://www.linkedin.com/in/a-b");
ok("the contacts job has a dry run", /export const contacts = internalAction\(\{\s*args: \{ dryRun: v\.boolean\(\)/.test(job) && /if \(!dryRun && Object\.keys\(patch\)\.length\)/.test(job));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
