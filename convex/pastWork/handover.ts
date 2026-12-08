"use node";
/**
 * The batch-002 hand-over list for the bulk reading (8 Dec 2026, owner: "hand the new
 * SharePoint CVs to Usman"). Every CV of the old library that the database does not
 * hold (pastFiles, fingerprinted by pastWork/fingerprints) and that batch-001's
 * ledger.csv never saw, one row per fingerprint, with the R2 key Usman reads it from.
 * Rules: lib/sharePointFiles.ts batch002. Nothing in the database is written.
 *
 * Run through the release pipeline (run_function pastWork/handover:run):
 *   {"dryRun": true}  counts only.
 *   {"dryRun": false} also writes handover/batch-002/files.csv and summary.txt to R2
 *                     (add-only; a second run replaces those two files only).
 * The answer lands in a public Actions log, so it carries counts only.
 */
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import { v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { internalAction } from "../_generated/server";
import { getS3Client } from "../storage/r2";
import { batch002, type ListedFile } from "../lib/sharePointFiles";

type Page = { rows: (ListedFile & { key: string })[]; isDone: boolean; continueCursor: string };
const pageRef = makeFunctionReference<"query", { paginationOpts: { numItems: number; cursor: string | null }; held?: boolean }, Page>("pastWork/fingerprintsDb:page");

const LEDGER = "handover/batch-001/ledger.csv";
const OUT = "handover/batch-002/";

/** Fields 0 and 2 of a CSV line (fileHash, sourcePath, status, ...); sourcePath may be quoted. */
function hashAndStatus(line: string): [string, string] {
  const cells: string[] = [];
  let cur = "", quoted = false;
  for (let i = 0; i < line.length && cells.length < 3; i++) {
    const c = line[i];
    if (quoted) {
      if (c === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') quoted = false;
      else cur += c;
    } else if (c === '"') quoted = true;
    else if (c === ",") { cells.push(cur); cur = ""; }
    else cur += c;
  }
  if (cells.length < 3) cells.push(cur);
  return [cells[0]?.trim().toLowerCase() ?? "", cells[2]?.trim() ?? ""];
}

export const run = internalAction({
  args: { dryRun: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const dryRun = args.dryRun !== false;
    const bucket = process.env.R2_BUCKET_NAME!;
    const s3 = getS3Client();

    const rows: Page["rows"] = [];
    let cursor: string | null = null;
    do {
      const p: Page = await ctx.runQuery(pageRef, { paginationOpts: { numItems: 500, cursor }, held: true });
      rows.push(...p.rows);
      cursor = p.isDone ? null : p.continueCursor;
    } while (cursor);

    const ledger = new Map<string, string>();
    const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: LEDGER }));
    let first = true;
    for await (const line of createInterface({ input: res.Body as Readable, crlfDelay: Infinity })) {
      if (first) { first = false; continue; }
      const [hash, status] = hashAndStatus(line);
      if (/^[0-9a-f]{64}$/.test(hash) && !ledger.has(hash)) ledger.set(hash, status);
    }

    const out = batch002(rows, ledger);
    const result = { dryRun, fingerprinted: rows.length, ledgerHashes: ledger.size, newUnique: out.newUnique, inBatch001: out.skipped, listed: out.listed };
    if (!dryRun) {
      const summary = `batch-002 (old SharePoint library), made ${new Date().toISOString()}\n${JSON.stringify(result, null, 2)}\n`;
      await s3.send(new PutObjectCommand({ Bucket: bucket, Key: `${OUT}files.csv`, Body: out.csv, ContentType: "text/csv; charset=utf-8" }));
      await s3.send(new PutObjectCommand({ Bucket: bucket, Key: `${OUT}summary.txt`, Body: summary, ContentType: "text/plain; charset=utf-8" }));
    }
    console.log(`[batch-002 hand-over] ${JSON.stringify(result)}`);
    return result;
  },
});
