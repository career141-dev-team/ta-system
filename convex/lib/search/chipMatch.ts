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

/** The desk's six months (lib/dbMatch SIX_MONTHS): how far back a rejection or a placement counts. */
export const DESK_WINDOW_MS = 182 * 86_400_000;

/** One of the person's applications, as the desk's rules read it. */
export interface DeskApp {
  stage: string;
  /** When the stage last changed. */
  at: number;
  /** The client of that opening (its id, else its name), and its title. */
  client: string | null;
  jobTitle: string;
}

const dayOf = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Colombo" });

/**
 * The warning a TA should read before putting this person forward, or null.
 * The owner's rule (2 Dec 2026): these people are KEPT on the list, tagged -
 * the old desk rules (lib/dbMatch failsHardRules) took them off unseen.
 * In the order that matters most: an offer out, this client turned them down,
 * placed recently.
 */
export function deskFlag(apps: DeskApp[], client: string | null, now = Date.now()): string | null {
  const recent = (a: DeskApp) => now - a.at < DESK_WINDOW_MS;
  const offer = apps.find((a) => a.stage === "offer");
  if (offer) return `Offer out on ${offer.jobTitle}`;
  const turnedDown = client ? apps.find((a) => a.stage === "rejected" && a.client === client && recent(a)) : undefined;
  if (turnedDown) return `Rejected by this client on ${dayOf(turnedDown.at)}`;
  const placed = apps.find((a) => a.stage === "placed" && recent(a));
  if (placed) return `Placed on ${placed.jobTitle} on ${dayOf(placed.at)}`;
  return null;
}
