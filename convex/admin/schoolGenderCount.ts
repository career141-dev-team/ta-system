/**
 * How many people already carry a gender that came from their school, and how many of
 * those the corrected school rules (lib/search/genderRules, 17 Dec 2026) would change.
 *
 * Why: the old rules called any "Royal College" / "St. Anthony's College" / "Methodist
 * College" / "Trinity College" single-sex, but the Ministry's 2024 lists show those names
 * are mostly mixed schools (28 of 202 answers wrong on the official list). A wrong gender
 * hides a real person from a "female" or "male" search. This counts, it does not fix.
 *
 * Read-only: writes nothing, sends nothing. Counts and ids only, no names.
 * Run through the release pipeline:
 *   run_function admin/schoolGenderCount:run   run_args {}
 * If it stops at its time limit it answers `next`; run again with {"cursor": "<next>"}
 * and add the two answers together.
 */
import { makeFunctionReference } from "convex/server";
import { internalAction, internalQuery } from "../_generated/server";
import { v } from "convex/values";
import { genderFromSchool } from "../lib/search/genderRules";

const PAGE = 300;
const BUDGET_MS = 8 * 60_000; // an action may run ten minutes
const ID_CAP = 60;

type PageOut = {
  rows: number;
  merged: number;
  withGender: number;
  bySource: Record<string, number>;
  school: { total: number; noTextHere: number; same: number; nowBlank: number; flipped: number; blankIds: string[]; flipIds: string[] };
  cursor: string;
  isDone: boolean;
};

export const page = internalQuery({
  args: { cursor: v.union(v.string(), v.null()), n: v.number() },
  handler: async (ctx, { cursor, n }): Promise<PageOut> => {
    const r = await ctx.db.query("candidates").paginate({ cursor, numItems: n });
    const out: PageOut = {
      rows: r.page.length, merged: 0, withGender: 0, bySource: {},
      school: { total: 0, noTextHere: 0, same: 0, nowBlank: 0, flipped: 0, blankIds: [], flipIds: [] },
      cursor: r.continueCursor, isDone: r.isDone,
    };
    for (const c of r.page as any[]) {
      if (c.mergedInto) { out.merged++; continue; }
      if (c.gender !== "Male" && c.gender !== "Female") continue;
      out.withGender++;
      const src = String(c.genderSource ?? "unknown");
      out.bySource[src] = (out.bySource[src] ?? 0) + 1;
      if (src !== "school") continue;
      out.school.total++;
      const resumes = await ctx.db.query("candidateResumes").withIndex("by_candidateId", (q) => q.eq("candidateId", c._id)).collect();
      const text = resumes.map((x) => x.rawText ?? "").find((t) => t.trim().length >= 200) ?? "";
      if (!text) { out.school.noTextHere++; continue; }
      const now = genderFromSchool(text);
      if (now === c.gender) out.school.same++;
      else if (!now) { out.school.nowBlank++; if (out.school.blankIds.length < ID_CAP) out.school.blankIds.push(String(c._id)); }
      else { out.school.flipped++; if (out.school.flipIds.length < ID_CAP) out.school.flipIds.push(String(c._id)); }
    }
    return out;
  },
});

const pageRef = makeFunctionReference<"query", { cursor: string | null; n: number }, PageOut>("admin/schoolGenderCount:page");

export const run = internalAction({
  args: { cursor: v.optional(v.union(v.string(), v.null())) },
  handler: async (ctx, args): Promise<unknown> => {
    const started = Date.now();
    const t = { pages: 0, rows: 0, merged: 0, withGender: 0, bySource: {} as Record<string, number>,
      school: { total: 0, noTextHere: 0, same: 0, nowBlank: 0, flipped: 0, blankIds: [] as string[], flipIds: [] as string[] } };
    let cursor: string | null = args.cursor ?? null;
    let next: string | null = null;
    for (;;) {
      const p: PageOut = await ctx.runQuery(pageRef, { cursor, n: PAGE });
      t.pages++; t.rows += p.rows; t.merged += p.merged; t.withGender += p.withGender;
      for (const [k, n] of Object.entries(p.bySource)) t.bySource[k] = (t.bySource[k] ?? 0) + n;
      const s = p.school;
      t.school.total += s.total; t.school.noTextHere += s.noTextHere; t.school.same += s.same;
      t.school.nowBlank += s.nowBlank; t.school.flipped += s.flipped;
      t.school.blankIds.push(...s.blankIds.slice(0, Math.max(0, ID_CAP - t.school.blankIds.length)));
      t.school.flipIds.push(...s.flipIds.slice(0, Math.max(0, ID_CAP - t.school.flipIds.length)));
      if (p.isDone) break;
      cursor = p.cursor;
      if (Date.now() - started > BUDGET_MS) { next = cursor; break; }
    }
    const out = { ...t, finished: next === null, next, seconds: Math.round((Date.now() - started) / 1000) };
    console.log("[schoolGenderCount]", JSON.stringify({ ...out, school: { ...out.school, blankIds: undefined, flipIds: undefined } }));
    return out;
  },
});
