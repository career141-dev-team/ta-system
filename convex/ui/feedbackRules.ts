// convex/ui/feedbackRules.ts
//
// Profile Feedback numbers (meeting item, 30 Nov 2026), the pure part: the month a
// request covers and how one TA's eye-marks, feedback and sent sets become one row
// per position. Counts only what TAs already record; nobody types anything extra.

import { resultOf, type CallResult } from "../../src/lib/refereeCalls";

export type Row = { openingId: string; eyeMarked: number; feedback: number; positive: number; notSuccessful: number; sets: number; cvs: number };
type Call = { openingId: string; feedback: string; result?: CallResult | null };
type Sent = { jobId: string; status: string; parentId?: unknown; date: string; applicationIds: unknown[] };

/** A Colombo month "YYYY-MM" as instants; a sentence when it cannot be shown. */
export function monthRange(month: string, now = Date.now()): { since: number; until: number } | string {
  const m = /^(\d{4})-(0[1-9]|1[0-2])$/.exec(month);
  if (!m) return "Choose a month.";
  const [year, mon] = [Number(m[1]), Number(m[2])];
  const start = (y: number, n: number) => Date.parse(`${y}-${String(n).padStart(2, "0")}-01T00:00:00+05:30`);
  const since = start(year, mon);
  if (since > now) return "That month has not started yet.";
  return { since, until: mon === 12 ? start(year + 1, 1) : start(year, mon + 1) };
}

/**
 * One row per position: every position in `assigned` (zeros show who has no feedback
 * yet) and any other with work that month. `eyes` holds one opening id per profile
 * eye-marked in the month. A call with nothing written and no result chosen is not
 * feedback yet - the classifier would call a blank row "not successful". A set is an
 * accepted email carrying CVs; a revision is not counted again (as TA Track).
 */
export function tally(month: string, assigned: string[], eyes: string[], calls: Call[], emails: Sent[]): Row[] {
  const rows = new Map<string, Row>();
  const row = (openingId: string) => {
    let r = rows.get(openingId);
    if (!r) rows.set(openingId, (r = { openingId, eyeMarked: 0, feedback: 0, positive: 0, notSuccessful: 0, sets: 0, cvs: 0 }));
    return r;
  };
  assigned.forEach(row);
  for (const id of eyes) row(id).eyeMarked++;
  for (const c of calls) {
    if (!c.feedback.trim() && !c.result) continue;
    const r = row(c.openingId);
    r.feedback++;
    if (resultOf(c) === "positive") r.positive++;
    else r.notSuccessful++;
  }
  for (const e of emails) {
    if (e.status !== "accepted" || e.parentId || !e.date.startsWith(month) || !e.applicationIds.length) continue;
    const r = row(e.jobId);
    r.sets++;
    r.cvs += e.applicationIds.length;
  }
  return [...rows.values()];
}
