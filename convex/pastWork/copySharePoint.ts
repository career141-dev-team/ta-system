"use node";
/**
 * Copies the old CV library (SharePoint CVUploads/ORIGINAL: every CV and master
 * sheet, 2022-2026 and OLD DATA) into R2, file for file, under
 * "sharepoint/CVUploads/ORIGINAL/..." (owner, 7 Dec 2026). SharePoint is only read.
 * Rules: convex/lib/sharePointCopy.ts.
 *
 * Run through the release pipeline (run_function pastWork/copySharePoint:run):
 *   {"dryRun": true}  counts only: files, size, already copied, still to copy.
 *                     Run it again at any time to see how far the copy has got.
 *   {"dryRun": false} copies everything not yet in R2, run after run on the server,
 *                     then stops. A one-off job, not a nightly one. Starting it
 *                     again carries on: a file already in R2 at the same size is left.
 * The answer lands in a public Actions log, so it carries counts only.
 */
import { Readable } from "node:stream";
import { v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3";
import { internalAction } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { getGraphToken } from "../communications/emailAgent";
import { CV_SITE, graphReader } from "../lib/graphRead";
import { getS3Client } from "../storage/r2";
import { outboundLocked } from "../lib/outboundGuard";
import { FROM, PREFIX, folderOf, keyOf, plan, type SpItem } from "../lib/sharePointCopy";

const runRef = makeFunctionReference<"action">("pastWork/copySharePoint:run");
/** Each run stops in time and hands over to the next. */
const RUN_BUDGET_MS = 4 * 60_000;
/** 12 at a time (was 4: ~105 files a minute, owner 7 Dec "make it faster"). Graph 429s are waited out. */
const AT_ONCE = 12;
/** A run that dies (killed, crashed, cut by a restart) never schedules the next one, so the
 *  chain stopped at 18,028 files on 7 Dec. Each run first books a fresh listing this far
 *  ahead and cancels it when it hands over itself; a dead run's booking carries on. */
const SAFETY_MS = 15 * 60_000;

export const run = internalAction({
  args: {
    dryRun: v.optional(v.boolean()),
    /** Set by the chain itself: the list still to copy (kept in file storage) and where it got to. */
    listing: v.optional(v.boolean()),
    todo: v.optional(v.id("_storage")),
    at: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const dryRun = args.dryRun !== false;
    if (!dryRun && outboundLocked()) throw new Error("This deployment never writes to the production bucket.");
    const bucket = process.env.R2_BUCKET_NAME!;
    const s3 = getS3Client();
    const token = await getGraphToken();
    if (!token) throw new Error("No Microsoft token: check the MS_ settings on the server.");
    const get = graphReader(token);
    const site = await get(`https://graph.microsoft.com/v1.0/sites/${CV_SITE}`);
    const drive = `https://graph.microsoft.com/v1.0/sites/${site.id}/drive`;

    // The pipeline waits 5 minutes at most: its call only hands over to the server.
    if (!dryRun && !args.todo && !args.listing) {
      await ctx.scheduler.runAfter(0, runRef, { dryRun: false, listing: true });
      return { dryRun, started: true };
    }

    let todo: SpItem[];
    if (args.todo) {
      todo = JSON.parse(await (await ctx.storage.get(args.todo))!.text());
    } else {
      // List SharePoint (the whole library, then ORIGINAL only) and what R2 holds already.
      const files: SpItem[] = [];
      let url: string | undefined = `${drive}/root/delta?$top=2000&$select=id,name,size,file,parentReference`;
      while (url) {
        const page: any = await get(url);
        for (const x of page.value) {
          if (!x.file) continue;
          const path = folderOf(x.parentReference?.path ?? "");
          if (path === FROM || path.startsWith(`${FROM}/`)) files.push({ id: x.id, name: x.name, size: x.size ?? 0, path, type: x.file.mimeType });
        }
        url = page["@odata.nextLink"];
      }
      const have = new Map<string, number>();
      let next: string | undefined;
      do {
        const out = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: `${PREFIX}/`, ContinuationToken: next }));
        for (const o of out.Contents ?? []) have.set(o.Key!, o.Size ?? -1);
        next = out.IsTruncated ? out.NextContinuationToken : undefined;
      } while (next);
      const planned = plan(files, have);
      const result = { dryRun, ...planned.counts, gb: +(planned.counts.bytes / 1e9).toFixed(2), toCopyGb: +(planned.counts.toCopyBytes / 1e9).toFixed(2) };
      console.log(`[sharepoint copy] ${JSON.stringify(result)}`);
      if (dryRun || !planned.todo.length) return result;
      todo = planned.todo;
      const stored = await ctx.storage.store(new Blob([JSON.stringify(todo)], { type: "application/json" }));
      await ctx.scheduler.runAfter(0, runRef, { dryRun: false, todo: stored, at: 0 });
      return result;
    }

    // Copy from `at` until the time is up, a few at a time, each file streamed through.
    const started = Date.now();
    const safety = await ctx.scheduler.runAfter(SAFETY_MS, runRef, { dryRun: false, listing: true });
    const totals = { copied: 0, bytes: 0, failed: 0 };
    let at = args.at ?? 0;
    const copyOne = async (f: SpItem) => {
      try {
        let res: Response | undefined;
        for (let attempt = 0; attempt < 6; attempt++) {
          res = await fetch(`${drive}/items/${f.id}/content`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(180_000) });
          if (res.status !== 429 && res.status < 500) break;
          await new Promise((r) => setTimeout(r, 1000 * (Number(res!.headers.get("retry-after")) || 3)));
        }
        if (!res?.ok || !res.body) throw new Error(`download ${res?.status}`);
        await s3.send(new PutObjectCommand({
          Bucket: bucket, Key: keyOf(f), ContentLength: f.size, ContentType: f.type || "application/octet-stream",
          Body: Readable.fromWeb(res.body as never),
        }));
        totals.copied++;
        totals.bytes += f.size;
      } catch {
        // Counted, not logged: the error text can carry a file name. The next full run retries it.
        totals.failed++;
      }
    };
    while (at < todo.length && Date.now() - started < RUN_BUDGET_MS) {
      const batch = todo.slice(at, at + AT_ONCE);
      await Promise.all(batch.map(copyOne));
      at += batch.length;
    }
    const left = todo.length - at;
    await ctx.scheduler.cancel(safety);
    if (left) await ctx.scheduler.runAfter(1000, runRef, { dryRun: false, todo: args.todo, at });
    else await ctx.storage.delete(args.todo as Id<"_storage">);
    const result = { dryRun, ...totals, gb: +(totals.bytes / 1e9).toFixed(2), left };
    console.log(`[sharepoint copy] ${JSON.stringify(result)}`);
    return result;
  },
});
