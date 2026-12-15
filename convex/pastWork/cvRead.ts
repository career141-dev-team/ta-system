"use node";
/**
 * The one read of the imported CVs through the Claude Batch API (15 Dec 2026,
 * plan docs/ops/BATCH-001-IMPORT-FIELDS-2026-12-14.md). R2 only: nothing in the
 * database or the chip search is written (add-only files under handover/batch-001/).
 *
 *   pastWork/cvRead:submit  {"limit": 200, "every": 436}   one batch (a trial)
 *   pastWork/cvRead:collect {"batchId": "msgbatch_..."}    collect that batch
 *   pastWork/cvRead:readAll {"capUsd": 55}                 EVERY CV, one start (owner 15 Dec)
 *   pastWork/cvRead:readAll {"stop": true}                 stop sending; batches already sent are still collected
 *   pastWork/cvRead:readAll {}                             dry run: where it stands
 *
 * For every CV read, collect keeps:
 *   extract/<hash>.json  Claude's whole answer (for ever: a field added later needs no second read)
 *   ready/<hash>.json    the chip card, the details, the CV's date and the search vector
 *                        (the save-into-AURA step only copies these in: no AI there)
 * and a report per batch at runs/<batchId>-report.json. readAll keeps its progress in
 * readAll.json and stops sending when the money spent + sent-but-not-collected would pass
 * capUsd, or when a batch costs more per CV than PER_CV_STOP.
 * Key: ANTHROPIC_BATCH_KEY. The answer lands in a public Actions log, so it carries counts only.
 */
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import { v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { DeleteObjectCommand, GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { internalAction } from "../_generated/server";
import { getS3Client } from "../storage/r2";
import { IMPORT_MODEL, IMPORT_SYSTEM, importUser, batchUsd, filled, detailsOf, cvAsOf, committedUsd, mayAddBatch, FIELDS, PER_CV_TRIAL, PER_CV_STOP, type Usage } from "../lib/search/importRead";
import { card } from "../lib/search/card";
import { jsonOf } from "../lib/search/profile";
import { embedText } from "../matching/agent2";

const ROOT = "handover/batch-001/";
const API = "https://api.anthropic.com/v1/messages/batches";
// One batch holds at most 2,000 CVs (request body ~100 MB).
const MAX_PER_BATCH = 2000;
// readAll: at most this many batches sent and not yet collected, and lines handled per step.
const IN_FLIGHT = 3, LINES_PER_STEP = 400;

type S3 = ReturnType<typeof getS3Client>;
type Person = { fileHash: string; fileName?: string; sourcePath?: string; ext?: string; emails?: string[]; phones?: string[]; nics?: string[]; linkedin?: string | null; status?: string };

const headers = () => {
  const key = process.env.ANTHROPIC_BATCH_KEY;
  if (!key) throw new Error("ANTHROPIC_BATCH_KEY is not set in the Convex settings.");
  return { "x-api-key": key, "anthropic-version": "2023-06-01", "content-type": "application/json" };
};

async function text(s3: S3, key: string): Promise<string | null> {
  try {
    const r = await s3.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME!, Key: key }));
    return await r.Body!.transformToString("utf-8");
  } catch {
    return null;
  }
}
const put = (s3: S3, key: string, body: unknown) =>
  s3.send(new PutObjectCommand({ Bucket: process.env.R2_BUCKET_NAME!, Key: key, Body: JSON.stringify(body), ContentType: "application/json" }));

/** Run `fn` over `items`, `n` at a time. */
async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

// ── Send one batch ────────────────────────────────────────────────────────────

type Sent = { rowsRead: number; picked: number; withText: number; noText: number; batchId: string | null; endOfList: boolean };

async function sendBatch(s3: S3, o: { limit: number; every: number; skip: number; dryRun: boolean; args: unknown }): Promise<Sent> {
  const picked: Person[] = [];
  const res = await s3.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME!, Key: `${ROOT}people.jsonl` }));
  let n = -1, endOfList = true;
  for await (const line of createInterface({ input: res.Body as Readable, crlfDelay: Infinity })) {
    if (!line.trim()) continue;
    n++;
    if (n < o.skip || (n - o.skip) % o.every) continue;
    try {
      const p = JSON.parse(line) as Person;
      if (/^[0-9a-f]{64}$/.test(p.fileHash ?? "")) picked.push(p);
    } catch { /* a broken line is skipped and counted as rows - picked */ }
    if (picked.length >= o.limit) { endOfList = false; break; }
  }
  (res.Body as Readable).destroy?.();

  const date = new Date().toISOString().slice(0, 10);
  const texts = await pool(picked, 16, (p) => text(s3, `cv-rawtext/batch-001/${p.fileHash}.txt`));
  const ready = picked.map((p, i) => ({ p, t: texts[i] })).filter((x) => x.t && x.t.trim().length >= 50);
  const out: Sent = { rowsRead: n + 1, picked: picked.length, withText: ready.length, noText: picked.length - ready.length, batchId: null, endOfList };
  if (o.dryRun || !ready.length) return out;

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
  out.batchId = j.id;
  await put(s3, `${ROOT}runs/${j.id}.json`, { at: new Date().toISOString(), date, model: IMPORT_MODEL, args: o.args, people: ready.map((x) => x.p) });
  return out;
}

export const submit = internalAction({
  args: { limit: v.optional(v.number()), every: v.optional(v.number()), skip: v.optional(v.number()), dryRun: v.optional(v.boolean()) },
  handler: async (_ctx, args) => {
    const s = await sendBatch(getS3Client(), {
      limit: Math.min(args.limit ?? 200, MAX_PER_BATCH), every: Math.max(1, Math.floor(args.every ?? 1)),
      skip: Math.max(0, args.skip ?? 0), dryRun: args.dryRun !== false, args,
    });
    const result = { dryRun: args.dryRun !== false, ...s };
    console.log(`[cvRead submit] ${JSON.stringify(result)}`);
    return result;
  },
});

// ── Collect: answers -> extract/, card + details + vector -> ready/ ──────────────

type Tally = {
  read: number; failed: number; unreadable: number; usd: number; vectors: number; noVector: number;
  tokens: { input: number; output: number; cacheRead: number; cacheWrite: number };
  fill: Record<string, number>; noRole: Record<string, number>; toReadAgain: string[]; noVectorHashes: string[]; samples: unknown[];
};
const newTally = (): Tally => ({
  read: 0, failed: 0, unreadable: 0, usd: 0, vectors: 0, noVector: 0,
  tokens: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
  fill: Object.fromEntries(FIELDS.map((f) => [f, 0])), noRole: {}, toReadAgain: [], noVectorHashes: [], samples: [],
});
function addTally(a: Tally, b: Tally): Tally {
  a.read += b.read; a.failed += b.failed; a.unreadable += b.unreadable; a.usd += b.usd; a.vectors += b.vectors; a.noVector += b.noVector;
  for (const k of Object.keys(a.tokens) as (keyof Tally["tokens"])[]) a.tokens[k] += b.tokens[k];
  for (const [k, n] of Object.entries(b.fill)) a.fill[k] = (a.fill[k] ?? 0) + n;
  for (const [k, n] of Object.entries(b.noRole)) a.noRole[k] = (a.noRole[k] ?? 0) + n;
  a.toReadAgain.push(...b.toReadAgain); a.noVectorHashes.push(...b.noVectorHashes);
  for (const s of b.samples) if (a.samples.length < 10) a.samples.push(s);
  return a;
}

type Row = { custom_id: string; result: { type: string; message?: { content?: { type: string; text?: string }[]; usage?: Usage } } };

/** One answer line: keep it, build the card, make the vector. Never throws for one CV. */
async function oneLine(s3: S3, row: Row, people: Map<string, Person>, runDate: string, t: Tally) {
  const msg = row.result.message;
  if (row.result.type !== "succeeded" || !msg) { t.failed++; t.toReadAgain.push(row.custom_id); return; }
  const h = row.custom_id;
  const u = msg.usage ?? {};
  t.usd += batchUsd(u);
  t.tokens.input += u.input_tokens ?? 0; t.tokens.output += u.output_tokens ?? 0;
  t.tokens.cacheRead += u.cache_read_input_tokens ?? 0; t.tokens.cacheWrite += u.cache_creation_input_tokens ?? 0;
  const answer = (msg.content ?? []).filter((c) => c.type === "text").map((c) => c.text ?? "").join("");
  const details = detailsOf(answer);
  if (!details) { t.unreadable++; t.toReadAgain.push(h); }
  const p = people.get(h) ?? { fileHash: h };
  // Years stop at the CV's own date, not the day it was read (15 Dec 2026 trial).
  const asOf = cvAsOf(details, jsonOf<any>(answer));
  const c = card({ id: `b1:${h}`, text: "", date: asOf?.toISOString().slice(0, 10) ?? runDate, asOf, c: { fileHash: h, hasEmail: !!p.emails?.length || !!details?.emails?.length, hasPhone: !!p.phones?.length || !!details?.phones?.length } }, answer);
  for (const [f, yes] of Object.entries(filled(c, details))) if (yes) t.fill[f]++;
  if (c.gaps?.includes("role") && c.title) t.noRole[c.title] = (t.noRole[c.title] ?? 0) + 1;
  t.read++;
  await put(s3, `${ROOT}extract/${h}.json`, { fileHash: h, model: IMPORT_MODEL, readAt: new Date().toISOString(), usage: u, answer });

  // The same vector a new CV gets (matching/agent2 generateAndStoreEmbedding: first 15,000 chars).
  // A cover letter or certificate (isCv false) gets none: it is not imported.
  let vector: number[] | null = null, vectorModel: string | null = null;
  if (details?.isCv !== false) {
    const cv = await text(s3, `cv-rawtext/batch-001/${h}.txt`);
    try {
      if (cv?.trim()) { const e = await embedText(cv.slice(0, 15000), "passage"); vector = e.embedding; vectorModel = e.usage.model; }
    } catch { /* counted below; the save step makes it later */ }
    if (vector) t.vectors++; else { t.noVector++; t.noVectorHashes.push(h); }
  }
  await put(s3, `${ROOT}ready/${h}.json`, { fileHash: h, builtAt: new Date().toISOString(), cvDate: asOf?.toISOString().slice(0, 10) ?? null, from: { emails: p.emails ?? [], phones: p.phones ?? [], nics: p.nics ?? [], linkedin: p.linkedin ?? null, sourcePath: p.sourcePath ?? null }, details, card: c, vectorModel, vector });
  if (t.samples.length < 10) t.samples.push({ fileHash: h, source: p.sourcePath ?? null, details, card: c });
}

/** Lines [from, from+count) of an ended batch. Returns the lines' tally and the total line count. */
async function collectLines(s3: S3, batchId: string, resultsUrl: string, from: number, count: number): Promise<{ t: Tally; total: number }> {
  const run = JSON.parse((await text(s3, `${ROOT}runs/${batchId}.json`)) ?? "{}") as { date?: string; people?: Person[] };
  const people = new Map((run.people ?? []).map((p) => [p.fileHash, p]));
  // Sorted, so every step sees the lines in the same order and none is done twice or missed.
  const lines = (await (await fetch(resultsUrl, { headers: headers() })).text()).split("\n").filter(Boolean).sort();
  const t = newTally();
  await pool(lines.slice(from, from + count), 12, (line) => oneLine(s3, JSON.parse(line) as Row, people, run.date ?? "", t));
  return { t, total: lines.length };
}

async function batchStatus(batchId: string) {
  return (await (await fetch(`${API}/${batchId}`, { headers: headers() })).json()) as { processing_status?: string; request_counts?: Record<string, number>; results_url?: string | null };
}

function reportOf(batchId: string | null, t: Tally) {
  const per = (k: string) => (t.read ? Math.round((t.fill[k] / t.read) * 1000) / 10 : 0);
  return {
    batchId, model: IMPORT_MODEL, read: t.read, failed: t.failed, unreadable: t.unreadable,
    usd: Math.round(t.usd * 10000) / 10000, usdPerCv: t.read ? Math.round((t.usd / t.read) * 1e6) / 1e6 : null,
    usdFor87448: t.read ? Math.round((t.usd / t.read) * 87448 * 100) / 100 : null,
    tokens: t.tokens, fillPercent: Object.fromEntries(FIELDS.map((f) => [f, per(f)])),
    titlesWithNoRole: Object.keys(t.noRole).length, toReadAgain: t.toReadAgain.length, vectors: t.vectors, noVector: t.noVector,
  };
}

export const collect = internalAction({
  args: { batchId: v.string() },
  handler: async (_ctx, { batchId }) => {
    if (!/^msgbatch_[A-Za-z0-9_-]+$/.test(batchId)) throw new Error("Not a batch id.");
    const s3 = getS3Client();
    const st = await batchStatus(batchId);
    if (st.processing_status !== "ended" || !st.results_url) {
      const out = { batchId, status: st.processing_status ?? "unknown", counts: st.request_counts ?? null };
      console.log(`[cvRead collect] ${JSON.stringify(out)}`);
      return out;
    }
    const { t } = await collectLines(s3, batchId, st.results_url, 0, MAX_PER_BATCH);
    const report = reportOf(batchId, t);
    await put(s3, `${ROOT}runs/${batchId}-report.json`, { ...report, samples: t.samples, noRole: t.noRole, toReadAgain: t.toReadAgain, noVector: t.noVectorHashes });
    console.log(`[cvRead collect] ${JSON.stringify(report)}`);
    return report;
  },
});

// ── readAll: every CV, one start, a money cap ───────────────────────────────────

type Batch = { id: string; skip: number; cvs: number; line: number; total: number | null; usd: number; done: boolean };
type State = {
  runId: string; startedAt: string; capUsd: number; next: number; endOfList: boolean; stopReason: string | null;
  batches: Batch[]; total: Tally; finishedAt: string | null; errors: number; lastStepAt: number;
};
const STATE = `${ROOT}readAll.json`, STOP = `${ROOT}readAll-stop.json`;
const readAllRef = makeFunctionReference<"action", { runId?: string; capUsd?: number; stop?: boolean; dryRun?: boolean; safety?: boolean }, unknown>("pastWork/cvRead:readAll");
// A step that dies (time limit, server restart) leaves no next step: a safety call 15 minutes on
// restarts the chain when no step has saved for 12 minutes (the SharePoint copy lesson, 7 Dec).
const SAFETY_MS = 15 * 60_000, DEAD_MS = 12 * 60_000;

const summary = (s: State) => ({
  runId: s.runId, capUsd: s.capUsd, spentUsd: Math.round(s.total.usd * 100) / 100, committedUsd: Math.round(committedUsd(s) * 100) / 100,
  batchesSent: s.batches.length, batchesDone: s.batches.filter((b) => b.done).length, nextRow: s.next, endOfList: s.endOfList,
  stopReason: s.stopReason, finishedAt: s.finishedAt, ...reportOf(null, s.total),
});

export const readAll = internalAction({
  args: { runId: v.optional(v.string()), capUsd: v.optional(v.number()), stop: v.optional(v.boolean()), dryRun: v.optional(v.boolean()), safety: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const s3 = getS3Client();
    const saved = JSON.parse((await text(s3, STATE)) ?? "null") as State | null;
    const running = saved && !saved.finishedAt;

    if (args.stop) {
      await put(s3, STOP, { at: new Date().toISOString() });
      console.log(`[cvRead readAll] stop asked: no new batches; batches already sent are still collected`);
      return { stop: true, running: !!running };
    }
    // A start: {capUsd}. Anything else without runId is a dry run (where it stands).
    if (!args.runId) {
      if (args.capUsd == null || args.dryRun) {
        const out = saved ? summary(saved) : { notStarted: true, estimateUsdFor87448: Math.round(PER_CV_TRIAL * 87448 * 100) / 100 };
        console.log(`[cvRead readAll] ${JSON.stringify(out)}`);
        return out;
      }
      if (running) throw new Error(`A read of every CV is already running (${saved!.runId}). Stop it first or let it finish.`);
      if (!(args.capUsd > 0 && args.capUsd <= 100)) throw new Error("capUsd must be between 0 and 100.");
      await s3.send(new DeleteObjectCommand({ Bucket: process.env.R2_BUCKET_NAME!, Key: STOP }));
      const s: State = { runId: `r${Date.now()}`, startedAt: new Date().toISOString(), capUsd: args.capUsd, next: 0, endOfList: false, stopReason: null, batches: [], total: newTally(), finishedAt: null, errors: 0, lastStepAt: Date.now() };
      await put(s3, STATE, s);
      await ctx.scheduler.runAfter(0, readAllRef, { runId: s.runId });
      console.log(`[cvRead readAll] started ${s.runId}, cap $${s.capUsd}`);
      return { started: s.runId, capUsd: s.capUsd };
    }

    // One step of a running read. A step from an older run does nothing.
    const s = saved;
    if (!s || s.runId !== args.runId || s.finishedAt) return { ignored: true };
    if (args.safety && Date.now() - (s.lastStepAt ?? 0) < DEAD_MS) return { alive: true };
    await ctx.scheduler.runAfter(SAFETY_MS, readAllRef, { runId: s.runId, safety: true });
    if (!s.stopReason && (await text(s3, STOP))) s.stopReason = "stopped by hand";
    let open: Batch | undefined;
    try {

    // 1. Collect part of the oldest batch that has ended.
    open = s.batches.find((b) => !b.done);
    if (open) {
      const st = await batchStatus(open.id);
      if (st.processing_status === "ended" && st.results_url) {
        const { t, total } = await collectLines(s3, open.id, st.results_url, open.line, LINES_PER_STEP);
        open.total = total; open.line = Math.min(open.line + LINES_PER_STEP, total); open.usd += t.usd;
        addTally(s.total, t);
        if (open.line >= total) {
          open.done = true;
          const perCv = open.cvs ? open.usd / open.cvs : 0;
          if (perCv > PER_CV_STOP && !s.stopReason) s.stopReason = `batch ${open.id} cost $${perCv.toFixed(6)} a CV, over $${PER_CV_STOP}`;
        }
      }
    }
    // 2. Send one more batch while under the cap.
    const inFlight = s.batches.filter((b) => !b.done).length;
    if (!s.stopReason && !s.endOfList && inFlight < IN_FLIGHT) {
      if (!mayAddBatch(s, MAX_PER_BATCH)) s.stopReason = `the $${s.capUsd} cap would be passed`;
      else {
        const sent = await sendBatch(s3, { limit: MAX_PER_BATCH, every: 1, skip: s.next, dryRun: false, args: { readAll: s.runId, skip: s.next } });
        if (sent.batchId) s.batches.push({ id: sent.batchId, skip: s.next, cvs: sent.withText, line: 0, total: null, usd: 0, done: false });
        s.next += sent.picked; s.endOfList = sent.endOfList || sent.picked === 0;
      }
    }
    s.errors = 0;
    } catch (e) {
      // One failed step (Claude or R2 busy) is tried again; 20 in a row stops sending.
      s.errors = (s.errors ?? 0) + 1;
      console.log(`[cvRead readAll] step failed (${s.errors} in a row): ${String((e as Error)?.message ?? e).slice(0, 200)}`);
      if (s.errors >= 20 && !s.stopReason) s.stopReason = "20 steps in a row failed";
    }
    // 3. Done when nothing is waiting and nothing more will be sent.
    const waiting = s.batches.some((b) => !b.done);
    if (!waiting && (s.stopReason || s.endOfList)) {
      s.finishedAt = new Date().toISOString();
      await put(s3, `${ROOT}runs/${s.runId}-report.json`, { ...summary(s), samples: s.total.samples, noRole: s.total.noRole, toReadAgain: s.total.toReadAgain, noVector: s.total.noVectorHashes });
    }
    s.lastStepAt = Date.now();
    await put(s3, STATE, s);
    console.log(`[cvRead readAll] ${JSON.stringify({ batchesSent: s.batches.length, done: s.batches.filter((b) => b.done).length, read: s.total.read, spentUsd: Math.round(s.total.usd * 100) / 100, stopReason: s.stopReason, finished: !!s.finishedAt })}`);
    // Collecting goes on at once; waiting for Claude is checked every 2 minutes.
    if (!s.finishedAt) await ctx.scheduler.runAfter(s.errors ? 300_000 : open && !open.done && open.line > 0 ? 1000 : 120_000, readAllRef, { runId: s.runId });
    return summary(s);
  },
});
