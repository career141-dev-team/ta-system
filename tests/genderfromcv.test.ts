import { genderFromBio, genderFromGivenName, genderFromLabel, genderFromNic, genderFromSchool, nicGender, normaliseGender, resolveGender } from "../convex/cvs/genderFromCv";

let pass = 0, fail = 0;
const eq = (label: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log(`${ok ? "  ok  " : "  FAIL"} ${label}${ok ? "" : `  got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`);
};

console.log("\nthe CV states it");
eq("Gender: Male", genderFromLabel("Name: Kamal\nGender: Male\nNationality: Sri Lankan"), "Male");
eq("Sex : F", genderFromLabel("Sex : F"), "Female");
eq("GENDER - Female", genderFromLabel("GENDER - Female"), "Female");
eq("Gender/Sex Male", genderFromLabel("Gender/Sex Male"), "Male");
eq("value on the next line", genderFromLabel("Gender\nFemale\nReligion\nBuddhism"), "Female");
eq("two-column line", genderFromLabel("Gender: Male Marital status: Married"), "Male");
eq("sample CV from the de-identification tests", genderFromLabel("DOB : 12/04/1985\nPassport No. N1234567\nGender: Male Marital status: Married"), "Male");
eq("'Gender Marital' is not an M", genderFromLabel("Gender Marital status single"), null);
eq("'M.Sc' after the label is not an M", genderFromLabel("Gender\nM.Sc in Finance"), null);
eq("'Sex: M.' is an M", genderFromLabel("Sex: M.\nAge: 30"), "Male");
eq("'gender equality' is not a reading", genderFromLabel("Led the gender equality committee"), null);
eq("Essex is not a label", genderFromLabel("Lived in Essex, F block"), null);
eq("two labels that disagree", genderFromLabel("Gender: Male\nSex: Female"), null);

console.log("\nthe NIC number");
eq("old NIC, day 345 → Male", nicGender("853456789V"), "Male");
eq("old NIC, day 845 → Female", nicGender("858456789V"), "Female");
eq("new NIC, day 845 → Female", nicGender("198584567890"), "Female");
eq("new NIC, day 34 → Male", nicGender("199003412345"), "Male");
eq("day 0 is not a date", nicGender("850006789V"), null);
eq("day 400 is not a date", nicGender("854006789V"), null);
eq("day 900 is not a date", nicGender("859006789V"), null);
eq("labelled NIC in a CV", genderFromNic("NIC No: 858456789V\nMobile: 0771234567"), "Female");
eq("N.I.C with the number on the next line", genderFromNic("N.I.C\n853456789V"), "Male");
eq("National Identity Card Number", genderFromNic("National Identity Card Number : 198584567890"), "Female");
eq("no label → not read", genderFromNic("Account 198584567890 at BOC"), null);
eq("two NICs that disagree", genderFromNic("NIC: 853456789V\nNIC: 858456789V"), null);

console.log("\nwhat the model read");
eq("'female ' trimmed", normaliseGender("female "), "Female");
eq("'unknown' is nothing", normaliseGender("unknown"), null);
eq("null is nothing", normaliseGender(null), null);

console.log("\norder: stated, then NIC, then school, then bio, then model, then given name");
eq("stated beats the NIC", resolveGender({ rawText: "Gender: Male\nNIC: 858456789V", llmGender: "Female" }), { gender: "Male", source: "cv_stated" });
eq("NIC beats the model", resolveGender({ rawText: "NIC: 858456789V", llmGender: "Male" }), { gender: "Female", source: "nic" });
eq("school beats the model and name", resolveGender({ rawText: "Education:\nVisakha Vidyalaya, Colombo", llmGender: "Male", fullName: "Mohamed Ali" }), { gender: "Female", source: "school" });
eq("bio pronouns beat the model", resolveGender({ rawText: "Executive Summary:\nPriya is a CFO. She has led 400 staff and she built the finance team.", llmGender: "Male" }), { gender: "Female", source: "bio" });
eq("the model when nothing stronger", resolveGender({ rawText: "Mr. Kamal Perera, accountant", llmGender: "male" }), { gender: "Male", source: "cv_llm" });
eq("given name when no stronger signal", resolveGender({ rawText: "Accountant with 5 years experience", llmGender: null, fullName: "Fathima Mohamed" }), { gender: "Female", source: "name" });
eq("nothing → blank", resolveGender({ rawText: "Tharanga Perera, accountant", llmGender: null, fullName: "Tharanga Perera" }), null);
eq("no text at all", resolveGender({ rawText: undefined, llmGender: undefined }), null);

console.log("\nsingle-sex Sri Lankan schools (Education only)");
eq("Balika Vidyalaya → Female", genderFromSchool("Education\nDevi Balika Vidyalaya, Colombo\nExperience\nAccountant"), "Female");
eq("Maliyadeva Balika → Female (not Male)", genderFromSchool("Education:\nMaliyadeva Balika Vidyalaya, Kurunegala"), "Female");
eq("Maliyadeva College → Male", genderFromSchool("Education:\nMaliyadeva College, Kurunegala"), "Male");
eq("Royal College Colombo → Male", genderFromSchool("Education:\nRoyal College, Colombo 07"), "Male");
eq("Royal College of Physicians (UK) → null", genderFromSchool("Education:\nMember, Royal College of Physicians, London"), null);
eq("Princess of Wales → Female", genderFromSchool("Education:\nPrincess of Wales' College, Moratuwa"), "Female");
eq("Prince of Wales → Male", genderFromSchool("Education:\nPrince of Wales' College, Moratuwa"), "Male");
eq("structured education institution → Female", genderFromSchool("", [{ institution: "Holy Family Convent, Bambalapitiya" }]), "Female");
eq("mixed school → null", genderFromSchool("Education:\nLyceum International School, Nugegoda"), null);
eq("teacher at Visakha in Experience (not Education) → null", genderFromSchool("Experience:\nMathematics Teacher at Visakha Vidyalaya\nEducation:\nUniversity of Colombo"), null);
eq("disagreeing boys + girls schools → null", genderFromSchool("Education:\nRoyal College, Colombo 07\nVisakha Vidyalaya"), null);

// Ministry of Education 2024 school lists (10,076 government schools): the same name is boys in one
// town and mixed in another, and foreign colleges share names with ours.
console.log("\nsame name, different town / foreign college (Ministry 2024 lists)");
eq("Royal College with no town → null (11 of 14 are mixed)", genderFromSchool("Education:\nRoyal College"), null);
eq("Rathnapura Royal College (mixed) → null", genderFromSchool("Education:\nRathnapura Royal College"), null);
eq("Panadura Royal College (boys) → Male", genderFromSchool("Education:\nPanadura Royal College"), "Male");
eq("St. Anthony's College Kandy → Male", genderFromSchool("Education:\nSt. Anthony's College, Kandy"), "Male");
eq("St. Anthony's College Moratuwa (mixed) → null", genderFromSchool("Education:\nSt. Anthony's College, Moratuwa"), null);
eq("Magalkanda Methodist College (mixed) → null", genderFromSchool("Education:\nMagalkanda Methodist College"), null);
eq("Methodist College Colombo → Female", genderFromSchool("Education:\nMethodist College, Colombo 03"), "Female");
eq("Methodist College Belfast → null", genderFromSchool("Education:\nMethodist College Belfast"), null);
eq("Trinity College London → null", genderFromSchool("Education:\nTrinity College London - Grade 8 Piano"), null);
eq("Trinity College Dublin → null", genderFromSchool("Education:\nBA, Trinity College Dublin"), null);
eq("Trinity College Kandy → Male", genderFromSchool("Education:\nTrinity College, Kandy"), "Male");
eq("Wesley College Melbourne → null", genderFromSchool("Education:\nWesley College, Melbourne"), null);
eq("Kurunegala Mahinda College (mixed) → null", genderFromSchool("Education:\nKurunegala Mahinda College"), null);
eq("Mahinda College Galle → Male", genderFromSchool("Education:\nMahinda College, Galle"), "Male");

console.log("\n3rd-person executive bio pronouns");
eq("C-suite male bio → Male", genderFromBio("Executive Summary:\nDavid is a seasoned CEO. He has scaled operations and his leadership drove growth.\nExperience:\nCEO"), "Male");
eq("C-suite female bio → Female", genderFromBio("Profile:\nSarah is a Finance Director. She led the IPO and her team won awards.\nExperience:\nCFO"), "Female");
eq("single pronoun is not enough → null", genderFromBio("Summary:\nHe worked at ACME."), null);
eq("mixed pronouns → null", genderFromBio("Summary:\nHe reports to her and his team supports her."), null);
eq("referee pronouns ignored → null", genderFromBio("Referees:\nJohn Smith. He was my manager and his email is j@x.com"), null);

console.log("\nhigh-confidence given names (surname-safe & international)");
eq("Mohamed Fazil → Male", genderFromGivenName("Mohamed Fazil"), "Male");
eq("A. R. Mohammed Nazeer → Male", genderFromGivenName("A. R. Mohammed Nazeer"), "Male");
eq("Md. Tanvir Hossain → Male", genderFromGivenName("Md. Tanvir Hossain"), "Male");
eq("Fathima Mohamed → Female (surname Mohamed ignored)", genderFromGivenName("Fathima Mohamed"), "Female");
eq("M. Ayesha Mohomed → Female", genderFromGivenName("M. Ayesha Mohomed"), "Female");
eq("Mrs. K. Perera → Female", genderFromGivenName("Mrs. K. Perera"), "Female");
eq("Rajesh Sharma → Male", genderFromGivenName("Rajesh Sharma"), "Male");
eq("Sarah Jenkins → Female", genderFromGivenName("Sarah Jenkins"), "Female");
eq("unisex Tharanga Silva → null", genderFromGivenName("Tharanga Silva"), null);
eq("unisex Ishara Perera → null", genderFromGivenName("Ishara Perera"), null);
eq("initials + surname K. Perera → null", genderFromGivenName("K. Perera"), null);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
