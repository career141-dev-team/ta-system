/**
 * Pure, zero-dependency deterministic gender helpers shared by CV extraction
 * (convex/cvs/genderFromCv.ts) and the chip-search container (services/chip-search +
 * convex/lib/search). Kept inside convex/lib/search so the chip-search release tarball
 * (services/chip-search + convex/lib/search) is self-contained.
 */

export type Gender = "Male" | "Female";

// Two readings that disagree are no reading.
function agree(found: Gender[]): Gender | null {
  const set = new Set(found);
  return set.size === 1 ? found[0] : null;
}

/* ---------- Single-sex Sri Lankan schools (Education section only) ---------- */

const EDU_START = /(?:^|\n)[ \t]*(?:education(?:al)?(?:\s+(?:and\s+qualifications|background|qualifications|details|history))?|academic(?:\s+(?:qualifications|background|details))?|school(?:ing|\s+education)?|secondary\s+education)\b[^\n]*/gi;
const OTHER_SECTION = /(?:^|\n)[ \t]*(?:work\s+experience|professional\s+experience|experience(?:\s*\(newest first\))?|employment(?:\s+history)?|career(?:\s+history|\s+summary)?|skills|certifications|languages|industries|referees?|references|projects|awards|publications|summary|profile|objective)\s*[:\-–]?(?:[ \t]*\n|[ \t]*$)/i;

// Several Sri Lankan school names exist in many towns with different sexes (the Ministry's 2024
// school lists, 10,076 schools: "St. Anthony's College" is boys in Kandy and mixed in Moratuwa, 11
// of 14 "Royal College"s are mixed). So these names count only with their town on the same line.
const inTown = (name: string, towns: string) => `^(?=.*\\b(?:${towns})\\b).*${name}`;

// A foreign institution is never a Sri Lankan school ("Trinity College London", "Methodist College Belfast").
const FOREIGN = /\b(?:london|dublin|belfast|oxford|cambridge|melbourne|sydney|perth|adelaide|australia|england|scotland|united\s+kingdom|u\.?k|usa|u\.s\.a?|united\s+states|canada|india|singapore|malaysia|dubai|new\s+zealand)\b/i;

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
    inTown("\\bmethodist\\s+college\\b", "colombo"),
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
    inTown("\\broyal\\s+college(?!\\s+of\\b)\\b", "colombo|cinnamon|panadura|peradeniya|ranabima"),
    "\\bananda\\s+college\\b",
    "\\bnalanda\\s+college\\b",
    "\\bd\\.?\\s*s\\.?\\s*senanayake\\s+college\\b",
    "\\bisipathana\\s+college\\b",
    "\\bthurstan\\s+college\\b",
    "\\bmahanama\\s+college\\b",
    "\\bs\\.?\\s*thomas['’]?\\s+college\\b",
    inTown("\\bst\\.?\\s*joseph['’]?s\\s+college\\b", "colombo|maradana|anuradhapura|trincomalee"),
    "\\bst\\.?\\s*peter['’]?s\\s+college\\b",
    "\\bwesley\\s+college\\b",
    inTown("\\btrinity\\s+college\\b", "kandy"),
    "\\bkingswood\\s+college\\b",
    inTown("\\bst\\.?\\s*anthony['’]?s\\s+college\\b", "kandy"),
    "\\bdharmaraja\\s+college\\b",
    "\\brichmond\\s+college\\b",
    inTown("\\bmahinda\\s+college\\b", "galle"),
    "\\bst\\.?\\s*aloysius['’]?\\s+college\\b",
    inTown("\\brahula\\s+college\\b", "matara"),
    "\\bst\\.?\\s*servatius['’]?\\s+college\\b",
    inTown("\\bst\\.?\\s*sebastian['’]?s\\s+college\\b", "moratuwa"),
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
    if (FOREIGN.test(line)) continue;
    if (FEMALE_SCHOOL_RE.test(line)) found.push("Female");
    else if (MALE_SCHOOL_RE.test(line)) found.push("Male");
  }
  return agree(found);
}

/* ---------- 3rd-person executive bio pronouns (Summary / Profile only) ---------- */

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

/* ---------- High-confidence first given name / honorific prefix ---------- */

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
