"use node";
/**
 * The one read of the imported CVs through the Claude Batch API (15 Dec 2026,
 * plan docs/ops/BATCH-001-IMPORT-FIELDS-2026-12-14.md). Two steps, because a
 * batch takes minutes to hours:
 *
 *   pastWork/cvRead:submit  {"limit": 200, "every": 436}
 *       picks every Nth row of handover/batch-001/people.jsonl (spread over the
 *       sources), reads its text from cv-rawtext/batch-001/<hash>.txt and sends
 *       one request per CV. The run is kept at handover/batch-001/runs/<batchId>.json.
 *   pastWork/cvRead:collect {"batchId": "msgbatch_..."}
 *       when the batch has ended: keeps every answer at
 *       handover/batch-001/extract/<hash>.json (kept for ever: a field added later
 *       is filled from it, no second read), builds each chip card with the same
 *       code as every card, and writes a report (cost, fill rate per field, ten
 *       people side by side) to handover/batch-001/runs/<batchId>-report.json.
 *
 * Nothing in the database or the chip search is written: R2 only (add-only).
 * Key: ANTHROPIC_BATCH_KEY (its own key, so AURA's daily caps are untouched).
 * The answer lands in a public Actions log, so it carries counts only.
 */
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import { v } from "convex/values";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { internalAction } from "../_generated/server";
import { getS3Client } from "../storage/r2";
import { IMPORT_MODEL, IMPORT_SYSTEM, importUser, batchUsd, filled, detailsOf, cvAsOf, FIELDS, type Usage } from "../lib/search/importRead";
import { card } from "../lib/search/card";
import { jsonOf } from "../lib/search/profile";

const ROOT = "handover/batch-001/";
const API = "https://api.anthropic.com/v1/messages/batches";
// ponytail: one batch holds at most 2,000 CVs (request body ~100 MB); the full read is run in chunks with skip.
const MAX_PER_BATCH = 2000;

type Person = { fileHash: string; fileName?: string; sourcePath?: string; ext?: string; emails?: string[]; phones?: string[]; nics?: string[]; linkedin?: string | null; status?: string };

const headers = () => {
  const key = process.env.ANTHROPIC_BATCH_KEY;
  if (!key) throw new Error("ANTHROPIC_BATCH_KEY is not set in the Convex settings.");
  return { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" };
};

async function text(s3: ReturnType<typeof getS3Client>, key: string): Promise<string | null> {
  try {
    const r = await s3.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME!, Key: key }));
    return await r.Body!.transformToString("utf-8");
  } catch {
    return null;
  }
}
const put = (s3: ReturnType<typeof getS3Client>, key: string, body: unknown) =>
  s3.send(new PutObjectCommand({ Bucket: process.env.R2_BUCKET_NAME!, Key: key, Body: JSON.stringify(body), ContentType: "application/json" }));

/** Run `fn` over `items`, `n` at a time. */
async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

export const submit = internalAction({
  args: { limit: v.optional(v.number()), every: v.optional(v.number()), skip: v.optional(v.number()), dryRun: v.optional(v.boolean()) },
  handler: async (_ctx, args) => {
    const limit = Math.min(args.limit ?? 200, MAX_PER_BATCH);
    const every = Math.max(1, Math.floor(args.every ?? 1));
    const skip = Math.max(0, args.skip ?? 0);
    const s3 = getS3Client();

    const picked: Person[] = [];
    const res = await s3.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME!, Key: `${ROOT}people.jsonl` }));
    let n = -1;
    for await (const line of createInterface({ input: res.Body as Readable, crlfDelay: Infinity })) {
      if (!line.trim()) continue;
      n++;
      if (n < skip || (n - skip) % every) continue;
      try {
        const p = JSON.parse(line) as Person;
        if (/^[0-9a-f]{64}$/.test(p.fileHash ?? "")) picked.push(p);
      } catch { /* a broken line is skipped and counted below as rows - picked */ }
      if (picked.length >= limit) break;
    }

    const date = new Date().toISOString().slice(0, 10);
    const texts = await pool(picked, 16, (p) => text(s3, `cv-rawtext/batch-001/${p.fileHash}.txt`));
    const ready = picked.map((p, i) => ({ p, t: texts[i] })).filter((x) => x.t && x.t.trim().length >= 50);
    const result = { dryRun: args.dryRun !== false, rowsRead: n + 1, picked: picked.length, withText: ready.length, noText: picked.length - ready.length, batchId: null as string | null };
    if (result.dryRun || !ready.length) { console.log(`[cvRead submit] ${JSON.stringify(result)}`); return result; }

    const body = {
      requests: ready.map(({ p, t }) => ({
        custom_id: p.fileHash,
        params: {
          model: IMPORT_MODEL, max_tokens: 8000, thinking: { type: "disabled" },
          system: [{ type: "text", text: IMPORT_SYSTEM, cache_control: { type: "ephemeral" } }],
          messages: [{ role: "user", content: importUser(t!) }],
        },
      })),
    };
    const r = await fetch(API, { method: "POST", headers: headers(), body: JSON.stringify(body) });
    const j = (await r.json()) as { id?: string; error?: { message?: string } };
    if (!r.ok || !j.id) throw new Error(`The batch was refused (${r.status}): ${j.error?.message ?? "no answer"}`);
    result.batchId = j.id;
    await put(s3, `${ROOT}runs/${j.id}.json`, { at: new Date().toISOString(), date, model: IMPORT_MODEL, args, people: ready.map((x) => x.p) });
    console.log(`[cvRead submit] ${JSON.stringify(result)}`);
    return result;
  },
});

export const collect = internalAction({
  args: { batchId: v.string() },
  handler: async (_ctx, { batchId }) => {
    if (!/^msgbatch_[A-Za-z0-9_-]+$/.test(batchId)) throw new Error("Not a batch id.");
    const s3 = getS3Client();
    const st = (await (await fetch(`${API}/${batchId}`, { headers: headers() })).json()) as { processing_status?: string; request_counts?: Record<string, number>; results_url?: string | null };
    if (st.processing_status !== "ended" || !st.results_url) {
      const out = { batchId, status: st.processing_status ?? "unknown", counts: st.request_counts ?? null };
      console.log(`[cvRead collect] ${JSON.stringify(out)}`);
      return out;
    }
    const run = JSON.parse((await text(s3, `${ROOT}runs/${batchId}.json`)) ?? "{}") as { date?: string; people?: Person[] };
    const people = new Map((run.people ?? []).map((p) => [p.fileHash, p]));

    const usd = { total: 0 };
    const tokens = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };
    const fill = Object.fromEntries(FIELDS.map((f) => [f, 0])) as Record<string, number>;
    const noRole: Record<string, number> = {}; // titles that matched no role: the new-values list
    const samples: unknown[] = [];
    let ok = 0, failed = 0, unreadable = 0;
    const toReadAgain: string[] = []; // answers with no details part: send these again (hashes only)
    const saves: Promise<unknown>[] = [];

    const res = await fetch(st.results_url, { headers: headers() });
    const lines = (await res.text()).split("\n").filter(Boolean);
    for (const line of lines) {
      const row = JSON.parse(line) as { custom_id: string; result: { type: string; message?: { content?: { type: string; text?: string }[]; usage?: Usage } } };
      const msg = row.result.message;
      if (row.result.type !== "succeeded" || !msg) { failed++; continue; }
      const u = msg.usage ?? {};
      usd.total += batchUsd(u);
      tokens.input += u.input_tokens ?? 0; tokens.output += u.output_tokens ?? 0;
      tokens.cacheRead += u.cache_read_input_tokens ?? 0; tokens.cacheWrite += u.cache_creation_input_tokens ?? 0;
      const answer = (msg.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
      const details = detailsOf(answer);
      if (!details) { unreadable++; toReadAgain.push(row.custom_id); }
      const p = people.get(row.custom_id) ?? { fileHash: row.custom_id };
      // Years stop at the CV's own date, not the day it was read (15 Dec 2026 trial: 17.9 years
      // for a "2012 to present" job on a ~2013 CV).
      const asOf = cvAsOf(details, jsonOf<any>(answer));
      const c = card({ id: `b1:${row.custom_id}`, text: "", date: asOf?.toISOString().slice(0, 10) ?? run.date ?? "", asOf, c: { fileHash: row.custom_id, hasEmail: !!p.emails?.length || !!details?.emails?.length, hasPhone: !!p.phones?.length || !!details?.phones?.length } }, answer);
      for (const [f, yes] of Object.entries(filled(c, details))) if (yes) fill[f]++;
      if (c.gaps?.includes("role") && c.title) noRole[c.title] = (noRole[c.title] ?? 0) + 1;
      ok++;
      saves.push(put(s3, `${ROOT}extract/${row.custom_id}.json`, { fileHash: row.custom_id, model: IMPORT_MODEL, readAt: new Date().toISOString(), usage: u, answer }));
      if (samples.length < 10) samples.push({ fileHash: row.custom_id, source: p.sourcePath ?? null, fromFile: { emails: p.emails ?? [], phones: p.phones ?? [], nics: p.nics ?? [] }, details, card: c });
      if (saves.length >= 32) await Promise.all(saves.splice(0));
    }
    await Promise.all(saves);

    const per = (k: string) => (ok ? Math.round((fill[k] / ok) * 1000) / 10 : 0);
    const report = {
      batchId, model: IMPORT_MODEL, read: ok, failed, unreadable,
      usd: Math.round(usd.total * 10000) / 10000, usdPerCv: ok ? Math.round((usd.total / ok) * 1e6) / 1e6 : null,
      usdFor87448: ok ? Math.round((usd.total / ok) * 87448 * 100) / 100 : null,
      tokens, fillPercent: Object.fromEntries(FIELDS.map((f) => [f, per(f)])),
      titlesWithNoRole: Object.keys(noRole).length,
      toReadAgain: toReadAgain.length,
    };
    await put(s3, `${ROOT}runs/${batchId}-report.json`, { ...report, samples, noRole, toReadAgain });
    console.log(`[cvRead collect] ${JSON.stringify(report)}`);
    return report;
  },
});
