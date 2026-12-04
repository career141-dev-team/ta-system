/**
 * Role helpers for the TA Track integration with wfh-tracker.
 *
 * - admin, director, ta_lead: full team/admin view across all TAs
 * - ta, ta_support: personal view only (own activity)
 * - ops, client, viewer: no access
 */
export const canViewAllTaTrack = (role: string): boolean =>
  role === "admin" || role === "director" || role === "ta_lead";

export const canUseTaTrack = (role: string): boolean =>
  canViewAllTaTrack(role) || role === "ta" || role === "ta_support";
