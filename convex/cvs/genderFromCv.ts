// A candidate's gender, read from their CV — conservative, deterministic tiers.
//
// TA search hides a candidate whose stored gender does not match the query
// (src/lib/match.ts), so a wrong value costs a real person a shortlist while a
// blank one only says "gender not on file". Only high-confidence signals count,
// in this order:
//   1. Explicit Gender/Sex label on the CV (`cv_stated`)
//   2. Sri Lankan NIC number (`nic`)
//   3. Single-sex Sri Lankan school in Education only (`school`)
//   4. 3rd-person executive bio pronouns in Summary/Profile (`bio`)
//   5. Model-read title or pronoun (`cv_llm`)
//   6. High-confidence first given name or honorific prefix (`name`)
// Kept free of Node imports so tests and chip-search can load it directly.

import { birthFromNic, NIC_LABELLED, NIC_OLD_BARE } from "../lib/candidateAge";

export type Gender = "Male" | "Female";
export type GenderSource = "cv_stated" | "nic" | "school" | "bio" | "cv_llm" | "name";

// "Male"/"Female" is what the search query parser (src/lib/query.ts) produces.
export function normaliseGender(s: unknown): Gender | null {
  if (typeof s !== "string") return null;
  const t = s.trim().toLowerCase();
  if (t === "male" || t === "m" || t === "man") return "Male";
  if (t === "female" || t === "f" || t === "woman") return "Female";
  return null;
}

// Two readings that disagree are no reading.
function agree(found: Gender[]): Gender | null {
  const set = new Set(found);
  return set.size === 1 ? found[0] : null;
}

// "Gender: Male", "Sex : F", "GENDER - Female", "Gender/Sex Male", and the
// table layout where the value lands on the next line.
const LABEL = /\b(?:gender|sex)(?:[ \t]*\/[ \t]*(?:gender|sex))?[ \t]*[:\-–]?[ \t]*\n?[ \t]*(male|female|m|f)\b(?![.\/]?\w)/gi;

export function genderFromLabel(text: string): Gender | null {
  const found: Gender[] = [];
  for (const m of text.matchAll(LABEL)) {
    const g = normaliseGender(m[1]);
    if (g) found.push(g);
  }
  return agree(found);
}

// A Sri Lankan NIC carries the birth day of the year, plus 500 for women:
// old "853456789V" — digits 3–5; new "198534567890" — digits 5–7. The NIC is
// found the way lib/candidateAge finds it for the birth date (a labelled
// number, or the unmistakable nine-digits-and-V), and must decode to a real
// date, so a phone or account number of the same shape is never read.
export function nicGender(nic: string): Gender | null {
  if (!birthFromNic(nic)) return null;
  const digits = nic.replace(/[^\d]/g, "");
  const day = digits.length === 9 ? Number(digits.slice(2, 5)) : Number(digits.slice(4, 7));
  return day > 500 ? "Female" : "Male";
}

export function genderFromNic(text: string): Gender | null {
  const found: Gender[] = [];
  for (const re of [NIC_LABELLED, NIC_OLD_BARE]) {
    for (const m of text.matchAll(re)) {
      const g = nicGender(m[1]);
      if (g) found.push(g);
    }
  }
  return agree(found);
}

/* ---------- 3. Single-sex Sri Lankan schools (Education section only) ---------- */

const EDU_START = /(?:^|\n)[ \t]*(?:education(?:al)?(?:\s+(?:and\s+qualifications|background|qualifications|details|history))?|academic(?:\s+(?:qualifications|background|details))?|school(?:ing|\s+education)?|secondary\s+education)\b[^\n]*/gi;
const OTHER_SECTION = /(?:^|\n)[ \t]*(?:work\s+experience|professional\s+experience|experience(?:\s*\(newest first\))?|employment(?:\s+history)?|career(?:\s+history|\s+summary)?|skills|certifications|languages|industries|referees?|references|projects|awards|publications|summary|profile|objective)\s*[:\-–]?(?:[ \t]*\n|[ \t]*$)/i;

// Female patterns are checked BEFORE male patterns on each line so e.g.
// "Maliyadeva Balika Vidyalaya" -> Female, never Male, and "Princess of Wales" -> Female.
const FEMALE_SCHOOL_RE = new RegExp(
  [
    "\\bbalika\\b",
    "\\bgirls['’]?\\s+(?:high\\s+)?(?:school|college|vidyalaya|maha\\s+vidyalaya)\\b",
    "\\bladies['’]?\\s+college\\b",
    "\\bvisakha\\s+vidyalaya\\b",
    "\\bmusaeus\\s+college\\b",
    "\\bsirimavo\\s+bandaranaike\\s+vidyalaya\\b",
    "\\bbishop['’]?s\\s+college\\b",
    "\\bst\\.?\\s*bridget['’]?s\\s+convent\\b",
    "\\bholy\\s+family\\s+convent\\b",
    "\\bgood\\s+shepherd\\s+convent\\b",
    "\\bave\\s+maria\\s+convent\\b",
    "\\banula\\s+vidyalaya\\b",
    "\\bsouthlands\\s+college\\b",
    "\\bvembadi\\s+girls",
    "\\bchundikuli\\s+girls",
    "\\bst\\.?\\s*paul['’]?s\\s+girls",
    "\\bmethodist\\s+college\\b",
    "\\bst\\.?\\s*lawrence['’]?s\\s+convent\\b",
    "\\bour\\s+lady\\s+of\\s+victories\\s+convent\\b",
    "\\bprincess\\s+of\\s+wales['’]?\\s+college\\b",
  ].join("|"),
  "i",
);

// "Royal College of ..." (UK professional bodies like Royal College of Physicians) is excluded.
const MALE_SCHOOL_RE = new RegExp(
  [
    "\\bboys['’]?\\s+(?:high\\s+)?(?:school|college|vidyalaya|maha\\s+vidyalaya)\\b",
    "\\broyal\\s+college(?!\\s+of\\b)\\b",
    "\\bananda\\s+college\\b",
    "\\bnalanda\\s+college\\b",
    "\\bd\\.?\\s*s\\.?\\s*senanayake\\s+college\\b",
    "\\bisipathana\\s+college\\b",
    "\\bthurstan\\s+college\\b",
    "\\bmahanama\\s+college\\b",
    "\\bs\\.?\\s*thomas['’]?\\s+college\\b",
    "\\bst\\.?\\s*joseph['’]?s\\s+college\\b",
    "\\bst\\.?\\s*peter['’]?s\\s+college\\b",
    "\\bwesley\\s+college\\b",
    "\\btrinity\\s+college\\b",
    "\\bkingswood\\s+college\\b",
    "\\bst\\.?\\s*anthony['’]?s\\s+college\\b",
    "\\bdharmaraja\\s+college\\b",
    "\\brichmond\\s+college\\b",
    "\\bmahinda\\s+college\\b",
    "\\bst\\.?\\s*aloysius['’]?\\s+college\\b",
    "\\brahula\\s+college\\b",
    "\\bst\\.?\\s*servatius['’]?\\s+college\\b",
    "\\bst\\.?\\s*sebastian['’]?s\\s+college\\b",
    "\\bmaris\\s+stella\\s+college\\b",
    "\\bmaliyadeva\\s+college\\b",
    "\\bst\\.?\\s*benedict['’]?s\\s+college\\b",
    "\\bde\\s+mazenod\\s+college\\b",
    "\\bcarey\\s+college\\b",
    "\\bprince\\s+of\\s+wales['’]?\\s+college\\b",
  ].join("|"),
  "i",
);

function extractEducationLines(text: string): string[] {
  const lines: string[] = [];
  for (const m of text.matchAll(EDU_START)) {
    const start = (m.index ?? 0) + m[0].length;
    const rest = text.slice(start, start + 2500);
    const stop = rest.search(OTHER_SECTION);
    const block = stop >= 0 ? rest.slice(0, stop) : rest;
    for (const line of block.split(/\r?\n/)) {
      const t = line.trim();
      if (t) lines.push(t);
    }
  }
  return lines;
}

/**
 * Single-sex Sri Lankan school detection, restricted strictly to Education
 * entries/sections so teachers working at a school are never misclassified.
 */
export function genderFromSchool(
  rawText?: string | null,
  education?: { institution?: string | null }[] | null,
): Gender | null {
  const lines: string[] = [];
  if (Array.isArray(education)) {
    for (const e of education) {
      if (typeof e?.institution === "string" && e.institution.trim()) lines.push(e.institution.trim());
    }
  }
  if (typeof rawText === "string" && rawText) {
    lines.push(...extractEducationLines(rawText));
  }
  const found: Gender[] = [];
  for (const line of lines) {
    if (FEMALE_SCHOOL_RE.test(line)) found.push("Female");
    else if (MALE_SCHOOL_RE.test(line)) found.push("Male");
  }
  return agree(found);
}

/* ---------- 4. 3rd-person executive bio pronouns (Summary / Profile only) ---------- */

const BIO_START = /(?:^|\n)[ \t]*(?:executive\s+summary|professional\s+summary|career\s+summary|summary|profile|about\s+me|overview)\s*[:\-–]?[ \t]*/gi;
const BIO_STOP = /(?:^|\n)[ \t]*(?:work\s+experience|professional\s+experience|experience|employment|education|academic|skills|qualifications|referees?|references|projects)\s*[:\-–]?(?:[ \t]*\n|[ \t]*$)/i;

/**
 * C-suite and senior CVs often open with a 3rd-person bio ("He has led...", "She built...").
 * Requires >= 2 unambiguous pronouns on one side and 0 on the opposite side, strictly inside
 * the top Summary/Profile section (never Referees or Experience).
 */
export function genderFromBio(rawText?: string | null): Gender | null {
  if (typeof rawText !== "string" || !rawText) return null;
  let male = 0;
  let female = 0;
  for (const m of rawText.matchAll(BIO_START)) {
    const start = (m.index ?? 0) + m[0].length;
    const rest = rawText.slice(start, start + 1500);
    const stop = rest.search(BIO_STOP);
    const block = stop >= 0 ? rest.slice(0, stop) : rest;
    male += (block.match(/\b(?:he|his|him|himself)\b/gi) ?? []).length;
    female += (block.match(/\b(?:she|her|hers|herself)\b/gi) ?? []).length;
  }
  if (male >= 2 && female === 0) return "Male";
  if (female >= 2 && male === 0) return "Female";
  return null;
}

/* ---------- 5. High-confidence first given name / honorific prefix ---------- */

const FEMALE_PREFIX_RE = /^(?:mrs|ms|miss|smt)\.?\s+/i;
const MALE_PREFIX_RE = /^(?:mr|shri|md|mohd)\.?\s+/i;
const SKIP_TITLE_WORDS = new Set(["dr", "eng", "prof", "rev", "capt", "maj", "col", "hon", "al", "el"]);

// Strictly unambiguous given names (unisex names like Tharanga, Ishara, Indika, Saman, Harsha,
// Udaya, Shashika, Manjula, Rasika, Buddhika, Kiran, Suman are intentionally omitted).
const FEMALE_GIVEN_NAMES = new Set([
  // Muslim / Arabic / Pakistani / Bangladeshi
  "fathima", "fatima", "fathuma", "ayesha", "aisha", "zainab", "khadija", "mariam", "maryam",
  "hafsa", "rizwana", "shameema", "shafna", "rifka", "nafia", "sumaiya", "amna", "yasmin",
  "farhana", "tasnim", "nusrat", "sadia", "nadia", "rubina", "bushra", "sana", "hina",
  "amira", "layla", "leila", "salma", "noora", "ruqaiya", "samira", "shabana", "tahira",
  // Sri Lankan Sinhala / Tamil & Indian
  "ruwani", "dilini", "sachini", "nadeesha", "tharushi", "kavindi", "hansini", "sanduni",
  "nishadi", "oshadi", "hashini", "madushani", "madhushani", "priyanka", "lakshmi", "subashini",
  "nethmi", "hiruni", "imasha", "amaya", "chamari", "dilhani", "nilmini", "shirani", "kumari",
  "mallika", "menaka", "naduni", "piumi", "rashmi", "sithara", "umeshika", "vindya", "wasana",
  "gayathri", "gayathree", "dharshani", "pavithra", "chathurika", "sewwandi", "madhavi",
  "malsha", "dinithi", "hasini", "shanika", "buddhini", "kaushalya", "priya", "anjali",
  "divya", "kavitha", "kavita", "meena", "meera", "neha", "pooja", "puja", "radhika", "rekha",
  "shreya", "sneha", "swati", "vidya", "deepika", "sunita", "anita", "geetha", "geeta", "nisha",
  "shilpa", "archana", "bhavna", "pallavi", "roshni", "shruti", "vandana", "preethi", "preeti",
  "kalyani", "revathi", "suganya", "janani", "nandini", "aishwarya", "anushka",
  // Western / International (UK, US, Australia, South Africa, Kenya, Philippines)
  "sarah", "sara", "jennifer", "jessica", "emily", "elizabeth", "catherine", "katherine",
  "rebecca", "rachel", "hannah", "amanda", "stephanie", "nicole", "michelle", "melissa",
  "laura", "lisa", "linda", "susan", "karen", "patricia", "barbara", "margaret", "helen",
  "victoria", "claire", "sophie", "charlotte", "emma", "olivia", "grace", "chloe", "natasha",
  "natalie", "vanessa", "veronica", "angela", "andrea", "christine", "christina", "diana",
  "donna", "deborah", "cynthia", "caroline", "julia", "julie", "kathy", "kimberly", "maria",
  "martha", "monica", "nancy", "pamela", "paula", "sandra", "sharon", "teresa", "wendy",
  "yvonne", "wanjiku", "akinyi", "njeri",
]);

const MALE_GIVEN_NAMES = new Set([
  // Muslim / Arabic / Pakistani / Bangladeshi
  "mohamed", "mohammed", "muhammad", "muhammed", "mohomed", "mohamad", "abdul", "abdullah",
  "ahamed", "ahmad", "ahmed", "ibrahim", "ismail", "yusuf", "yousuf", "imran", "farhan",
  "rizwan", "irfan", "faisal", "faizal", "naveed", "shafraz", "tariq", "omar", "umar", "usman",
  "bilal", "hamza", "hassan", "hussein", "hussain", "khalid", "mustafa", "salman", "shahid",
  "waqar", "wasim", "zahid", "tanvir", "rafiq", "ariful", "ashfaq", "farooq", "javed",
  "kamran", "kareem", "karim", "mansoor", "nasir", "nazeer", "rashid", "sadiq", "saeed",
  "saif", "shafiq", "shakir", "sulaiman", "waleed", "yasir", "zubair",
  // Sri Lankan Sinhala / Tamil & Indian
  "nuwan", "kasun", "chamara", "ruwan", "tharindu", "dinesh", "mahesh", "roshan", "suresh",
  "pradeep", "chaminda", "sampath", "chathuranga", "lasitha", "isuru", "ashen", "danushka",
  "shehan", "dilshan", "malith", "kavinda", "pasindu", "ravindu", "supun", "sajith", "kamal",
  "nimal", "sunil", "anil", "asanka", "chinthaka", "damith", "duminda", "gayan", "janaka",
  "lahiru", "madushanka", "nalin", "nishantha", "prabath", "prasanna", "pubudu", "rajitha",
  "ranga", "rohana", "sanjaya", "sanjeev", "sanjeewa", "sarath", "shanaka", "sudath", "thilina",
  "thusitha", "upul", "viraj", "rajesh", "ramesh", "vikram", "vijay", "arjun", "arun", "ashok",
  "deepak", "gaurav", "manoj", "nikhil", "pankaj", "prakash", "rahul", "ravi", "rohit",
  "sachin", "sandeep", "sanjay", "satish", "shankar", "siddharth", "varun", "venkat", "vinod",
  "vivek", "abhishek", "aditya", "ajay", "akash", "amit", "anand", "ankit", "aravind", "bharat",
  "chetan", "devendra", "ganesh", "girish", "gopal", "hemant", "jagadish", "jayesh", "karthik",
  "kishore", "lokesh", "madhav", "mohan", "mukesh", "naresh", "naveen", "nitin", "prashant",
  "praveen", "raghav", "rajeev", "rajendra", "rakesh", "ranjit", "santosh", "shiv",
  "subramanian", "sudhir", "sumit", "tarun", "umesh", "vasanth", "venkatesh", "vishal", "yogesh",
  // Western / International
  "david", "michael", "james", "john", "robert", "william", "richard", "thomas", "charles",
  "christopher", "daniel", "matthew", "anthony", "mark", "donald", "steven", "stephen", "paul",
  "andrew", "joshua", "kenneth", "kevin", "brian", "george", "timothy", "ronald", "edward",
  "jason", "jeffrey", "ryan", "jacob", "gary", "nicholas", "eric", "jonathan", "larry",
  "justin", "scott", "brandon", "benjamin", "samuel", "gregory", "alexander", "patrick",
  "frank", "raymond", "jack", "dennis", "jerry", "peter", "henry", "douglas", "nathan",
  "zachary", "adam", "arthur", "carl", "harold", "keith", "lawrence", "martin", "philip",
  "phillip", "roger", "sean", "simon", "stuart", "trevor", "wayne", "kamau", "otieno", "mwangi",
]);

/**
 * Inspects only an unambiguous honorific prefix or the FIRST non-initial given name
 * (never the surname, so "Fathima Mohamed" -> Female, "A. R. Mohamed Fazil" -> Male).
 */
export function genderFromGivenName(fullName?: string | null): Gender | null {
  const raw = typeof fullName === "string" ? fullName.trim() : "";
  if (!raw || raw.toLowerCase() === "unnamed candidate") return null;
  if (FEMALE_PREFIX_RE.test(raw)) return "Female";
  if (MALE_PREFIX_RE.test(raw)) return "Male";
  const tokens = raw
    .replace(/[^A-Za-z .'-]/g, " ")
    .split(/[\s.]+/)
    .map((w) => w.replace(/^['-]+|['-]+$/g, "").toLowerCase())
    .filter((w) => w.length > 2 && !SKIP_TITLE_WORDS.has(w));
  const first = tokens[0];
  if (!first) return null;
  if (FEMALE_GIVEN_NAMES.has(first)) return "Female";
  if (MALE_GIVEN_NAMES.has(first)) return "Male";
  return null;
}

export function resolveGender({
  rawText,
  llmGender,
  education,
  fullName,
}: {
  rawText?: string | null;
  llmGender?: unknown;
  education?: { institution?: string | null }[] | null;
  fullName?: string | null;
}): { gender: Gender; source: GenderSource } | null {
  const text = rawText ?? "";
  const stated = genderFromLabel(text);
  if (stated) return { gender: stated, source: "cv_stated" };
  const nic = genderFromNic(text);
  if (nic) return { gender: nic, source: "nic" };
  const school = genderFromSchool(text, education);
  if (school) return { gender: school, source: "school" };
  const bio = genderFromBio(text);
  if (bio) return { gender: bio, source: "bio" };
  const llm = normaliseGender(llmGender);
  if (llm) return { gender: llm, source: "cv_llm" };
  const byName = genderFromGivenName(fullName);
  if (byName) return { gender: byName, source: "name" };
  return null;
}
