/**
 * The chip search's answer as Database matches (2 Dec 2026, step 2 of moving
 * reverse matching onto the chip search). Pure: the call is in
 * matching/chipMatch.ts.
 *
 * The search already puts its best first - title tier, then town, industry,
 * level and years, then the AI check moves "call them" above "maybe" and takes
 * "remove" out - so that order is kept as it is. One score per row, by the AI
 * check's verdict first: "call them" 70-99, "maybe" 50-69, not read by the AI
 * 1-49, the search's own rank placing a person inside the band. The rank alone
 * fell to 1-10 when the job title itself was not matched, even for people the
 * AI said to call (2 Dec 2026 comparison: Head of Technical & Product
 * Development, every row 1). Never higher than the row above (a "maybe" with a
 * high rank sat under a "call them" showing a bigger number - the owner's "the
 * score looks wrong", 2 Dec). One reason per row: the AI check's words, else
 * the search's own "why".
 */

/** One person in the chip search's /search answer (services/chip-search/server.ts `answer`). */
export interface ChipHitIn {
  id: string;
  score: number;
  why?: string[];
  /** The AI check: 2 call them, 1 maybe, 0 remove (removed ones are not in `hits`); null when not checked. */
  ai?: number | null;
  aiWhy?: string;
}

export interface ChipMatchRow {
  cvId: string;
  overallScore: number;
  reason: string;
  /** "call" / "maybe" from the AI check, "unchecked" past the people it read. */
  verdict: "call" | "maybe" | "unchecked";
}

/** The search's own 0-450 rank as the 0-99 match figure (the Database chat's, src/lib/chipSearchClient). */
export const chipScore = (rank: number) => Math.max(1, Math.min(99, Math.round(rank / 4)));

/** The 0-99 figure inside the verdict's band: call 70-99, maybe 50-69, unchecked 1-49. */
export function bandScore(verdict: ChipMatchRow["verdict"], rank: number): number {
  const own = chipScore(rank);
  const [lo, hi] = verdict === "call" ? [70, 99] : verdict === "maybe" ? [50, 69] : [1, 49];
  return lo + Math.round(((own - 1) / 98) * (hi - lo));
}

/** How many matches an opening keeps: the old list's 30 (lib/dbMatch LIMITS.shown). */
export const CHIP_MATCH_SHOWN = 30;

/**
 * The rows to keep, in the search's order: nobody in `exclude` (on the opening
 * already, "Not for this job", the desk's rules), nobody twice, at most `max`.
 */
export function chipMatchRows(hits: ChipHitIn[], exclude: Set<string> = new Set(), max = CHIP_MATCH_SHOWN): ChipMatchRow[] {
  const out: ChipMatchRow[] = [];
  const seen = new Set<string>();
  for (const h of hits) {
    if (out.length >= max) break;
    const id = String(h?.id ?? "");
    if (!id || seen.has(id) || exclude.has(id) || h.ai === 0) continue;
    seen.add(id);
    const why = (h.why ?? []).filter(Boolean).join(" · ");
    const verdict: ChipMatchRow["verdict"] = h.ai === 2 ? "call" : h.ai === 1 ? "maybe" : "unchecked";
    const own = bandScore(verdict, Number(h.score) || 0);
    out.push({
      cvId: id,
      overallScore: out.length ? Math.min(own, out[out.length - 1].overallScore) : own,
      reason: (h.aiWhy ?? "").trim() || why || "Matched by job title",
      verdict,
    });
  }
  return out;
}
