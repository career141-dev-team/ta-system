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
import { isPlausibleReferee, cleanRefereeName } from "../lib/refereeCheck";
import type { Page } from "./cvReread";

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
