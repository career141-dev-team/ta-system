"use node";
/**
 * Save the read CVs into AURA (16 Dec 2026, owner: "ok start PR 2").
 *
 * The full read (cvRead readAll, 15 Dec: 87,208 CVs, $48) left one file per CV in
 * R2 handover/batch-001/ready/<hash>.json. This copies them into AURA. No AI, no cost:
 *   - the same person already held (lib/sameCandidate: the same file, LinkedIn, or an
 *     email/phone one person holds with a name that agrees) only gets what they lack
 *     (lib/fillBlanks); their CV, vector and card stay, the new CV is filed as history
 *     (cvUploads.libraryYear, lib/libraryCv);
 *   - anyone else becomes a new candidate: details, CV file and text, work history, referees,
 *     their vector into Qdrant and their chip card into the chip search, both already made;
 *   - not a CV, no answer, details missing (to read again) or nobody to reach: skipped, counted.
 *
 * One start: save {"limit": 200} (dry run: counts only, writes nothing), then
 * save {"limit": 200, "dryRun": false} for the first 200, then save {"dryRun": false} for
 * all. It carries itself on step by step; save {"stop": true} stops it. Run again, a CV
 * already saved is passed over (cvUploads by fileHash). Counts go to the log; names only
 * into the private report in R2 (handover/batch-001/save-report-<run>.json).
 */
import { createInterface } from "node:readline";
import type { Readable } from "node:stream";
import { v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { GetObjectCommand, PutObjectCommand } from "@aws-sdk/client-s3";
import { internalAction } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import { getS3Client } from "../storage/r2";
import { recordOf, type ImportPerson, type Ready } from "../lib/search/importSave";
import { upsertCandidateVector, candidateVectorPayload, QDRANT_VECTOR_DIM } from "../lib/qdrant";

const ROOT = "handover/batch-001/";
const STATE = `${ROOT}save.json`, STOP = `${ROOT}save-stop.json`;
const PER_STEP = 200, POOL = 8;
const SAFETY_MS = 15 * 60_000, DEAD_MS = 12 * 60_000;

type S3 = ReturnType<typeof getS3Client>;
type Kind = "new" | "held" | "done";
type Counts = Record<string, number>;
type State = {
  runId: string; dryRun: boolean; limit: number | null; next: number; seen: number; startedAt: string;
  counts: Counts; samples: unknown[]; errors: number; lastStepAt: number; finishedAt: string | null; stopReason: string | null;
};

const saveRef = makeFunctionReference<"action", { runId?: string; limit?: number; dryRun?: boolean; stop?: boolean; safety?: boolean }, unknown>("pastWork/cvSave:save");
const oneRef = makeFunctionReference<"mutation", { fields: any; jobHistory: any; upload: any; dryRun: boolean }, { kind: Kind; id: Id<"candidates"> | null; again?: boolean; fixed?: boolean }>("pastWork/cvSaveDb:one");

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

async function pool<T, R>(items: T[], n: number, fn: (x: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; out[k] = await fn(items[k]); } }));
  return out;
}

/** The next people in the list, from row `from`. */
async function peopleFrom(s3: S3, from: number, count: number): Promise<{ people: ImportPerson[]; end: boolean }> {
  const res = await s3.send(new GetObjectCommand({ Bucket: process.env.R2_BUCKET_NAME!, Key: `${ROOT}people.jsonl` }));
  const people: ImportPerson[] = [];
  let n = -1, end = true;
  for await (const line of createInterface({ input: res.Body as Readable, crlfDelay: Infinity })) {
    if (!line.trim()) continue;
    n++;
    if (n < from) continue;
    if (people.length >= count) { end = false; break; }
    try { people.push(JSON.parse(line)); } catch { people.push({ fileHash: "" }); }
  }
  (res.Body as Readable).destroy?.();
  return { people, end };
}

/** The chip card already built at the read, into the chip search (services/chip-search POST /cards with `card`: no AI). */
async function sendCard(id: string, r: Ready, cvText: string, fields: Record<string, unknown>): Promise<boolean> {
  const secret = (process.env.C141_CHIP_CARD_SECRET ?? "").trim();
  if (secret.length < 16 || !r.card) return false;
  const url = (process.env.C141_CHIP_SEARCH_URL || "http://chip-search:3311/search").replace(/\/search$/, "/cards");
  const record = {
    fullName: fields.fullName, currentJobTitle: fields.currentJobTitle, currentEmployer: fields.currentEmployer, location: fields.location,
    skills: fields.skills, totalExperienceYears: fields.totalExperienceYears, rawTextKey: fields.rawTextKey,
    hasEmail: !!fields.email, hasPhone: !!fields.phone,
  };
  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { "content-type": "application/json", "x-chip-secret": secret },
      body: JSON.stringify({ id, cvText, cvDate: /^\d{4}-\d{2}(-\d{2})?$/.test(String(r.cvDate)) ? String(r.cvDate).padEnd(10, "-01").slice(0, 10) : undefined, record, card: r.card }),
      signal: AbortSignal.timeout(30_000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

const bump = (c: Counts, k: string, n = 1) => { c[k] = (c[k] ?? 0) + n; };

export const save = internalAction({
  args: { runId: v.optional(v.string()), limit: v.optional(v.number()), dryRun: v.optional(v.boolean()), stop: v.optional(v.boolean()), safety: v.optional(v.boolean()), from: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const s3 = getS3Client();
    if (args.stop) {
      await put(s3, STOP, { at: new Date().toISOString() });
      console.log(`[cvSave] stop asked`);
      return { stop: true };
    }
    let s: State | null = JSON.parse((await text(s3, STATE)) ?? "null");
    if (!args.runId) {
      if (s && !s.finishedAt && Date.now() - s.lastStepAt < DEAD_MS) return { refused: `run ${s.runId} is still going` };
      const dryRun = args.dryRun !== false;
      // A real run carries on from where the last real run ended; a dry run starts at the top.
      // `from` (16 Dec 2026): pass over rows already saved again, to fill them after a fix.
      const from = typeof args.from === "number" && args.from >= 0 ? Math.floor(args.from) : !dryRun && s && !s.dryRun ? s.next : 0;
      s = { runId: `s${Date.now()}`, dryRun, limit: args.limit ?? null, next: from, seen: 0, startedAt: new Date().toISOString(), counts: {}, samples: [], errors: 0, lastStepAt: Date.now(), finishedAt: null, stopReason: null };
      await put(s3, STATE, s);
      await s3.send(new PutObjectCommand({ Bucket: process.env.R2_BUCKET_NAME!, Key: STOP, Body: "" }));
      await ctx.scheduler.runAfter(0, saveRef, { runId: s.runId });
      console.log(`[cvSave] started ${s.runId} (${dryRun ? "dry run" : "REAL"}, from row ${from}, limit ${s.limit ?? "all"})`);
      return { started: s.runId, dryRun, from };
    }
    if (!s || s.runId !== args.runId || s.finishedAt) return { gone: true };
    if (args.safety && Date.now() - s.lastStepAt < DEAD_MS) return { alive: true };
    await ctx.scheduler.runAfter(SAFETY_MS, saveRef, { runId: s.runId, safety: true });
    if (!s.stopReason && ((await text(s3, STOP)) ?? "").trim()) s.stopReason = "stopped by hand";

    let end = false;
    if (!s.stopReason) {
      try {
        const take = s.limit != null ? Math.min(PER_STEP, s.limit - s.seen) : PER_STEP;
        const got = take > 0 ? await peopleFrom(s3, s.next, take) : { people: [], end: true };
        end = got.end || (s.limit != null && s.seen + got.people.length >= s.limit);
        const c = s.counts, samples = s.samples;
        await pool(got.people, POOL, async (p) => {
          if (!/^[0-9a-f]{64}$/.test(p.fileHash)) return bump(c, "badRow");
          const ready = JSON.parse((await text(s3, `${ROOT}ready/${p.fileHash}.json`)) ?? "null") as Ready | null;
          const rec = recordOf(p, ready);
          if ("skip" in rec) return bump(c, rec.skip);
          const r = await ctx.runMutation(oneRef, { fields: rec.fields, jobHistory: rec.jobHistory, upload: rec.upload, dryRun: s!.dryRun });
          bump(c, r.kind);
          if (r.fixed) bump(c, "fixed");
          if (samples.length < 30 && r.kind !== "done") samples.push({ kind: r.kind, name: rec.fields.fullName ?? null, title: rec.fields.currentJobTitle ?? null, years: rec.fields.totalExperienceYears ?? null, place: rec.fields.location ?? null, skills: (rec.fields.skills as string[] | undefined)?.length ?? 0, referees: rec.referees.length });
          if (s!.dryRun || !r.id) return;
          if (r.kind === "held") {
            if (rec.referees.length) await ctx.runMutation(internal.candidates.referees.saveExtractedReferees, { candidateId: r.id, referees: rec.referees, onlyIfNone: true });
            return;
          }
          if (r.kind === "done" && !r.again) return;
          // A new person (or one whose vector and card did not land last time): referees, vector, card.
          if (r.kind === "new" && rec.referees.length) await ctx.runMutation(internal.candidates.referees.saveExtractedReferees, { candidateId: r.id, referees: rec.referees });
          if (ready!.vector?.length === QDRANT_VECTOR_DIM) {
            const ok = await upsertCandidateVector({ candidateId: r.id, vector: ready!.vector, payload: { ...candidateVectorPayload({ ...rec.fields, _id: r.id }), candidateId: r.id } });
            if (ok) { await ctx.runMutation(internal.matching.queries.markCandidateHasEmbedding, { candidateId: r.id }); bump(c, "vectors"); } else bump(c, "vectorFailed");
          } else bump(c, "noVector");
          const cvText = (await text(s3, String(rec.fields.rawTextKey))) ?? "";
          bump(c, (await sendCard(r.id, ready!, cvText, rec.fields)) ? "cards" : "cardFailed");
        });
        s.next += got.people.length;
        s.seen += got.people.length;
        s.errors = 0;
      } catch (e) {
        s.errors++;
        console.log(`[cvSave] step failed (${s.errors} in a row): ${String((e as Error)?.message ?? e).slice(0, 200)}`);
        if (s.errors >= 20) s.stopReason = "20 steps in a row failed";
      }
    }
    s.lastStepAt = Date.now();
    if (end || s.stopReason) {
      s.finishedAt = new Date().toISOString();
      await put(s3, `${ROOT}save-report-${s.runId}.json`, s);
    }
    await put(s3, STATE, s);
    console.log(`[cvSave] ${JSON.stringify({ run: s.runId, dryRun: s.dryRun, rows: s.next, ...s.counts, stopReason: s.stopReason, finished: !!s.finishedAt })}`);
    if (!s.finishedAt) await ctx.scheduler.runAfter(s.errors ? 60_000 : 500, saveRef, { runId: s.runId });
    return { run: s.runId, rows: s.next, counts: s.counts, finished: !!s.finishedAt };
  },
});
