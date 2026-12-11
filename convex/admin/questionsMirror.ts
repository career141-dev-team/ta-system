/**
 * Follow-up questions saved from new AURA (11 Dec 2026).
 *
 * New AURA's Automations panel (ui/manage:setQuestions) saved `followUpQuestions` but not
 * `customFollowUpQuestions`, which the WhatsApp/email sender, voice call and reply reader
 * read - so a question added there was never asked. The save now writes both; this copies
 * the labels across on the openings already saved, the way the old save does
 * (ta/model/tables.ts). Open openings only (active and on hold).
 *
 * Run through the release pipeline: run_function admin/questionsMirror:run,
 * run_args {"dryRun": true} to list, then {"dryRun": false} to write.
 */
import { internalMutation } from "../_generated/server";
import { v } from "convex/values";
import { questionLabels } from "../lib/followUpScope";

const same = (a: string[], b: string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

export const run = internalMutation({
  args: { dryRun: v.boolean() },
  handler: async (ctx, { dryRun }) => {
    const changed: { id: string; title: string; asked: string[]; saved: string[] }[] = [];
    let read = 0;
    for (const status of ["active", "on_hold"] as const) {
      // ponytail: whole status lists in one mutation; batch by page if open openings pass a few thousand.
      for (const job of await ctx.db.query("jobs").withIndex("by_status", (q) => q.eq("status", status)).collect()) {
        read++;
        const qs = (job as { followUpQuestions?: { id: string; label: string }[] }).followUpQuestions;
        if (qs === undefined) continue;
        const saved = questionLabels(qs);
        const asked = job.customFollowUpQuestions ?? [];
        if (same(saved, asked)) continue;
        changed.push({ id: job._id, title: job.title, asked, saved });
        if (!dryRun) await ctx.db.patch(job._id, { customFollowUpQuestions: saved });
      }
    }
    return { dryRun, read, changed: changed.length, openings: changed.slice(0, 50) };
  },
});
