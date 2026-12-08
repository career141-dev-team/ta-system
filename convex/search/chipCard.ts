/**
 * A chip-search card for a CV just read (8 Dec 2026, owner: build the card at
 * extraction, so the person is found the same day instead of after up to a
 * month of 3,000-a-night builds). Scheduled by cvs/cvExtraction after the
 * embedding. The chip-search service builds the card with Haiku from the CV's
 * text and keeps it in its Postgres store (services/chip-search, POST /cards).
 *
 * Off unless C141_CHIP_CARDS_AT_EXTRACTION=on. It never touches the candidate or
 * the upload: a failure is tried once more after 5 minutes, then left to the
 * nightly run. Of the record, no email, phone or link is sent - only whether it holds one. The CV's own text
 * does contain them: Haiku reads it as the extraction already did, the card holds none, and the service scrubs
 * them out of the text it keeps (read.ts scrub).
 */
import { v } from "convex/values";
import { internalAction, internalQuery } from "../_generated/server";
import { makeFunctionReference } from "convex/server";
import type { Id } from "../_generated/dataModel";

// By name: the generated api is not regenerated in this repo (as matching/startMatch.ts does).
const recordForRef = makeFunctionReference<"query", { candidateId: Id<"candidates"> }, { record: Record<string, unknown>; jobs: unknown[] | null } | null>("search/chipCard:recordFor");
const sendRef = makeFunctionReference<"action", { candidateId: Id<"candidates">; rawText: string; retry?: boolean }, unknown>("search/chipCard:send");

const URL_DEFAULT = "http://chip-search:3311/search";
const WAIT_MS = 60_000;
const RETRY_MS = 5 * 60_000;

/** The record fields the card and its search text read (convex/lib/search/card.ts, services/chip-search/read.ts). */
const FIELDS = [
  "fullName", "currentJobTitle", "currentTitle", "currentEmployer", "location", "nationality", "summary", "pastJobTitles", "employersText",
  "education", "certifications", "skills", "languages", "industries", "totalExperienceYears", "noticePeriod", "currentSalary", "expectedSalary",
  "gender", "genderSource", "dateOfBirth", "dateOfBirthSource", "fileHash", "mergedInto", "status", "rawTextKey",
] as const;

/** What the card is built from: only the fields above, and whether the record holds an email / a phone. */
export const recordFor = internalQuery({
  args: { candidateId: v.id("candidates") },
  handler: async (ctx, { candidateId }) => {
    const c = (await ctx.db.get(candidateId)) as Record<string, unknown> | null;
    if (!c) return null;
    const resume = await ctx.db.query("candidateResumes").withIndex("by_candidateId", (q) => q.eq("candidateId", candidateId)).order("desc").first();
    return {
      record: { ...Object.fromEntries(FIELDS.filter((f) => c[f] !== undefined).map((f) => [f, c[f]])), hasEmail: !!String(c.email ?? "").trim(), hasPhone: !!String(c.phone ?? c.phoneClean ?? "").trim() },
      jobs: (resume as { jobHistory?: unknown[] } | null)?.jobHistory ?? null,
    };
  },
});

export const send = internalAction({
  args: { candidateId: v.id("candidates"), rawText: v.string(), retry: v.optional(v.boolean()) },
  handler: async (ctx, { candidateId, rawText, retry }) => {
    if ((process.env.C141_CHIP_CARDS_AT_EXTRACTION ?? "").trim().toLowerCase() !== "on") return;
    const secret = (process.env.C141_CHIP_CARD_SECRET ?? "").trim();
    if (secret.length < 16) return console.warn("[chip-card] C141_CHIP_CARD_SECRET is not set; the nightly run builds the card");
    const got = await ctx.runQuery(recordForRef, { candidateId });
    if (!got) return;
    const url = (process.env.C141_CHIP_SEARCH_URL || URL_DEFAULT).replace(/\/search$/, "/cards");
    let why = "";
    try {
      const r = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json", "x-chip-secret": secret },
        body: JSON.stringify({ id: String(candidateId), cvText: rawText, cvDate: new Date().toISOString().slice(0, 10), record: got.record, jobs: got.jobs }),
        signal: AbortSignal.timeout(WAIT_MS),
      });
      if (r.ok) return;
      why = `the chip search answered ${r.status}`;
      // Refused for good (bad request, wrong secret, the store is not Postgres): trying again changes nothing.
      if (r.status === 400 || r.status === 401 || r.status === 503) return console.warn(`[chip-card] ${candidateId}: ${why}`);
    } catch (e) {
      why = e instanceof Error ? e.message : String(e);
    }
    console.warn(`[chip-card] ${candidateId}: ${why}${retry ? "; left to the nightly run" : "; trying again in 5 minutes"}`);
    if (!retry) await ctx.scheduler.runAfter(RETRY_MS, sendRef, { candidateId, rawText, retry: true });
  },
});
