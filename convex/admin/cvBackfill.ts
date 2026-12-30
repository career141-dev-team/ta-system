/**
 * Three CV backfill jobs (owner 1 Dec 2026, "Jobs 1, 2 and 4: yes"), each run through the release
 * pipeline (run_function admin/cvBackfill:<job>, run_args {"dryRun": true} first). The dry runs
 * only read and print counts - never a name, email or phone (the Actions log is public).
 *
 *  vectors  - ~31,300 people whose CV has no meaning vector, so reverse match by meaning cannot see
 *             them. Each goes through the same step a new CV takes (matching/agent2
 *             generateAndStoreEmbedding: CV text -> embedding -> Qdrant + hasEmbedding). ~$2.
 *  details  - ~15,400 people from the Aug-Sep bulk import whose CV WAS read but whose record never got
 *             a name, email or phone. Email and phone come from the CV text by code; name, title,
 *             company and town from DeepSeek on the CV's first 4,000 characters. Only empty fields
 *             are filled; an email or phone another record already holds is left out (a duplicate
 *             person, counted). ~$3.
 *  retry    - CV uploads that failed (not the 1,222 whose file is gone) or sat waiting over a day,
 *             read again by the normal reader through its queue. The 15,040 "needs review" scanned
 *             CVs are NOT touched here (that is job 3, not yet approved).
 *
 * Each real run works in pages and schedules its next page itself, so one call starts it and it
 * finishes on its own; progress is in the backend log ("[cvBackfill]").
 */
import { v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { internalAction, internalMutation, internalQuery } from "../_generated/server";
import { internal } from "../_generated/api";
import { DETAILS_SYSTEM, emailFrom, fillPatch, linkedinFrom, ownPart, phoneFrom, readDetails, unreachable } from "../lib/cvBackfillRules";
import { linkedinVariants, phoneKey, profileSlug } from "../lib/samePerson";

const log = (...a: unknown[]) => console.log("[cvBackfill]", ...a);

// ── 1. Meaning vectors ─────────────────────────────────────────────────────────

export const vectorPage = internalQuery({
  args: { which: v.union(v.literal("false"), v.literal("none")), cursor: v.union(v.string(), v.null()), n: v.number() },
  handler: async (ctx, { which, cursor, n }) => {
    const r = await ctx.db.query("candidateResumes")
      .withIndex("by_hasEmbedding", (q) => q.eq("hasEmbedding", which === "false" ? false : undefined))
      .paginate({ cursor, numItems: n });
    return { ids: [...new Set(r.page.map((x) => x.candidateId))], isDone: r.isDone, cursor: r.continueCursor };
  },
});
type VPage = { ids: string[]; isDone: boolean; cursor: string };
const vectorPageRef = makeFunctionReference<"query", { which: "false" | "none"; cursor: string | null; n: number }, VPage>("admin/cvBackfill:vectorPage");
const vectorsRef = makeFunctionReference<"action", { dryRun: boolean; which?: "false" | "none"; cursor?: string | null; done?: number; failed?: number }, unknown>("admin/cvBackfill:vectors");

export const vectors = internalAction({
  args: { dryRun: v.boolean(), which: v.optional(v.union(v.literal("false"), v.literal("none"))), cursor: v.optional(v.union(v.string(), v.null())), done: v.optional(v.number()), failed: v.optional(v.number()) },
  handler: async (ctx, a): Promise<unknown> => {
    if (a.dryRun) {
      const count: Record<string, number> = {};
      for (const which of ["false", "none"] as const) {
        let cursor: string | null = null, n = 0;
        for (;;) {
          const p: VPage = await ctx.runQuery(vectorPageRef, { which, cursor, n: 300 });
          n += p.ids.length;
          if (p.isDone) break;
          cursor = p.cursor;
        }
        count[which] = n;
      }
      const out = { job: "vectors", dryRun: true, peopleWithoutVector: count.false + count.none, flaggedFalse: count.false, neverFlagged: count.none, estimatedCostUsd: +(((count.false + count.none) * 2500) / 1e6 * 0.02).toFixed(2) };
      log(JSON.stringify(out));
      return out;
    }
    const which = a.which ?? "false";
    const p: VPage = await ctx.runQuery(vectorPageRef, { which, cursor: a.cursor ?? null, n: 20 });
    let done = a.done ?? 0, failed = a.failed ?? 0;
    // Eight at a time (owner 1 Dec: "raise it to 8"; was 4, ~140 a minute). The backend has 16 V8
    // action slots: this job holds 9 (8 + itself), 7 stay free for live work.
    for (let i = 0; i < p.ids.length; i += 8) {
      const r = await Promise.allSettled(p.ids.slice(i, i + 8).map((candidateId) =>
        ctx.runAction(internal.matching.agent2.generateAndStoreEmbedding, { candidateId: candidateId as any })));
      for (const x of r) x.status === "fulfilled" ? done++ : failed++;
    }
    if (done % 500 < 20) log(`vectors: ${done} made, ${failed} failed (${which})`);
    // Both lists are walked by cursor (a row that gets its vector leaves the index; the cursor carries
    // on past it). A CV with no text is skipped, never retried forever.
    if (!p.isDone && p.ids.length) await ctx.scheduler.runAfter(500, vectorsRef, { dryRun: false, which, cursor: p.cursor, done, failed });
    else if (which === "false") await ctx.scheduler.runAfter(500, vectorsRef, { dryRun: false, which: "none", cursor: null, done, failed });
    else log(`vectors finished: ${done} made, ${failed} failed`);
    return { done, failed };
  },
});

// ── 2. Fill name, email, phone, title, company, town from the CV text ─────────────────────────────

export const detailsPage = internalQuery({
  args: { cursor: v.union(v.string(), v.null()), n: v.number() },
  handler: async (ctx, { cursor, n }) => {
    const r = await ctx.db.query("candidates").paginate({ cursor, numItems: n });
    const people = [];
    for (const c of r.page) {
      if (c.mergedInto || !unreachable(c as any)) continue;
      const res = await ctx.db.query("candidateResumes").withIndex("by_candidateId", (q) => q.eq("candidateId", c._id)).first();
      people.push({ id: c._id as string, text: (res?.rawText ?? "").slice(0, 12000), key: res?.rawTextKey ?? null });
    }
    return { people, isDone: r.isDone, cursor: r.continueCursor };
  },
});
type DPage = { people: { id: string; text: string; key: string | null }[]; isDone: boolean; cursor: string };
const detailsPageRef = makeFunctionReference<"query", { cursor: string | null; n: number }, DPage>("admin/cvBackfill:detailsPage");
const detailsRef = makeFunctionReference<"action", { dryRun: boolean; cursor?: string | null; tally?: Record<string, number> }, unknown>("admin/cvBackfill:details");
const applyRef = makeFunctionReference<"mutation", { candidateId: string; found: any }, string>("admin/cvBackfill:apply");

/** Writes only empty fields, and never an email or phone another record holds. */
export const apply = internalMutation({
  args: { candidateId: v.string(), found: v.any() },
  handler: async (ctx, { candidateId, found }): Promise<string> => {
    const id = ctx.db.normalizeId("candidates", candidateId);
    const c = id ? await ctx.db.get(id) : null;
    if (!c || !unreachable(c as any)) return "skipped";
    const f = { ...found };
    let dup = false;
    if (f.email) {
      const o = await ctx.db.query("candidates").withIndex("by_email", (q) => q.eq("email", f.email)).first();
      if (o && o._id !== c._id) { f.email = null; dup = true; }
    }
    if (f.phone?.digits) {
      const o = await ctx.db.query("candidates").withIndex("by_phoneClean", (q) => q.eq("phoneClean", f.phone.digits)).first();
      if (o && o._id !== c._id) { f.phone = null; dup = true; }
    }
    const patch = fillPatch(c as any, f);
    if (!Object.keys(patch).length) return dup ? "duplicate" : "nothing";
    await ctx.db.patch(c._id, patch);
    return dup ? "filled_dup" : "filled";
  },
});

async function textOf(ctx: any, p: { text: string; key: string | null }): Promise<string> {
  if (p.text.trim().length >= 200) return p.text;
  if (!p.key) return p.text;
  try { return ((await ctx.runAction(internal.storage.r2.getResumeRawText, { rawTextKey: p.key })) ?? "").slice(0, 12000); } catch { return p.text; }
}

async function askDeepSeek(text: string): Promise<string | null> {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) return null;
  const r = await fetch("https://openrouter.ai/api/v1/chat/completions", {
    method: "POST",
    headers: { authorization: `Bearer ${key}`, "content-type": "application/json" },
    body: JSON.stringify({ model: "deepseek/deepseek-v4-flash", max_tokens: 200, temperature: 0, reasoning: { enabled: false }, provider: { zdr: true, data_collection: "deny" },
      messages: [{ role: "system", content: DETAILS_SYSTEM }, { role: "user", content: text.slice(0, 4000) }] }),
  });
  if (!r.ok) throw new Error(`OpenRouter ${r.status}`);
  const j = (await r.json()) as { choices?: { message?: { content?: string } }[] };
  return j.choices?.[0]?.message?.content ?? null;
}

export const details = internalAction({
  args: { dryRun: v.boolean(), cursor: v.optional(v.union(v.string(), v.null())), tally: v.optional(v.any()) },
  handler: async (ctx, a): Promise<unknown> => {
    const t: Record<string, number> = { ...(a.tally ?? {}) };
    const add = (k: string, n = 1) => { t[k] = (t[k] ?? 0) + n; };
    if (a.dryRun) {
      // Counts every unreachable person by what they have; reads Cloudflare and asks the model for a
      // sample of 20 only, to show how much would be filled. Prints counts, never values.
      let cursor: string | null = null, sampled = 0;
      for (;;) {
        const p: DPage = await ctx.runQuery(detailsPageRef, { cursor, n: 300 });
        for (const x of p.people) {
          add("unreachable");
          if (x.text.trim().length >= 200) add("textInDatabase"); else if (x.key) add("textInCloudflareOnly"); else add("noText");
          if (sampled < 20 && (x.text.trim().length >= 200 || x.key)) {
            sampled++;
            const text = await textOf(ctx, x);
            if (text.trim().length < 200) { add("sample_textTooShort_scanned"); continue; }
            if (emailFrom(text)) add("sample_email");
            if (phoneFrom(text)) add("sample_phone");
            try { const d = readDetails(await askDeepSeek(text)); if (d.fullName) add("sample_name"); if (d.currentJobTitle) add("sample_title"); if (d.location) add("sample_town"); } catch { add("sample_modelFailed"); }
          }
        }
        if (p.isDone) break;
        cursor = p.cursor;
      }
      const out = { job: "details", dryRun: true, sampled, ...t, estimatedCostUsd: +(((t.unreachable ?? 0) * (1300 * 0.09 + 120 * 0.18)) / 1e6).toFixed(2) };
      log(JSON.stringify(out));
      return out;
    }
    const p: DPage = await ctx.runQuery(detailsPageRef, { cursor: a.cursor ?? null, n: 40 });
    for (let i = 0; i < p.people.length; i += 5) {
      await Promise.all(p.people.slice(i, i + 5).map(async (x) => {
        try {
          const text = await textOf(ctx, x);
          if (text.trim().length < 200) { add("noText_scanned"); return; }
          const d = readDetails(await askDeepSeek(text));
          const r = await ctx.runMutation(applyRef, { candidateId: x.id, found: { ...d, email: emailFrom(text), phone: phoneFrom(text) } });
          add(r);
        } catch { add("failed"); }
      }));
    }
    if (!p.isDone) await ctx.scheduler.runAfter(300, detailsRef, { dryRun: false, cursor: p.cursor, tally: t });
    else log(`details finished: ${JSON.stringify(t)}`);
    if (((t.filled ?? 0) + (t.filled_dup ?? 0)) % 500 < 10) log(`details: ${JSON.stringify(t)}`);
    return t;
  },
});

// ── 4. Retry failed and stuck CV uploads ─────────────────────────────────────────────────────────

const GONE = /File URL not found/i;
const DAY = 24 * 60 * 60 * 1000;

export const retryPage = internalQuery({
  args: { status: v.string(), cursor: v.union(v.string(), v.null()), n: v.number() },
  handler: async (ctx, { status, cursor, n }) => {
    const r = await ctx.db.query("cvUploads").withIndex("by_status", (q) => q.eq("status", status)).paginate({ cursor, numItems: n });
    const now = Date.now();
    const rows = r.page
      .filter((u) => !GONE.test(u.errorMessage ?? "") && (status !== "pending" || now - u._creationTime > DAY))
      .map((u) => ({ cvUploadId: u._id as string, storageId: u.storageId ?? null, s3Key: (u as any).s3Key ?? null, storageProvider: u.storageProvider ?? null, fileName: u.fileName, fileType: u.fileType, source: u.source ?? null, uploadedBy: u.uploadedBy }));
    return { rows, skippedGone: r.page.filter((u) => GONE.test(u.errorMessage ?? "")).length, isDone: r.isDone, cursor: r.continueCursor };
  },
});
type RPage = { rows: { cvUploadId: string; storageId: string | null; s3Key: string | null; storageProvider: string | null; fileName: string; fileType: string; source: string | null; uploadedBy: string }[]; skippedGone: number; isDone: boolean; cursor: string };
const retryPageRef = makeFunctionReference<"query", { status: string; cursor: string | null; n: number }, RPage>("admin/cvBackfill:retryPage");
const retryRef = makeFunctionReference<"action", { dryRun: boolean; step?: number; cursor?: string | null; queued?: number }, unknown>("admin/cvBackfill:retry");
// Waiting ones first: a retried failure becomes "pending" again, and must not be queued twice.
const RETRY_STATUSES = ["pending", "failed", "extraction_failed_permanent"];

export const retry = internalAction({
  args: { dryRun: v.boolean(), step: v.optional(v.number()), cursor: v.optional(v.union(v.string(), v.null())), queued: v.optional(v.number()) },
  handler: async (ctx, a): Promise<unknown> => {
    if (a.dryRun) {
      const out: Record<string, number> = {};
      for (const status of RETRY_STATUSES) {
        let cursor: string | null = null;
        for (;;) {
          const p: RPage = await ctx.runQuery(retryPageRef, { status, cursor, n: 300 });
          out[`${status}_toRetry`] = (out[`${status}_toRetry`] ?? 0) + p.rows.length;
          out[`${status}_fileGone`] = (out[`${status}_fileGone`] ?? 0) + p.skippedGone;
          if (p.isDone) break;
          cursor = p.cursor;
        }
      }
      const res = { job: "retry", dryRun: true, ...out };
      log(JSON.stringify(res));
      return res;
    }
    const step = a.step ?? 0;
    if (step >= RETRY_STATUSES.length) { log(`retry finished: ${a.queued ?? 0} queued`); return { queued: a.queued ?? 0 }; }
    const p: RPage = await ctx.runQuery(retryPageRef, { status: RETRY_STATUSES[step], cursor: a.cursor ?? null, n: 25 });
    let queued = a.queued ?? 0;
    for (const [i, u] of p.rows.entries()) {
      await ctx.runMutation(internal.cvs.cvUploads.queueManualExtraction, {
        cvUploadId: u.cvUploadId as any, storageId: (u.storageId ?? undefined) as any, s3Key: u.s3Key ?? undefined, storageProvider: u.storageProvider ?? undefined,
        fileName: u.fileName, fileType: u.fileType, sourceChannel: u.source || "Retry Failed", uploadedBy: u.uploadedBy, isRetry: true, delayMs: i * 2000,
      });
      queued++;
    }
    // Walked by cursor: a queued upload leaves its status list and the cursor carries on past it.
    const next = p.rows.length && !p.isDone ? { step, cursor: p.cursor } : { step: step + 1, cursor: null };
    await ctx.scheduler.runAfter(p.rows.length * 2000 + 1000, retryRef, { dryRun: false, ...next, queued });
    return { queued };
  },
});

// ── 5. Contacts from the CV's own text ───────────────────────────────────────────────────────────
// 17 Dec 2026 (owner, Master Sheet cards: "why the LinkedIn is not there"): people whose record lacks
// an email, phone or LinkedIn their own CV gives. Read by code from the part of the CV before any
// referee heading (ownPart), no AI. Only empty fields are filled, and never a contact another record
// holds. {"dryRun": true} runs the same pages and checks without saving; both chain on the server
// and print the totals once at the end (counts only).

const missingContact = (c: { email?: string | null; phone?: string | null; linkedinUrl?: string | null }) =>
  !c.email?.trim() || !c.phone?.trim() || !c.linkedinUrl?.trim();

export const contactsPage = internalQuery({
  args: { cursor: v.union(v.string(), v.null()), n: v.number() },
  handler: async (ctx, { cursor, n }) => {
    const r = await ctx.db.query("candidates").paginate({ cursor, numItems: n });
    const people = [];
    for (const c of r.page) {
      if (c.mergedInto || c.isDuplicateOf || !missingContact(c)) continue;
      const res = await ctx.db.query("candidateResumes").withIndex("by_candidateId", (q) => q.eq("candidateId", c._id)).first();
      if (!res) continue;
      people.push({ id: c._id as string, text: (res.rawText ?? "").slice(0, 20000), key: res.rawTextKey ?? null });
    }
    return { people, scanned: r.page.length, isDone: r.isDone, cursor: r.continueCursor };
  },
});
type CPage = { people: { id: string; text: string; key: string | null }[]; scanned: number; isDone: boolean; cursor: string };
const contactsPageRef = makeFunctionReference<"query", { cursor: string | null; n: number }, CPage>("admin/cvBackfill:contactsPage");
const contactsRef = makeFunctionReference<"action", { dryRun: boolean; cursor?: string | null; tally?: Record<string, number> }, unknown>("admin/cvBackfill:contacts");
const contactsApplyRef = makeFunctionReference<"mutation", { candidateId: string; found: any; dryRun: boolean }, string[]>("admin/cvBackfill:contactsApply");

/** Fills an empty email, phone or LinkedIn; a contact another record holds is left out. Returns what it did. */
export const contactsApply = internalMutation({
  args: { candidateId: v.string(), found: v.any(), dryRun: v.boolean() },
  handler: async (ctx, { candidateId, found, dryRun }): Promise<string[]> => {
    const id = ctx.db.normalizeId("candidates", candidateId);
    const c = id ? await ctx.db.get(id) : null;
    if (!c) return ["gone"];
    const f: { email?: string | null; phone?: { phone: string; digits: string } | null; linkedinUrl?: string | null } = { ...found };
    const out: string[] = [];
    const other = (o: { _id: unknown } | null) => !!o && o._id !== c._id;
    if (f.email && other(await ctx.db.query("candidates").withIndex("by_email", (q) => q.eq("email", f.email!)).first())) { f.email = null; out.push("email_heldByOther"); }
    if (f.phone) {
      const d = f.phone.digits;
      const k = phoneKey(d)!;
      for (const p of new Set([d, k, `0${k}`, `94${k}`]))
        if (other(await ctx.db.query("candidates").withIndex("by_phoneClean", (q) => q.eq("phoneClean", p)).first())) { f.phone = null; out.push("phone_heldByOther"); break; }
    }
    if (f.linkedinUrl) {
      for (const u of linkedinVariants(profileSlug(f.linkedinUrl)!))
        if (other(await ctx.db.query("candidates").withIndex("by_linkedinUrl", (q) => q.eq("linkedinUrl", u)).first())) { f.linkedinUrl = null; out.push("linkedin_heldByOther"); break; }
    }
    const patch = fillPatch(c as any, f);
    for (const k of ["email", "phone", "linkedinUrl"]) if (k in patch) out.push(`filled_${k}`);
    if (!dryRun && Object.keys(patch).length) await ctx.db.patch(c._id, patch);
    return out;
  },
});

export const contacts = internalAction({
  args: { dryRun: v.boolean(), cursor: v.optional(v.union(v.string(), v.null())), tally: v.optional(v.any()) },
  handler: async (ctx, a): Promise<unknown> => {
    const t: Record<string, number> = { ...(a.tally ?? {}) };
    const add = (k: string, n = 1) => (t[k] = (t[k] ?? 0) + n);
    const p: CPage = await ctx.runQuery(contactsPageRef, { cursor: a.cursor ?? null, n: 150 });
    add("scanned", p.scanned);
    for (const person of p.people) {
      add("missingSomething");
      const text = ownPart(await textOf(ctx, person));
      const found = { email: emailFrom(text), phone: phoneFrom(text), linkedinUrl: linkedinFrom(text) };
      if (!found.email && !found.phone && !found.linkedinUrl) { add("cvGivesNothing"); continue; }
      const did = await ctx.runMutation(contactsApplyRef, { candidateId: person.id, found, dryRun: a.dryRun });
      for (const k of did) add(k);
      if (did.some((k) => k.startsWith("filled_"))) add("peopleFilled");
    }
    if (!p.isDone) {
      await ctx.scheduler.runAfter(200, contactsRef, { dryRun: a.dryRun, cursor: p.cursor, tally: t });
      if ((t.scanned ?? 0) % 15000 < 150) log(`contacts: ${JSON.stringify(t)}`);
      return t;
    }
    log(`contacts finished (dryRun ${a.dryRun}): ${JSON.stringify(t)}`);
    return t;
  },
});
