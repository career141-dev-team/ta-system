/**
 * Backfill and strip retired duplicate/unused fields on `candidates`:
 *   - Backfill: taCurrentSalaryText -> currentSalaryNote (if blank)
 *   - Backfill: taExpectedSalaryText -> expectedSalaryNote (if blank)
 *   - Backfill: availability -> noticePeriod (if blank)
 *   - Strip: taCurrentSalaryText, taExpectedSalaryText, availability,
 *            fieldsNeedingReview, vectorEmbeddingId, isArchivedLocally
 *
 * A field cannot be removed from convex/schema.ts while any stored document
 * still carries that key. Run by the release pipeline (`run_function`):
 *
 *   1. {"dryRun": true}  -> inspects one page and reports counts.
 *   2. {"dryRun": false} -> patches and self-schedules until done.
 *
 * Once done, remove those 6 fields from `candidates` in convex/schema.ts.
 */
import { v } from "convex/values";
import { makeFunctionReference, type FunctionReference } from "convex/server";
import { internalMutation } from "../_generated/server";

const selfRef = makeFunctionReference<
  "mutation",
  { dryRun?: boolean; cursor?: string | null },
  unknown
>("admin/cleanupCandidateFields:run") as unknown as FunctionReference<
  "mutation",
  "internal",
  { dryRun?: boolean; cursor?: string | null },
  unknown
>;

const PAGE = 500;

export const run = internalMutation({
  args: {
    dryRun: v.optional(v.boolean()),
    cursor: v.optional(v.union(v.string(), v.null())),
  },
  handler: async (ctx, args) => {
    const dryRun = args.dryRun !== false;
    const page = await ctx.db
      .query("candidates")
      .paginate({ cursor: args.cursor ?? null, numItems: PAGE });

    let patched = 0;
    let backfilled = 0;

    for (const c of page.page) {
      const patch: Record<string, unknown> = {};
      let needsPatch = false;

      if (c.taCurrentSalaryText !== undefined) {
        if (!c.currentSalaryNote && c.taCurrentSalaryText.trim()) {
          patch.currentSalaryNote = c.taCurrentSalaryText;
          backfilled++;
        }
        patch.taCurrentSalaryText = undefined;
        needsPatch = true;
      }
      if (c.taExpectedSalaryText !== undefined) {
        if (!c.expectedSalaryNote && c.taExpectedSalaryText.trim()) {
          patch.expectedSalaryNote = c.taExpectedSalaryText;
          backfilled++;
        }
        patch.taExpectedSalaryText = undefined;
        needsPatch = true;
      }
      if (c.availability !== undefined) {
        if (!c.noticePeriod && c.availability.trim()) {
          patch.noticePeriod = c.availability;
          backfilled++;
        }
        patch.availability = undefined;
        needsPatch = true;
      }
      if (c.fieldsNeedingReview !== undefined) {
        patch.fieldsNeedingReview = undefined;
        needsPatch = true;
      }
      if (c.vectorEmbeddingId !== undefined) {
        patch.vectorEmbeddingId = undefined;
        needsPatch = true;
      }
      if (c.isArchivedLocally !== undefined) {
        patch.isArchivedLocally = undefined;
        needsPatch = true;
      }

      if (needsPatch) {
        patched++;
        if (!dryRun) await ctx.db.patch(c._id, patch as never);
      }
    }

    if (dryRun) {
      return {
        dryRun: true,
        scanned: page.page.length,
        wouldPatch: patched,
        wouldBackfill: backfilled,
        isDone: page.isDone,
      };
    }

    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, selfRef, {
        dryRun: false,
        cursor: page.continueCursor,
      });
    }
    console.log(
      `[cleanupCandidateFields] scanned=${page.page.length} patched=${patched} backfilled=${backfilled} done=${page.isDone}`,
    );
    return { dryRun: false, scanned: page.page.length, patched, backfilled, done: page.isDone };
  },
});
