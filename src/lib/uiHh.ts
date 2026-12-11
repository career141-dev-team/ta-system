/**
 * The new UI's Headhunting tabs (D8b, 20 Nov) - pure half.
 *
 * new.career141.com posts `{ do, ...fields }` to src/app/api/ui/hh; this says
 * which old action each `do` runs and which of the old forms' own field names it
 * may carry. The runs (Research, Benchmark, Suggestions, the assistant) stay the
 * old server's, as the door map says long AI jobs do.
 */

export const HH_ACTIONS = {
  research: ["openingId"],
  benchmark: ["openingId"],
  pickBenchmark: ["openingId", "entryId"],
  correctClient: ["openingId", "researchNotes"],
  editField: ["openingId", "field", "value"],
  suggestions: ["openingId"],
  keep: ["openingId", "suggestionId"],
  dismiss: ["openingId", "suggestionId"],
  chooseCv: ["openingId", "suggestionId", "candidateId"],
  chat: ["openingId", "body"],
} as const;
export type HhAction = keyof typeof HH_ACTIONS;

/** The HH Overview numbers, from the opening's Excel Tables rows (the old hh/page.tsx). */
type Row = { outcome: string; isEyeMarked?: boolean; candidateId?: string | null; conversationLog?: unknown[] };
/**
 * Approached = an approach was logged, they said no, or they are a candidate now; sent a CV =
 * linked to a candidate. The outcome alone counted every pasted row, which is saved as
 * "shortlisted" (QA 9 Dec, 11 Dec 2026), so "not approached" read 0.
 */
export function hhCounts(vault: Row[]) {
  const reachedCv = (v: Row) => !!v.candidateId || v.outcome === "cv_received";
  const approached = (v: Row) => reachedCv(v) || v.outcome === "declined" || (v.conversationLog?.length ?? 0) > 0;
  const eye = vault.filter((v) => v.isEyeMarked);
  return {
    links: vault.length,
    approached: vault.filter(approached).length,
    notApproached: vault.filter((v) => !approached(v)).length,
    reached: vault.filter(reachedCv).length,
    eye: eye.length,
    eyeReached: eye.filter(reachedCv).length,
  };
}
