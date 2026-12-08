/**
 * Inline snippet text styling (src/lib/snippet.ts & src/lib/snippetDraw.ts).
 * Verifies per-selection span application, edit-offset adjustment, and
 * paragraph run slicing for bullets and single-line fields.
 */
import assert from "node:assert/strict";
import {
  adjustSpansForTextEdit,
  applySpanStyle,
  DEFAULT_LAYOUT,
  sliceStyledRuns,
  styleAtRange,
  type SnippetFields,
} from "../src/lib/snippet";
import { blockParagraphs } from "../src/lib/snippetDraw";

let pass = 0;
let fail = 0;
const test = (name: string, fn: () => void) => {
  try {
    fn();
    pass++;
    console.log(`  ok   ${name}`);
  } catch (err) {
    fail++;
    console.log(`  FAIL ${name}: ${err instanceof Error ? err.message : String(err)}`);
  }
};

test("applySpanStyle applies, splits, and merges adjacent spans", () => {
  const s1 = applySpanStyle([], 5, 10, { color: "#ff0000" });
  assert.deepEqual(s1, [{ start: 5, end: 10, color: "#ff0000" }]);

  // Overlapping bold on [7, 12) splits [5, 7), [7, 10), [10, 12)
  const s2 = applySpanStyle(s1, 7, 12, { weight: 700 });
  assert.deepEqual(s2, [
    { start: 5, end: 7, color: "#ff0000" },
    { start: 7, end: 10, color: "#ff0000", weight: 700 },
    { start: 10, end: 12, weight: 700 },
  ]);

  // Applying same color to [10, 12) merges [7, 10) and [10, 12)
  const s3 = applySpanStyle(s2, 10, 12, { color: "#ff0000" });
  assert.deepEqual(s3, [
    { start: 5, end: 7, color: "#ff0000" },
    { start: 7, end: 12, color: "#ff0000", weight: 700 },
  ]);
});

test("adjustSpansForTextEdit shifts, grows, and trims spans on text edits", () => {
  const initial = [{ start: 7, end: 12, color: "#faff5c" }]; // "years" in "Need 5 years exp"
  const oldText = "Need 5 years exp";

  // Insert before span
  const shifted = adjustSpansForTextEdit(initial, oldText, "Need 10 years exp");
  assert.deepEqual(shifted, [{ start: 8, end: 13, color: "#faff5c" }]);

  // Insert inside span
  const grown = adjustSpansForTextEdit(initial, oldText, "Need 5 yeaars exp");
  assert.deepEqual(grown, [{ start: 7, end: 13, color: "#faff5c" }]);

  // Delete entire span
  const dropped = adjustSpansForTextEdit(initial, oldText, "Need 5 exp");
  assert.deepEqual(dropped, []);
});

test("sliceStyledRuns and blockParagraphs map bullet offsets accurately", () => {
  // Textarea value: "  5+ years in SaaS\nStrong React skills"
  // "SaaS" is at [14, 18), "React" is at [26, 31)
  const fields: SnippetFields = {
    jobTitle: "Senior Engineer",
    level: "SENIOR",
    industry: "Tech",
    location: "Colombo",
    company: "Acme",
    package: "500K",
    gender: "Open",
    bullets: ["  5+ years in SaaS", "Strong React skills"],
    email: "ta@career141.com",
    mobile: "0771234567",
    fieldStyles: {
      bullets: [
        { start: 14, end: 18, color: "#faff5c", weight: 700 },
        { start: 26, end: 31, font: "Poppins", size: 24 },
      ],
    },
  };

  const paras = blockParagraphs(fields, "bullets");
  assert.equal(paras.length, 2);
  assert.deepEqual(paras[0], [
    { text: "5+ years in " },
    { text: "SaaS", color: "#faff5c", weight: 700 },
  ]);
  assert.deepEqual(paras[1], [
    { text: "Strong " },
    { text: "React", font: "Poppins", size: 24 },
    { text: " skills" },
  ]);
});

test("sliceStyledRuns leaves unstyled text as a single run", () => {
  assert.deepEqual(sliceStyledRuns("Hello world", undefined), [{ text: "Hello world" }]);
});

test("styleAtRange reflects span overrides over block fallback", () => {
  const spans = [{ start: 3, end: 8, color: "#00ff00", size: 30 }];
  const eff = styleAtRange(spans, 4, 6, DEFAULT_LAYOUT.bullets);
  assert.equal(eff.color, "#00ff00");
  assert.equal(eff.size, 30);
  assert.equal(eff.font, DEFAULT_LAYOUT.bullets.font);
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exit(1);
