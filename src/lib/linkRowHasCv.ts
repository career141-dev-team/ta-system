/** Whether a Link Vault row counts as having a confirmed CV.
 *  An undecided possible match never counts as hasCv — the TA must answer
 *  "same person?" on the row first (14 Dec 2026). */
export function rowHasCv(r: {
  candidateId?: string | null;
  cvMatch?: { decided?: string | null; hasCv?: boolean } | null;
}): boolean {
  if (r.cvMatch && !r.cvMatch.decided) return false;
  if (r.cvMatch?.decided === "same") return r.cvMatch.hasCv ?? !!r.candidateId;
  return !!r.candidateId;
}
