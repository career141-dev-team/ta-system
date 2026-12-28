/**
 * The new UI's Excel Tables (D8a, 19 Nov) - pure half.
 *
 * new.career141.com posts `{ do, ...fields }` to src/app/api/ui/links; this says
 * which old action each `do` runs and which of the old form's own field names it
 * may carry (entryId may be a list, as the old bulk bar sends it), so a browser
 * cannot slip in a field the old page never had.
 */

export const LINK_ACTIONS = {
  add: ["openingId", "workLocationId", "level", "url", "name", "note"],
  extract: ["openingId", "workLocationId", "level", "url"],
  paste: ["openingId", "workLocationId", "level", "rows"],
  // The three sheet actions answer by redirecting the old page; read as done.
  addSheet: ["openingId", "workLocationId"],
  deleteSheet: ["openingId", "workLocationId", "level"],
  restoreSheet: ["openingId", "workLocationId", "level"],
  renameSheet: ["openingId", "workLocationId", "level", "name"],
  eye: ["openingId", "entryId"],
  addon: ["openingId", "entryId", "on"],
  interest: ["openingId", "entryId", "interest", "reason", "move"],
  toPipeline: ["openingId", "entryId", "move"],
  toPipelineMany: ["openingId", "entryId"],
  update: ["openingId", "entryId", "name", "company", "outcome", "phoneNumber", "phoneSource"],
  log: ["openingId", "entryId", "note", "channel"],
  remove: ["openingId", "entryId"],
  leadNote: ["openingId", "entryId", "note"],
  removeLeadNote: ["openingId", "entryId", "noteId"],
  note: ["openingId", "entryId", "note"],
  removeNote: ["openingId", "entryId", "noteId"],
  location: ["openingId", "linkId", "workLocationId"],
  locationMany: ["openingId", "targetWorkLocationId", "entryId"],
  cvMatch: ["openingId", "entryId", "decision"],
  chooseCv: ["openingId", "entryId", "candidateId"],
  // Profile feedback on a row (2 Dec 2026) and the old bulk stage move.
  call: ["openingId", "entryId", "callId", "referral", "contactNumber", "feedback", "result"],
  stageMany: ["openingId", "entryId", "stage"],
} as const;
export type LinkAction = keyof typeof LINK_ACTIONS;
/** Actions whose old answer is a redirect back to the page, not a sentence. */
export const REDIRECTING = new Set<LinkAction>(["addSheet", "deleteSheet", "restoreSheet"]);

export const readLinkBody = (body: unknown) => readUiBody(LINK_ACTIONS, body);

/** Any new-UI form for an old action: `do` names it, only its own fields may come (shared by Headhunting, D8b). */
export function readUiBody<T extends Record<string, readonly string[]>>(table: T, body: unknown): { ok: true; action: keyof T & string; fields: [string, string][] } | { ok: false; message: string } {
  if (!body || typeof body !== "object" || Array.isArray(body)) return { ok: false, message: "Nothing was sent." };
  const b = body as Record<string, unknown>;
  const what = b.do;
  if (typeof what !== "string" || !Object.hasOwn(table, what)) return { ok: false, message: "That button is not known. Reload the page." };
  const allowed = table[what];
  const fields: [string, string][] = [];
  for (const [k, v] of Object.entries(b)) {
    if (k === "do") continue;
    if (!allowed.includes(k)) return { ok: false, message: `The form had a field it should not: ${k.slice(0, 40)}.` };
    const values = Array.isArray(v) && (k === "entryId" || k === "assignedTaIds" || k === "openingIds") ? v.slice(0, 200) : [v];
    for (const one of values) {
      // Pasted Excel rows may be wide: 100 rows with notes run past 50,000 characters.
      if (typeof one !== "string" || one.length > (k === "rows" ? 500_000 : 50_000)) return { ok: false, message: "A field on the form was not readable." };
      fields.push([k, one]);
    }
  }
  // A form that names an opening must name it (create and the Bin have none).
  if (allowed.includes("openingId") && !fields.some(([k]) => k === "openingId")) return { ok: false, message: "Which opening is this for? Reload and try again." };
  return { ok: true, action: what, fields };
}

/** The new screen's three interest words, from the old table's. */
export const INTEREST_WORD: Record<string, "approach" | "yes" | "no"> = { pending: "approach", interested: "yes", not_interested: "no" };
