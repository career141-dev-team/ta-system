/**
 * CVs that were never fully read (owner 2 Dec 2026, "Yes, dry run"). A read-only check that day:
 * of the live people whose CV text has a referee section, 2,083 had no referees saved, and 1,659 of
 * those had no job history either - the reading had stopped after the name and contacts.
 *
 * This is the DRY RUN only, run through the release pipeline:
 *   run_function admin/cvRereadRun:dryRun   run_args {}
 * It reads and counts; it saves nothing on any record. It prints counts, never a name, email or
 * phone (the Actions log is public). To show what a re-read would bring back it asks the CV reader's
 * own model (callOpenRouterLLM, DeepSeek) about 20 of them, ~2 cents, and keeps none of the answers.
 *
 * The real re-read is built only after the owner has seen these numbers.
 */
import { internalQuery } from "../_generated/server";
import { v } from "convex/values";
import { neverFullyRead } from "../lib/cvBackfillRules";

export type Row = { id: string; parsed: boolean; named: boolean; fileMissing: boolean; hasReferees: boolean; text: string; key: string | null };
export type Page = { live: number; rows: Row[]; isDone: boolean; cursor: string };

export const page = internalQuery({
  args: { cursor: v.union(v.string(), v.null()), n: v.number() },
  handler: async (ctx, { cursor, n }): Promise<Page> => {
    const r = await ctx.db.query("candidates").paginate({ cursor, numItems: n });
    const rows: Row[] = [];
    let live = 0;
    for (const c of r.page) {
      if (c.mergedInto) continue;
      live++;
      const resumes = await ctx.db.query("candidateResumes").withIndex("by_candidateId", (q) => q.eq("candidateId", c._id)).collect();
      if (!neverFullyRead(resumes)) continue;
      const ref = await ctx.db.query("referees").withIndex("by_candidateId", (q) => q.eq("candidateId", c._id)).first();
      const withText = resumes.find((x) => (x.rawText ?? "").trim().length >= 200);
      rows.push({
        id: c._id as string,
        parsed: c.isParsed !== false,
        named: !!(c.fullName ?? "").trim() && c.fullName !== "Unnamed candidate",
        fileMissing: !!c.cvMissingUploadId && c.cvMissingUploadId === c.cvUploadId,
        hasReferees: !!ref,
        text: withText ? "x" : "",
        key: withText ? null : (resumes.find((x) => x.rawTextKey)?.rawTextKey ?? null),
      });
    }
    return { live, rows, isDone: r.isDone, cursor: r.continueCursor };
  },
});

/** One person's full CV text, for the sample only. */
export const textFor = internalQuery({
  args: { candidateId: v.id("candidates") },
  handler: async (ctx, { candidateId }) => {
    const resumes = await ctx.db.query("candidateResumes").withIndex("by_candidateId", (q) => q.eq("candidateId", candidateId)).collect();
    const r = resumes.find((x) => (x.rawText ?? "").trim().length >= 200);
    return { text: r?.rawText ?? "", key: resumes.find((x) => x.rawTextKey)?.rawTextKey ?? null };
  },
});
