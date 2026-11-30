/** Profile Feedback numbers per TA (30 Nov 2026). Made-up ids only. */
import assert from "node:assert/strict";
import fs from "node:fs";
import { monthRange, tally } from "../convex/ui/feedbackRules";

const now = Date.parse("2026-11-30T12:00:00+05:30");
assert.deepEqual(monthRange("2026-11", now), { since: Date.parse("2026-11-01T00:00:00+05:30"), until: Date.parse("2026-12-01T00:00:00+05:30") });
assert.deepEqual(monthRange("2025-12", now), { since: Date.parse("2025-12-01T00:00:00+05:30"), until: Date.parse("2026-01-01T00:00:00+05:30") });
assert.equal(monthRange("2026-13", now), "Choose a month.");
assert.equal(monthRange("2026-12", now), "That month has not started yet.");

const sent = (jobId: string, date: string, cvs: number, more: object = {}) => ({ jobId, date, status: "accepted", applicationIds: Array(cvs).fill("a"), ...more });
const rows = tally(
  "2026-11",
  ["quiet", "busy"],
  ["busy", "busy", "old"],
  [
    { openingId: "busy", feedback: "will share the number" },
    { openingId: "busy", feedback: "no answer" },
    { openingId: "busy", feedback: "no answer", result: "positive" },
    // Nothing written and no result chosen: not feedback yet.
    { openingId: "busy", feedback: "  " },
  ],
  [
    sent("busy", "2026-11-03", 5),
    sent("busy", "2026-11-03", 5, { parentId: "revision" }),
    sent("busy", "2026-11-04", 0),
    sent("busy", "2026-11-05", 2, { status: "failed" }),
    sent("busy", "2026-10-31", 4),
  ],
);
const of = (id: string) => rows.find((r) => r.openingId === id);
assert.deepEqual(of("busy"), { openingId: "busy", eyeMarked: 2, feedback: 3, positive: 2, notSuccessful: 1, sets: 1, cvs: 5 });
assert.deepEqual(of("quiet"), { openingId: "quiet", eyeMarked: 0, feedback: 0, positive: 0, notSuccessful: 0, sets: 0, cvs: 0 });
assert.equal(of("old")?.eyeMarked, 1);

const src = fs.readFileSync("convex/ui/feedbackNumbers.ts", "utf8");
assert.ok(src.includes("asked !== me._id && !canViewTaTracking(role)"), "a TA reads only their own numbers");
assert.equal(/\.collect\(\)/.test(src), false, "every read is bounded");

console.log("  ok  Profile Feedback numbers: per position, own only for a TA");
