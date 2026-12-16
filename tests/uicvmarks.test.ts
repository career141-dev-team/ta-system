/**
 * The CV popup's green box section (16 Dec 2026): Education background printed in the
 * box, highlights saved for the desk (convex/ui/cvMarks), Ctrl+F on the CV's words.
 */
import fs from "node:fs";
import { cleanMarks } from "../convex/ui/cvMarksRules";
import { boxItems, educationText } from "../src/lib/preparedCv";
import { readBoxBody } from "../src/lib/uiCvBox";
import { isMarked, toggleMark } from "../apps/new-ui/src/app/openings/[id]/noteMarks";

let pass = 0, fail = 0;
const eq = (l: string, got: unknown, want: unknown) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? pass++ : fail++;
  console.log(`${ok ? "  ok  " : "  FAIL"} ${l}${ok ? "" : `  got ${JSON.stringify(got)} want ${JSON.stringify(want)}`}`);
};

// ── Education ──
eq("degree and school read as one line", educationText({ educationDegree: " BSc ", educationInstitution: "University of Colombo" }), "BSc, University of Colombo");
eq("nothing held = no line", educationText({ educationDegree: null, educationInstitution: "  " }), null);
eq("education prints in the box after age", boxItems({ currentSalary: null, expectedSalary: null, noticePeriod: null, age: "30", education: "MBA", notes: [] }).slice(-2), ["AGE - 30", "EDUCATION - MBA"]);
eq("no education = no line", boxItems({ currentSalary: null, expectedSalary: null, noticePeriod: null, notes: [] }).length, 1);
const sent = readBoxBody({ appId: "a", openingId: "o", education: "  BSc ".padEnd(300, "x") }) as { ok: boolean; body: { education?: string } };
eq("education sent is trimmed and cut to 200", sent.body.education?.length, 200);
eq("no education sent = left as it is", "education" in (readBoxBody({ appId: "a", openingId: "o" }) as { body: object }).body, false);
const route = fs.readFileSync("src/app/api/ui/cv-box/route.ts", "utf8");
eq("the route reads and saves education", [/education: own\.education/.test(route), /form\.append\("education"/.test(route)], [true, true]);
const writes = fs.readFileSync("src/lib/candidates/reviewWrites.ts", "utf8");
eq("a typed education goes into the degree, the school cleared", /patch\.educationDegree = education \|\| null;\s*patch\.educationInstitution = null;/.test(writes), true);

// ── Highlights ──
const now = 1_000;
const m = cleanMarks([
  { page: 1, rects: [{ x: 0.1, y: 0.2, w: 0.3, h: 0.02 }, { x: -1, y: 0, w: 2, h: 0 }], text: "  Power BI ", note: " ask ", at: 500 },
  { page: 0, rects: [{ x: 0, y: 0, w: 0.1, h: 0.1 }], text: "x", at: 1 },
  { page: 2, rects: [], text: "no boxes", at: 1 },
  { page: 1, rects: [{ x: 0.5, y: 0.5, w: 0.1, h: 0.1 }], text: "y", at: 9_999, by: "Rashmi Perera" },
  "nonsense",
], "Sanduni Silva", now);
eq("bad marks dropped, good ones kept", m.length, 2);
eq("boxes kept inside the page, empty ones dropped", m[0].rects, [{ x: 0.1, y: 0.2, w: 0.3, h: 0.02 }]);
eq("text and note trimmed", [m[0].text, m[0].note], ["Power BI", "ask"]);
eq("a new mark is by the person saving", m[0].by, "Sanduni Silva");
eq("someone else's mark keeps their name; a future time is now", [m[1].by, m[1].at], ["Rashmi Perera", now]);
eq("at most 60 marks", cleanMarks(Array.from({ length: 80 }, () => ({ page: 1, rects: [{ x: 0, y: 0, w: 0.1, h: 0.1 }], text: "a", at: 1 })), "a", now).length, 60);
eq("not a list = cleared", cleanMarks(null, "a", now), []);
const door = fs.readFileSync("convex/ui/cvMarks.ts", "utf8");
eq("only people on the opening read or change marks", (door.match(/mayReadOpening\(ctx, user, app\.jobId\)/g) ?? []).length, 2);

// ── The CV's words, for Ctrl+F and selecting ──
const pages = fs.readFileSync("apps/new-ui/src/app/openings/[id]/CvPages.tsx", "utf8");
eq("every page gets pdf.js's text layer", [/new Layer\(\{ textContentSource: page\.streamTextContent\(\)/.test(pages), /data-text=\{i \+ 1\} className="textLayer"/.test(pages)], [true, true]);
eq("the bar shows only on a selection or a clicked mark", /setBar\(hit >= 0 \? \{ page, x, y, index: hit \} : null\)/.test(pages), true);
const css = fs.readFileSync("apps/new-ui/src/app/globals.css", "utf8");
eq("the words are invisible", /\.textLayer :is\(span, br\) \{\s*color: transparent;/.test(css), true);

// ── Taking a highlight off, and keeping it after a refresh ──
eq("Highlight marks the words", toggleMark("ask about salary", 4, 9, "=="), "ask ==about== salary");
eq("Highlight again on the same words takes it off", toggleMark("ask ==about== salary", 6, 11, "=="), "ask about salary");
eq("words selected with their marks also come off", toggleMark("ask ==about== salary", 4, 13, "=="), "ask about salary");
eq("a bold mark is left alone by Highlight", toggleMark("**about**", 2, 7, "=="), "**==about==**");
eq("the button says Remove on marked words", [isMarked("a ==b== c", 4, 5, "=="), isMarked("a ==b== c", 4, 5, "**")], [true, false]);
eq("selecting over a mark on the CV offers Remove highlight", [/const over = \(marks \?\? \[\]\)\.flatMap/.test(pages), /!over\.includes\(i\)/.test(pages), />\s*Remove highlight\s*</.test(pages)], [true, true, true]);
const preview = fs.readFileSync("apps/new-ui/src/app/openings/[id]/CvPreview.tsx", "utf8");
eq("a failed save shows the saved marks again, never one a refresh loses", /if \(seq === markSeq\.current\) setMyMarks\(null\);\s*setSaving\("failed"\)/.test(preview), true);
eq("another TA's card still shows its marks", /const markLive = live && !!appId;/.test(preview), true);
eq("a refresh during the box's wait sends it first", /addEventListener\("beforeunload", hold\)/.test(preview), true);

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
