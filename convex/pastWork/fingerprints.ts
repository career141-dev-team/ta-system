"use node";
/**
 * Fingerprints every file of the old CV library copied into R2 (pastWork/copySharePoint)
 * and keeps one pastFiles row each: year, client, position, name, SHA-256 (8 Dec 2026,
 * owner: "how many unique CVs, which do we hold, hand the rest to the bulk reading").
 * SHA-256 is cvUploads.fileHash and the bulk reading's fileHash, so the three line up.
 * R2 is only read. Rules: convex/lib/sharePointFiles.ts.
 *
 * Run through the release pipeline (run_function pastWork/fingerprints:run):
 *   {"dryRun": true}  counts only: files in R2, fingerprinted so far, and over those
 *                     the CVs we hold, repeats inside SharePoint, new unique CVs.
 *   {"dryRun": false} fingerprints every file not done yet, run after run on the
 *                     server, then stops. A one-off job, not a nightly one; starting
 *                     it again carries on where it stopped.
 * The answer lands in a public Actions log, so it carries counts only.
 */
import { createHash } from "node:crypto";
import type { Readable } from "node:stream";
import { v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { GetObjectCommand, ListObjectsV2Command } from "@aws-sdk/client-s3";
import { internalAction } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { getS3Client } from "../storage/r2";
import { ROOT, tally, type Fingerprint } from "../lib/sharePointFiles";

type Obj = { key: string; size: number };
type Page = { rows: (Fingerprint & { key: string })[]; isDone: boolean; continueCursor: string };
const runRef = makeFunctionReference<"action">("pastWork/fingerprints:run");
const pageRef = makeFunctionReference<"query", { paginationOpts: { numItems: number; cursor: string | null }; held?: boolean }, Page>("pastWork/fingerprintsDb:page");
const saveRef = makeFunctionReference<"mutation", { rows: { key: string; size: number; sha256: string }[] }, number>("pastWork/fingerprintsDb:save");
/** Same pacing as the copy: 4 minutes a run, 12 files at a time, a booked restart if a run dies. */
const RUN_BUDGET_MS = 4 * 60_000;
const AT_ONCE = 12;
const SAFETY_MS = 15 * 60_000;

export const run = internalAction({
  args: {
    dryRun: v.optional(v.boolean()),
    listing: v.optional(v.boolean()),
    todo: v.optional(v.id("_storage")),
    at: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const dryRun = args.dryRun !== false;
    const bucket = process.env.R2_BUCKET_NAME!;
    const s3 = getS3Client();

    if (!dryRun && !args.todo && !args.listing) {
      await ctx.scheduler.runAfter(0, runRef, { dryRun: false, listing: true });
      return { dryRun, started: true };
    }

    let todo: Obj[];
    if (args.todo) {
      todo = JSON.parse(await (await ctx.storage.get(args.todo))!.text());
    } else {
      // What R2 holds, less what is fingerprinted already.
      const inR2: Obj[] = [];
      let next: string | undefined;
      do {
        const out = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: ROOT, ContinuationToken: next }));
        for (const o of out.Contents ?? []) inR2.push({ key: o.Key!, size: o.Size ?? 0 });
        next = out.IsTruncated ? out.NextContinuationToken : undefined;
      } while (next);
      // The counts (dry run) ask the database per CV; the listing only needs the keys.
      const saved: Page["rows"] = [];
      let cursor: string | null = null;
      do {
        const p: Page = await ctx.runQuery(pageRef, { paginationOpts: { numItems: dryRun ? 500 : 2000, cursor }, held: dryRun });
        saved.push(...p.rows);
        cursor = p.isDone ? null : p.continueCursor;
      } while (cursor);
      const done = new Set(saved.map((r) => r.key));
      todo = inR2.filter((o) => !done.has(o.key)).sort((a, b) => a.key.localeCompare(b.key));
      const result = { dryRun, inR2: inR2.length, fingerprinted: saved.length, toDo: todo.length, ...(dryRun ? { soFar: tally(saved) } : {}) };
      console.log(`[sharepoint fingerprints] ${JSON.stringify(result)}`);
      if (dryRun || !todo.length) return result;
      const stored = await ctx.storage.store(new Blob([JSON.stringify(todo)], { type: "application/json" }));
      await ctx.scheduler.runAfter(0, runRef, { dryRun: false, todo: stored, at: 0 });
      return result;
    }

    const started = Date.now();
    const safety = await ctx.scheduler.runAfter(SAFETY_MS, runRef, { dryRun: false, listing: true });
    let at = args.at ?? 0;
    let failed = 0;
    let added = 0;
    const hashOne = async (o: Obj) => {
      try {
        const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: o.key }));
        const h = createHash("sha256");
        for await (const chunk of res.Body as Readable) h.update(chunk as Buffer);
        return { key: o.key, size: o.size, sha256: h.digest("hex") };
      } catch {
        // Counted, not logged: the error can carry a file name. The next full run retries it.
        failed++;
        return null;
      }
    };
    while (at < todo.length && Date.now() - started < RUN_BUDGET_MS) {
      const batch = todo.slice(at, at + AT_ONCE);
      const rows = (await Promise.all(batch.map(hashOne))).filter((r) => r !== null);
      if (rows.length) added += await ctx.runMutation(saveRef, { rows });
      at += batch.length;
    }
    const left = todo.length - at;
    await ctx.scheduler.cancel(safety);
    if (left) await ctx.scheduler.runAfter(1000, runRef, { dryRun: false, todo: args.todo, at });
    else await ctx.storage.delete(args.todo as Id<"_storage">);
    const result = { dryRun, added, failed, left };
    console.log(`[sharepoint fingerprints] ${JSON.stringify(result)}`);
    return result;
  },
});
