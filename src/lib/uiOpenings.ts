/**
 * The new UI's Openings and Bin (D9, 20 Nov) - pure half.
 *
 * new.career141.com posts `{ do, ...fields }` to src/app/api/ui/openings; this says
 * which old action each `do` runs and which of the old forms' own field names it
 * may carry (assignedTaIds may be a list, as the old form sends it).
 */

export const OPENING_ACTIONS = {
  create: ["clientId", "title", "notes", "country", "hiringFor", "targetGender", "autoFollowUp", "isConfidential", "workLocations", "assignedTaIds"],
  client: ["name", "industry"],
  bin: ["openingId"],
  restore: ["kind", "id"],
  purge: ["kind", "id"],
  website: ["openingId", "listed"],
  // The opening page's Status pill and Edit details (11 Dec 2026): old setOpeningStatus / updateOpening.
  status: ["openingId", "status"],
  // Bulk status update by client on the Openings page: old setOpeningsStatus.
  statusMany: ["openingIds", "status"],
  details: ["openingId", "title", "salaryMin", "salaryMax", "salaryCurrency", "packageNotes", "locations", "targetNationalities", "headcount", "priorityTier"],
} as const;
export type OpeningAction = keyof typeof OPENING_ACTIONS;
