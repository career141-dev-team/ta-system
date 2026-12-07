/**
 * Empty the 14 dead tables identified in the 7 Dec 2026 database audit:
 * teams, teamMembers, custom_filters, saved_filters, pipeline_health_reports,
 * rejectionLoopEvents, systemLogs, candidateConsent, herculesImports,
 * oauthStates, m365Accounts, mailboxScanJobResults, directorReviews,
 * followUpSequences.
 *
 * A Convex table cannot be removed from convex/schema.ts while it holds rows.
 * Run by the release pipeline (`run_function`), never from a laptop:
 *
 *   1. {"dryRun": true}  -> counts up to PAGE rows per table. Changes nothing.
 *   2. {"dryRun": false} -> deletes PAGE rows per table, then schedules itself
 *                           until all 14 tables are empty.
 *
 * Once it reports all empty, remove these 14 tables from convex/schema.ts,
 * openingDelete.ts, applicationDelete.ts, applicationChildren.ts, and
 * `messages.sequenceId` (optional FK to followUpSequences).
 */
import { v } from "convex/values";
import { makeFunctionReference, type FunctionReference } from "convex/server";
import { internalMutation } from "../_generated/server";

const selfRef = makeFunctionReference<"mutation", { dryRun?: boolean }, unknown>(
  "admin/dropDeadTables:run",
) as unknown as FunctionReference<"mutation", "internal", { dryRun?: boolean }, unknown>;

const TABLES = [
  "teams",
  "teamMembers",
  "custom_filters",
  "saved_filters",
  "pipeline_health_reports",
  "rejectionLoopEvents",
  "systemLogs",
  "candidateConsent",
  "herculesImports",
  "oauthStates",
  "m365Accounts",
  "mailboxScanJobResults",
  "directorReviews",
  "followUpSequences",
] as const;

const PAGE = 1000;

export const run = internalMutation({
  args: { dryRun: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const dryRun = args.dryRun !== false;
    const found: Record<string, number> = {};
    for (const t of TABLES) {
      const rows = await ctx.db.query(t).take(PAGE);
      found[t] = rows.length;
      if (!dryRun) {
        for (const r of rows) await ctx.db.delete(r._id);
      }
    }
    const more = TABLES.some((t) => found[t] === PAGE);
    if (dryRun) {
      return {
        dryRun: true,
        found,
        note: more ? `at least ${PAGE} rows in a table; there are more` : "these are all the rows",
      };
    }
    if (more) {
      await ctx.scheduler.runAfter(0, selfRef, { dryRun: false });
    }
    console.log(
      `[dropDeadTables] deleted ${JSON.stringify(found)}${more ? ", continuing" : ", all 14 tables are now empty"}`,
    );
    return { dryRun: false, deleted: found, done: !more };
  },
});
