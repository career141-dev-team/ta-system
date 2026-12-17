"use node";
/**
 * Read-only check (17 Dec 2026, owner: "Run the check", "we added more"): every CV file
 * the SharePoint work put on a person - people the import made, people already held who
 * got a SharePoint CV added, and the library links - that is not a CV but a client
 * agreement or a job description (lib/notCv). Found because a John Keells agreement
 * showed as a person's CV.
 *
 * Run through the release pipeline: run_function pastWork/notCvCheck:run (no args).
 * It changes nothing in AURA. It reads each file's text from R2, carries
 * itself on run after run, and at the end writes the list (names, titles) privately to R2
 * handover/not-cv-check/<time>.json. The Actions log is public, so it gets counts only.
 */
import { v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { GetObjectCommand, ListObjectsV2Command, PutObjectCommand } from "@aws-sdk/client-s3";
import { internalAction } from "../_generated/server";
import { getS3Client } from "../storage/r2";
import type { Readable } from "node:stream";
import { notCvKind } from "../lib/notCv";
import { extractTextFromDocx, extractTextFromPdf } from "../cvs/cvExtraction";

type Row = { id: string; uploadId: string; name: string; title: string; company: string; file: string; key: string; how: string };
type Page = { rows: Row[]; isDone: boolean; continueCursor: string };
type Hit = Omit<Row, "key"> & { kind: string };
const GROUPS = ["batch-001", "sharepoint-library"];

const runRef = makeFunctionReference<"action">("pastWork/notCvCheck:run");
const pageRef = makeFunctionReference<"query", { uploadedBy: string; cursor: string | null; numItems: number }, Page>("pastWork/notCvCheckDb:page");
const RUN_BUDGET_MS = 4 * 60_000;
const AT_ONCE = 16;

export const run = internalAction({
  args: {
    group: v.optional(v.number()),
    cursor: v.optional(v.union(v.string(), v.null())),
    counts: v.optional(v.any()),
    hits: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    const s3 = getS3Client();
    const bucket = process.env.R2_BUCKET_NAME!;
    const counts: Record<string, number> = { checked: 0, agreement: 0, jobDescription: 0, noText: 0, ...(args.counts ?? {}) };
    const hits: Hit[] = args.hits ?? [];
    const textOf = async (r: Row): Promise<string | null> => {
      try {
        const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: r.key }));
        if (r.how !== "linked") return await res.Body!.transformToString("utf-8");
        const parts: Buffer[] = [];
        for await (const c of res.Body as Readable) parts.push(c as Buffer);
        const b = Buffer.concat(parts);
        const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
        if (/\.pdf$/i.test(r.file)) return await extractTextFromPdf(buf);
        if (/\.docx$/i.test(r.file)) return await extractTextFromDocx(buf);
        return null;
      } catch {
        return null;
      }
    };

    let group = args.group ?? 0;
    let cursor: string | null = args.cursor ?? null;
    let done = false;
    const started = Date.now();
    while (!done && Date.now() - started < RUN_BUDGET_MS) {
      const p = await ctx.runQuery(pageRef, { uploadedBy: GROUPS[group], cursor, numItems: 200 });
      for (let i = 0; i < p.rows.length; i += AT_ONCE) {
        const batch = p.rows.slice(i, i + AT_ONCE);
        const texts = await Promise.all(batch.map((r) => textOf(r)));
        batch.forEach((r, j) => {
          counts.checked++;
          counts[r.how] = (counts[r.how] ?? 0) + 1;
          if (!texts[j]) return void counts.noText++;
          const kind = notCvKind(texts[j]);
          if (!kind) return;
          counts[kind]++;
          hits.push({ id: r.id, uploadId: r.uploadId, name: r.name, title: r.title, company: r.company, file: r.file, how: r.how, kind });
        });
      }
      cursor = p.continueCursor;
      if (p.isDone) {
        group++;
        cursor = null;
        done = group >= GROUPS.length;
      }
    }
    if (!done) {
      await ctx.scheduler.runAfter(1000, runRef, { group, cursor, counts, hits });
    } else {
      await s3.send(new PutObjectCommand({
        Bucket: bucket, Key: `handover/not-cv-check/${Date.now()}.json`,
        Body: JSON.stringify({ counts, hits }), ContentType: "application/json",
      }));
    }
    // Counts and record ids only (an id says nothing on its own): names stay in the private R2 report.
    console.log(`[not-cv check] ${JSON.stringify({ done, counts, ...(done ? { ids: hits.map((h) => `${h.kind}:${h.how}:${h.id}`) } : {}) })}`);
    return { done, counts };
  },
});

/**
 * Read-only (17 Dec 2026, owner: "Yes, build it"): the chained check logs its last line to
 * the Convex log, not the pipeline's, so this prints the newest finished report from R2 -
 * counts and `kind:how:id` only (the Actions log is public; names stay in R2).
 * Run: run_function pastWork/notCvCheck:report, no args.
 */
export const report = internalAction({
  args: {},
  handler: async () => {
    const s3 = getS3Client();
    const bucket = process.env.R2_BUCKET_NAME!;
    const keys: string[] = [];
    let next: string | undefined;
    do {
      const out = await s3.send(new ListObjectsV2Command({ Bucket: bucket, Prefix: "handover/not-cv-check/", ContinuationToken: next }));
      for (const o of out.Contents ?? []) if (o.Key) keys.push(o.Key);
      next = out.IsTruncated ? out.NextContinuationToken : undefined;
    } while (next);
    // Keys end in Date.now(): the longest/greatest is the newest.
    const key = keys.sort((a, b) => a.length - b.length || a.localeCompare(b)).at(-1);
    if (!key) {
      console.log("[not-cv report] no finished report yet - the check is still running");
      return { ready: false };
    }
    const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
    const { counts, hits } = JSON.parse(await r.Body!.transformToString("utf-8")) as { counts: Record<string, number>; hits: Hit[] };
    const ids = hits.map((h) => `${h.kind}:${h.how}:${h.id}`);
    console.log(`[not-cv report] ${JSON.stringify({ key, counts, ids })}`);
    return { ready: true, key, counts, ids };
  },
});
