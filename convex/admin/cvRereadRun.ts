"use node";
/**
 * The dry run of admin/cvReread (see that file): counts the CVs that were never fully read and
 * asks the CV reader's model about a sample of 20. Its own file because the CV reader is Node-only
 * and a query may not live in a Node file. Saves nothing.
 *   run_function admin/cvRereadRun:dryRun   run_args {}
 */
import { makeFunctionReference } from "convex/server";
import { internalAction } from "../_generated/server";
import { internal } from "../_generated/api";
import { callOpenRouterLLM } from "../cvs/cvExtraction";
import { isPlausibleReferee, cleanRefereeName, hasRefereeSection } from "../lib/refereeCheck";
import type { Page, Who } from "./cvReread";
import { v } from "convex/values";

const log = (...a: unknown[]) => console.log("[cvReread]", ...a);
const pageRef = makeFunctionReference<"query", { cursor: string | null; n: number }, Page>("admin/cvReread:page");
const textForRef = makeFunctionReference<"query", { candidateId: string }, { text: string; key: string | null }>("admin/cvReread:textFor");

const SAMPLE = 20;

export const dryRun = internalAction({
  args: {},
  handler: async (ctx): Promise<unknown> => {
    const t: Record<string, number> = {};
    const add = (k: string, n = 1) => { t[k] = (t[k] ?? 0) + n; };
    const targets: string[] = [];
    let cursor: string | null = null;
    for (;;) {
      const p: Page = await ctx.runQuery(pageRef, { cursor, n: 100 });
      add("livePeople", p.live);
      for (const r of p.rows) {
        add("neverFullyRead");
        add(r.parsed ? "markedRead" : "markedNotRead");
        add(r.text ? "textInDatabase" : "textInCloudflareOnly");
        if (r.hasReferees) add("alreadyHaveReferees");
        if (!r.named) add("noName");
        if (r.fileMissing) add("cvFileMissing");
        targets.push(r.id);
      }
      if (p.isDone) break;
      cursor = p.cursor;
    }

    // A spread sample across the whole list (it is in the order people were added).
    const step = Math.max(1, Math.floor(targets.length / SAMPLE));
    for (let i = 0; i < targets.length && (t.sampled ?? 0) < SAMPLE; i += step) {
      add("sampled");
      const { text: inRow, key } = await ctx.runQuery(textForRef, { candidateId: targets[i] });
      let text = inRow;
      if (text.trim().length < 200 && key) {
        try { text = (await ctx.runAction(internal.storage.r2.getResumeRawText, { rawTextKey: key })) ?? ""; } catch { /* counted below */ }
      }
      if (text.trim().length < 200) { add("sample_noText"); continue; }
      try {
        const got = await callOpenRouterLLM(ctx, text);
        if (!got) { add("sample_modelFailed"); continue; }
        if ((got.jobHistory?.length ?? 0) > 0) add("sample_gotJobs");
        const refs = (got.referees ?? []).filter((r) => r?.name && isPlausibleReferee({ ...r, name: cleanRefereeName(r.name) }));
        if (refs.length) { add("sample_gotReferees"); add("sample_refereesFound", refs.length); }
      } catch {
        add("sample_modelFailed");
      }
    }

    // DeepSeek v4 flash on the CV reader's window (up to 20,000 characters, ~6,000 tokens in, ~1,500 out).
    const out = { job: "cvReread", dryRun: true, ...t, estimatedCostUsd: +(((t.neverFullyRead ?? 0) * (6000 * 0.09 + 1500 * 0.18)) / 1e6).toFixed(2) };
    log(JSON.stringify(out));
    return out;
  },
});

// ── The re-read (owner 2 Dec 2026: "you can use the DeepSeek model to correct all") ─────────────

const whoPageRef = makeFunctionReference<"query", { cursor: string | null; n: number }, { live: number; people: Who[]; isDone: boolean; cursor: string }>("admin/cvReread:whoPage");
const fillJobsRef = makeFunctionReference<"mutation", { candidateId: string; jobHistory: { company: string; title: string; startDate?: string; endDate?: string; description?: string }[] }, boolean>("admin/cvReread:fillJobs");
const runRef = makeFunctionReference<"action", { dryRun: boolean; cursor?: string | null; tally?: Record<string, number> }, unknown>("admin/cvRereadRun:run");

async function fullText(ctx: any, id: string): Promise<string> {
  const { text, key } = await ctx.runQuery(textForRef, { candidateId: id });
  if (text.trim().length >= 200 || !key) return text;
  try { return (await ctx.runAction(internal.storage.r2.getResumeRawText, { rawTextKey: key })) ?? ""; } catch { return ""; }
}

/** Runs `f` over `xs`, `n` at a time. */
async function inBatches<T>(xs: T[], n: number, f: (x: T) => Promise<void>) {
  for (let i = 0; i < xs.length; i += n) await Promise.all(xs.slice(i, i + n).map(f));
}

/**
 * One page, then it schedules the next itself, so one call does everyone; progress in the backend
 * log ("[cvReread]"). The dry run reads the CV text (no AI) and counts who would be read; the real
 * run asks the CV reader's model (DeepSeek, callOpenRouterLLM) and saves only into empty places.
 */
export const run = internalAction({
  args: { dryRun: v.boolean(), cursor: v.optional(v.union(v.string(), v.null())), tally: v.optional(v.any()) },
  handler: async (ctx, a): Promise<unknown> => {
    const t: Record<string, number> = { ...(a.tally ?? {}) };
    const add = (k: string, n = 1) => { t[k] = (t[k] ?? 0) + n; };
    const p = await ctx.runQuery(whoPageRef, { cursor: a.cursor ?? null, n: a.dryRun ? 100 : 25 });
    add("livePeople", p.live);
    add("noRefereesWithText", p.people.length);
    await inBatches(p.people, a.dryRun ? 10 : 6, async (w) => {
      const text = await fullText(ctx, w.id);
      if (text.trim().length < 200) { add("textNotReadable"); return; }
      const section = hasRefereeSection(text);
      if (!section && !w.noJobs) return;
      add("toRead");
      if (section) add("toRead_refereeSection");
      if (w.noJobs) add("toRead_noJobHistory");
      if (a.dryRun) return;
      try {
        const got = await callOpenRouterLLM(ctx, text);
        if (!got) { add("modelFailed"); return; }
        const refs = (got.referees ?? [])
          .filter((r) => r?.name)
          .map((r) => ({ name: cleanRefereeName(r.name!), designation: r.designation || undefined, company: r.company || undefined, contactNo: r.contactNo || undefined, email: r.email || undefined, relationship: r.relationship || undefined, notes: r.notes || undefined }))
          .filter((r) => isPlausibleReferee(r));
        if (refs.length) {
          const saved = await ctx.runMutation(internal.candidates.referees.saveExtractedReferees, { candidateId: w.id as any, referees: refs, onlyIfNone: true });
          if ((saved as unknown[]).length) { add("peopleGotReferees"); add("refereesSaved", (saved as unknown[]).length); }
        }
        if (w.noJobs && got.jobHistory?.length) {
          const jobs = got.jobHistory.map((j) => ({ company: j.company ?? "Unknown Company", title: j.title ?? "Unknown Title", startDate: j.startDate ?? undefined, endDate: j.endDate ?? undefined, description: j.description ?? undefined }));
          if (await ctx.runMutation(fillJobsRef, { candidateId: w.id, jobHistory: jobs })) add("peopleGotJobHistory");
        }
      } catch {
        add("modelFailed");
      }
    });
    const est = { estimatedCostUsd: +(((t.toRead ?? 0) * (6000 * 0.09 + 1500 * 0.18)) / 1e6).toFixed(2) };
    if (!p.isDone) {
      await ctx.scheduler.runAfter(a.dryRun ? 100 : 500, runRef, { dryRun: a.dryRun, cursor: p.cursor, tally: t });
      if (Math.random() < 0.05) log(`progress ${JSON.stringify({ dryRun: a.dryRun, ...t })}`);
      return { started: true, dryRun: a.dryRun, ...t, note: "carries on by itself; the total is in the backend log at the end" };
    }
    const out = { job: "cvRereadRun", dryRun: a.dryRun, finished: true, ...t, ...(a.dryRun ? est : {}) };
    log(JSON.stringify(out));
    return out;
  },
});
