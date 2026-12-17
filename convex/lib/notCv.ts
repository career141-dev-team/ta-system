/**
 * Is this text a document that is not a CV (17 Dec 2026)? The owner found a client
 * agreement ("AGREE AS FOLLOWS ... RESPONSE TIME ...") saved into AURA as a person's CV:
 * the SharePoint CV folders hold agreements and job descriptions beside the CVs, and the
 * bulk read (batch-001) took the agreement's signer for a candidate. Read without AI.
 * Two markers of one kind are needed, so a CV that mentions "agreement" once is not caught.
 * Pure, tested in tests/notcv.test.ts.
 */
const AGREEMENT = [
  /agree(?:s|d)? as follows/i,
  /employment services agreement/i,
  /career\s?141 (?:will|shall) (?:respond|share|keep|agree)/i,
  /the client (?:has|shall|will) (?:to )?(?:pay|keep|inform)/i,
  /(?:this|the) agreement (?:shall|will|is)/i,
  /full fee/i,
  /\bprofiles?\/resumes?\b/i,
  /without the prior written consent/i,
];
const JOB_DESCRIPTION = [
  /\bjob description\b/i,
  /the ideal candidate/i,
  /we are (?:looking|seeking) for/i,
  /(?:send|forward|email) (?:your|the) (?:cv|resume)/i,
  /\bapply (?:now|before|by)\b/i,
];

export type NotCvKind = "agreement" | "jobDescription" | null;

export function notCvKind(text: string | null | undefined): NotCvKind {
  const t = (text ?? "").slice(0, 30_000);
  const hits = (list: RegExp[]) => list.filter((r) => r.test(t)).length;
  if (hits(AGREEMENT) >= 2) return "agreement";
  if (hits(JOB_DESCRIPTION) >= 2) return "jobDescription";
  return null;
}
