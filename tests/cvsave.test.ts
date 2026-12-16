/**
 * Saving the read CVs into AURA (16 Dec 2026, convex/lib/search/importSave.ts): what a
 * ready file becomes, what is skipped, and that someone already held never gets file fields.
 */
import { recordOf, heldPatch, yearOfPath, emailOf, phoneOf, FILE_FIELDS, isPlaceholderName, nameFromFile, cleanName } from "../convex/lib/search/importSave";
import { fillBlanksOnly } from "../convex/lib/fillBlanks";

let pass = 0, fail = 0;
const ok = (l: string, cond: boolean, detail = "") => {
  if (cond) { pass++; console.log(`  ok   ${l}`); }
  else { fail++; console.log(`  FAIL ${l} ${detail}`); }
};

const H = "a".repeat(64);
const person = { fileHash: H, fileName: "Kasun CV.pdf", ext: "pdf", sourcePath: "Items.zip::SharePoint/2024/ABC/CV.pdf", emails: ["kasun@old.lk"], phones: ["0771234567"] };
const ready = (o: any = {}) => ({
  fileHash: H, cvDate: "2024-04",
  details: {
    isCv: true, name: "Kasun Perera", emails: ["Kasun.P@Mail.com", "referee@x.lk"], phones: ["+94 77 765 4321"], linkedin: null,
    town: "Kandy", district: "Kandy", province: "Central", country: "LK", summary: "Accountant.", notice: "1 month", workingNow: true,
    education: [{ kind: "degree", name: "BSc Accounting", field: "Accounting", institution: "Uni of Kelaniya", year: 2015 }, { kind: "school", name: null, institution: null }],
    languages: [{ name: "Sinhala" }], referees: [{ name: "Mr A Silva", title: "FM", phone: "0711111111" }, { name: "" }],
    ...o.details,
  },
  card: {
    title: "Senior Accountant", years: 8.04, gender: "male", genderSource: "cv", dob: "1990-02-01", dobSource: "nic", nationality: "Sri Lankan",
    jobs: [{ title: "Senior Accountant", company: "ABC PLC", start: "2020-01", end: "present" }, { title: "Accountant", company: "XYZ", start: "2016-01", end: "2019-12" }],
    skills: ["IFRS", "Excel"], moreSkills: ["excel", "SAP"], certifications: [{ name: "CIMA" }], languages: ["English"],
    salary: { amount: 250000, currency: "LKR", period: "month", kind: "expected" }, noticeDays: 30,
    ...o.card,
  },
  vector: [0.1],
});

const r = recordOf(person, ready()) as any;
ok("a CV becomes a record", !("skip" in r));
ok("own email from the CV, lower case", r.fields.email === "kasun.p@mail.com");
ok("phone from the CV, digits kept clean", r.fields.phone === "+94 77 765 4321" && r.fields.phoneClean === "94777654321");
ok("place line without repeats", r.fields.location === "Kandy, Central, Sri Lanka", r.fields.location);
ok("country code becomes its name", (r.fields.locationStructured as any)?.country === "Sri Lanka");
ok("current job and employer", r.fields.currentJobTitle === "Senior Accountant" && r.fields.currentEmployer === "ABC PLC");
ok("years rounded to one place", r.fields.totalExperienceYears === 8);
ok("level from years and title", r.fields.seniorityLevel === "Senior");
ok("skills merged without repeats", JSON.stringify(r.fields.skills) === JSON.stringify(["IFRS", "excel", "SAP"]), JSON.stringify(r.fields.skills));
ok("education kept, empty rows dropped", r.fields.education.length === 1 && r.fields.educationDegree === "BSc Accounting");
ok("monthly expected salary", r.fields.expectedSalary === 250000 && r.fields.expectedSalaryCurrency === "LKR" && r.fields.currentSalary === undefined);
ok("notice in words and days", r.fields.noticePeriod === "1 month" && r.fields.noticePeriodDays === 30);
ok("gender and birth date with source", r.fields.gender === "male" && r.fields.dateOfBirth === "1990-02-01" && r.fields.dateOfBirthSource === "nic");
ok("work history", r.jobHistory.length === 2 && r.jobHistory[1].endDate === "2019-12");
ok("referees: named only", r.referees.length === 1 && r.referees[0].contactNo === "0711111111");
ok("the file points at R2", r.upload.s3Key === `cvs/batch-001/${H}.pdf` && r.fields.rawTextKey === `cv-rawtext/batch-001/${H}.txt`);
ok("library year from the path", r.upload.libraryYear === 2024 && yearOfPath("OLD DATA/x.pdf") === 0);
ok("no undefined left in the record", Object.values(r.fields).every((x) => x !== undefined));

const yearly = recordOf(person, ready({ card: { salary: { amount: 3_000_000, currency: "LKR", period: "year", kind: "current" } } })) as any;
ok("a yearly salary is not written as a monthly number", yearly.fields.currentSalary === undefined);
const fromList = recordOf(person, ready({ details: { emails: [], phones: [] } })) as any;
ok("contacts from the people list when the CV gives none", fromList.fields.email === "kasun@old.lk" && fromList.fields.phone === "0771234567");

ok("no ready file", (recordOf(person, null) as any).skip === "noAnswer");
ok("no details: read again", (recordOf(person, { fileHash: H, details: null }) as any).skip === "readAgain");
ok("not a CV", (recordOf(person, ready({ details: { isCv: false } })) as any).skip === "notCv");
ok("nobody to reach", (recordOf({ fileHash: H }, ready({ details: { name: null, emails: [], phones: [] } })) as any).skip === "noContact");

ok("bad email refused", emailOf(["not an email", "a@b"]) === undefined && emailOf(["X@Y.COM"]) === "x@y.com");
ok("short number refused", phoneOf(["123"]) === undefined);

const hp = heldPatch(r.fields);
ok("held person never gets file fields", FILE_FIELDS.every((k) => !(k in hp)));
const held = { fullName: "Kasun Perera", email: "k@held.lk", currentJobTitle: "Accountant", skills: ["Tally"] };
const filled = fillBlanksOnly(held, hp);
ok("held: what they have stays", !("email" in filled) && !("currentJobTitle" in filled) && !("skills" in filled));
ok("held: blanks are filled", filled.location === "Kandy, Central, Sri Lanka" && filled.totalExperienceYears === 8);

// 16 Dec 2026, first 200: a placeholder name takes the name in the file; gender and birth from the NIC.
const ph = recordOf({ ...person, fileName: "mohamaed Al sayed ahmad - Career141.pdf" }, ready({ details: { name: "Candidate141" } })) as any;
ok("placeholder name -> the name in the file", ph.fields.fullName === "Mohamaed Al Sayed Ahmad", ph.fields.fullName);
ok("a real name is no placeholder", !isPlaceholderName("Kasun Perera") && isPlaceholderName("Candidate141") && isPlaceholderName("CV"));
ok("a file name that is no name gives none", nameFromFile("CV_2024_final.pdf") === undefined && nameFromFile("Kasun Perera CV.docx") === "Kasun Perera" && nameFromFile("Kamal Perera CV - Copy.pdf") === "Kamal Perera" && nameFromFile("Eyas - CAREER141.pdf") === "Eyas" && nameFromFile("01. CV of Ranjith - 2024.pdf") === "Ranjith");
const nicW = recordOf(person, ready({ details: { nic: "925671234V" }, card: { gender: null, genderSource: null, dob: null, dobSource: null } })) as any;
ok("NIC day over 500 -> female, birth read", nicW.fields.gender === "female" && nicW.fields.genderSource === "nic" && nicW.fields.dateOfBirth === "1992-03-07" && nicW.fields.dateOfBirthSource === "nic", JSON.stringify([nicW.fields.gender, nicW.fields.dateOfBirth]));
const nicL = recordOf({ ...person, nics: ["199812345678"] }, ready({ card: { gender: null, dob: null } })) as any;
ok("new NIC from the file list -> male", nicL.fields.gender === "male");
ok("the CV's own gender beats the NIC", (recordOf(person, ready({ details: { nic: "925671234V" } })) as any).fields.gender === "male");

// No name on the CV: the file's name; a bracket note dropped; a job-named file is no name.
const nn = recordOf({ ...person, fileName: "Dilshan Senanayake.pdf" }, ready({ details: { name: null } })) as any;
ok("no name on the CV -> the name in the file", nn.fields.fullName === "Dilshan Senanayake", nn.fields.fullName);
ok("a job-named file is no name", nameFromFile("Senior Accountant.pdf") === undefined && nameFromFile("Cover Letter.docx") === undefined);
ok("bracket note dropped", cleanName("R. Perera (as written in the passport)") === "R. Perera" && (recordOf(person, ready({ details: { name: "Kasun Perera (Mr)" } })) as any).fields.fullName === "Kasun Perera");

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
