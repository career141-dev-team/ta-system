"use node";
/**
 * Read-only check (17 Dec 2026, owner: "Run the check"): which people the SharePoint
 * import (batch-001) made from a file that is not a CV - a client agreement or a job
 * description (lib/notCv). Found because a John Keells agreement showed as a person's CV.
 *
 * Run through the release pipeline: run_function pastWork/notCvCheck:run (no args).
 * It changes nothing in AURA. It reads each import-made person's CV text from R2, carries
 * itself on run after run, and at the end writes the list (names, titles) privately to R2
 * handover/not-cv-check/<time>.json. The Actions log is public, so it gets counts only.
 */
import { v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { internalAction } from "../_generated/server";
import { getS3Client } from "../storage/r2";
import { notCvKind } from "../lib/notCv";

type Row = { id: string; name: string; title: string; company: string; key: string };
type Page = { rows: Row[]; isDone: boolean; continueCursor: string };
type Hit = Omit<Row, "key"> & { kind: string };

const runRef = makeFunctionReference<"action">("pastWork/notCvCheck:run");
const pageRef = makeFunctionReference<"query", { cursor: string | null; numItems: number }, Page>("pastWork/notCvCheckDb:page");
const RUN_BUDGET_MS = 4 * 60_000;
const AT_ONCE = 16;

export const run = internalAction({
  args: {
    cursor: v.optional(v.union(v.string(), v.null())),
    counts: v.optional(v.any()),
    hits: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    const s3 = getS3Client();
    const bucket = process.env.R2_BUCKET_NAME!;
    const counts: Record<string, number> = { checked: 0, agreement: 0, jobDescription: 0, noText: 0, ...(args.counts ?? {}) };
    const hits: Hit[] = args.hits ?? [];
    const textOf = async (key: string) => {
      try {
        const r = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: key }));
        return await r.Body!.transformToString("utf-8");
      } catch {
        return null;
      }
    };

    let cursor: string | null = args.cursor ?? null;
    let done = false;
    const started = Date.now();
    while (!done && Date.now() - started < RUN_BUDGET_MS) {
      const p = await ctx.runQuery(pageRef, { cursor, numItems: 200 });
      for (let i = 0; i < p.rows.length; i += AT_ONCE) {
        const batch = p.rows.slice(i, i + AT_ONCE);
        const texts = await Promise.all(batch.map((r) => textOf(r.key)));
        batch.forEach((r, j) => {
          counts.checked++;
          if (!texts[j]) return void counts.noText++;
          const kind = notCvKind(texts[j]);
          if (!kind) return;
          counts[kind]++;
          hits.push({ id: r.id, name: r.name, title: r.title, company: r.company, kind });
        });
      }
      done = p.isDone;
      cursor = p.continueCursor;
    }
    if (!done) {
      await ctx.scheduler.runAfter(1000, runRef, { cursor, counts, hits });
    } else {
      await s3.send(new PutObjectCommand({
        Bucket: bucket, Key: `handover/not-cv-check/${Date.now()}.json`,
        Body: JSON.stringify({ counts, hits }), ContentType: "application/json",
      }));
    }
    // Counts and record ids only (an id says nothing on its own): names stay in the private R2 report.
    console.log(`[not-cv check] ${JSON.stringify({ done, counts, ...(done ? { ids: hits.map((h) => `${h.kind}:${h.id}`) } : {}) })}`);
    return { done, counts };
  },
});
