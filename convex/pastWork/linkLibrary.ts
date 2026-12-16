"use node";
/**
 * Links old SharePoint library CVs to the AURA person they belong to (16 Dec 2026, owner:
 * "link them"). These CVs were never read into AURA: Uzmaan's check (3,902 of them) had
 * already found the person in AURA but did not say who. Here the file's own email/phone,
 * read from its text with no AI, finds the one person holding it, and the names must
 * agree (lib/libraryLink). A link is a history cvUploads row only: their own CV, card and
 * vector are not touched. R2 is only read.
 *
 * Run through the release pipeline (run_function pastWork/linkLibrary:run):
 *   {"dryRun": true}  reads every file and counts what would link and why the rest would not.
 *   {"dryRun": false} links them. Both carry on run after run on the server, then stop.
 * The answer lands in a public Actions log, so it carries counts only; the last run's
 * counts are also kept in R2 handover/library-link/.
 */
import type { Readable } from "node:stream";
import { v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { internalAction } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { getS3Client } from "../storage/r2";
import { contactsOf } from "../lib/libraryLink";
import { extractTextFromDocx, extractTextFromPdf } from "../cvs/cvExtraction";

type Row = { key: string; sha256: string; kind: string; size: number; year: string; name: string; held: boolean };
type Page = { rows: Row[]; isDone: boolean; continueCursor: string };
type Todo = Pick<Row, "key" | "sha256" | "size" | "year" | "name">;
type Outcome = "done" | "noContact" | "notHeld" | "shared" | "nameDiffers" | "twoPeople" | "linked" | "noText" | "failed";

const runRef = makeFunctionReference<"action">("pastWork/linkLibrary:run");
const pageRef = makeFunctionReference<"query", { paginationOpts: { numItems: number; cursor: string | null }; held?: boolean }, Page>("pastWork/fingerprintsDb:page");
const oneRef = makeFunctionReference<"mutation", Todo & { emails: string[]; phones: string[]; text: string; dryRun: boolean }, Outcome>("pastWork/linkLibraryDb:one");
const RUN_BUDGET_MS = 4 * 60_000;
const AT_ONCE = 6;

export const run = internalAction({
  args: {
    dryRun: v.optional(v.boolean()),
    todo: v.optional(v.id("_storage")),
    at: v.optional(v.number()),
    counts: v.optional(v.any()),
  },
  handler: async (ctx, args) => {
    const dryRun = args.dryRun !== false;
    let todoId = args.todo;
    let todo: Todo[];
    if (!todoId) {
      // Every CV whose fingerprint no AURA person holds, once each.
      const seen = new Set<string>();
      todo = [];
      let cursor: string | null = null;
      do {
        const p: Page = await ctx.runQuery(pageRef, { paginationOpts: { numItems: 500, cursor }, held: true });
        for (const r of p.rows) {
          if (r.kind !== "cv" || r.held || seen.has(r.sha256)) continue;
          seen.add(r.sha256);
          todo.push({ key: r.key, sha256: r.sha256, size: r.size, year: r.year, name: r.name });
        }
        cursor = p.isDone ? null : p.continueCursor;
      } while (cursor);
      console.log(`[library link] ${JSON.stringify({ dryRun, toDo: todo.length })}`);
      if (!todo.length) return { dryRun, toDo: 0 };
      todoId = await ctx.storage.store(new Blob([JSON.stringify(todo)], { type: "application/json" }));
    } else {
      todo = JSON.parse(await (await ctx.storage.get(todoId))!.text());
    }

    const bucket = process.env.R2_BUCKET_NAME!;
    const s3 = getS3Client();
    const counts: Record<string, number> = { ...(args.counts ?? {}) };
    const textOf = async (t: Todo): Promise<string> => {
      const res = await s3.send(new GetObjectCommand({ Bucket: bucket, Key: t.key }));
      const parts: Buffer[] = [];
      for await (const c of res.Body as Readable) parts.push(c as Buffer);
      const b = Buffer.concat(parts);
      const buf = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
      // Old .doc, pictures and scans have no text to read here: counted, left for later.
      if (/\.pdf$/i.test(t.name)) return extractTextFromPdf(buf);
      if (/\.docx$/i.test(t.name)) return extractTextFromDocx(buf);
      return "";
    };
    const linkOne = async (t: Todo): Promise<Outcome> => {
      try {
        const text = (await textOf(t)) ?? "";
        if (text.trim().length < 30) return "noText";
        const { emails, phones } = contactsOf(text);
        return await ctx.runMutation(oneRef, { ...t, emails, phones, text: text.slice(0, 20_000), dryRun });
      } catch {
        // Counted, not logged: the error can carry a file name.
        return "failed";
      }
    };

    const started = Date.now();
    let at = args.at ?? 0;
    while (at < todo.length && Date.now() - started < RUN_BUDGET_MS) {
      const batch = todo.slice(at, at + AT_ONCE);
      for (const o of await Promise.all(batch.map(linkOne))) counts[o] = (counts[o] ?? 0) + 1;
      at += batch.length;
    }
    const left = todo.length - at;
    if (left) await ctx.scheduler.runAfter(1000, runRef, { dryRun, todo: todoId, at, counts });
    const result = { dryRun, toDo: todo.length, checked: at, left, counts };
    if (!left) {
      await ctx.storage.delete(todoId as Id<"_storage">);
      // The last run's counts, kept privately in R2 (handover/library-link/), read from the server.
      await s3.send(new PutObjectCommand({ Bucket: bucket, Key: `handover/library-link/${dryRun ? "dry" : "real"}-${Date.now()}.json`, Body: JSON.stringify(result), ContentType: "application/json" }));
    }
    console.log(`[library link] ${JSON.stringify(result)}`);
    return result;
  },
});
