/**
 * The database half of pastWork/cvSave (16 Dec 2026): one read CV into AURA, in one
 * transaction. Kept apart because cvSave runs in Node and mutations cannot.
 */
import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { internal } from "../_generated/api";
import { findSameCandidate } from "../lib/sameCandidate";
import { fillBlanksOnly } from "../lib/fillBlanks";
import { heldPatch, isPlaceholderName, cleanName, IMPORT_SOURCE } from "../lib/search/importSave";
import { refreshEmployersText, syncCandidateSummaryToApplications } from "../candidates/candidates";

export const one = internalMutation({
  args: { fields: v.any(), jobHistory: v.any(), upload: v.any(), dryRun: v.boolean() },
  handler: async (ctx, { fields, jobHistory, upload, dryRun }) => {
    // Already saved (a run again after a stop): passed over. A new person whose vector and
    // card did not land (hasEmbedding still false) is handed back to have them done again.
    const done = await ctx.db.query("cvUploads").withIndex("by_fileHash", (q) => q.eq("fileHash", fields.fileHash)).first();
    if (done) {
      const c = done.candidateId ? await ctx.db.get(done.candidateId) : null;
      // Saved by this import before a fix (16 Dec 2026: gender from the NIC, the name from the file
      // when the CV holds a placeholder): fill what is still empty, never overwrite.
      let fixed = false;
      if (c && !dryRun && done.source === IMPORT_SOURCE) {
        const patch: Record<string, unknown> = fillBlanksOnly(c as Record<string, unknown>, Object.fromEntries(
          ["gender", "genderSource", "dateOfBirth", "dateOfBirthSource"].filter((k) => fields[k] !== undefined).map((k) => [k, fields[k]])));
        // The name: none or a placeholder takes ours; one we saved with a bracket note loses the note.
        const was = typeof c.fullName === "string" ? c.fullName : "";
        if (fields.fullName && !isPlaceholderName(fields.fullName) && (!was.trim() || isPlaceholderName(was) || (cleanName(was) === fields.fullName && was !== fields.fullName))) patch.fullName = fields.fullName;
        if (Object.keys(patch).length) {
          await ctx.db.patch(c._id, { ...patch, lastUpdatedAt: Date.now() });
          await syncCandidateSummaryToApplications(ctx, c._id);
          fixed = true;
        }
      }
      return { kind: "done" as const, id: c?._id ?? null, again: !!c && c.fileHash === fields.fileHash && !c.hasEmbedding, fixed };
    }
    const held = await findSameCandidate(ctx, { fullName: fields.fullName, email: fields.email, phone: fields.phone, linkedinUrl: fields.linkedinUrl, fileHash: fields.fileHash });
    if (dryRun) return { kind: held ? ("held" as const) : ("new" as const), id: null };

    if (held) {
      // Someone we hold: their CV, vector and card stay; this CV is filed as history and
      // only fills what they lack (lib/fillBlanks; lib/libraryCv: a library CV never replaces).
      await ctx.db.insert("cvUploads", { ...upload, candidateId: held._id });
      const patch = fillBlanksOnly(held as Record<string, unknown>, heldPatch(fields));
      if (Object.keys(patch).length) await ctx.db.patch(held._id, { ...patch, lastUpdatedAt: Date.now() });
      const resume = await ctx.db.query("candidateResumes").withIndex("by_candidateId", (q) => q.eq("candidateId", held._id)).first();
      if (!resume) await ctx.db.insert("candidateResumes", { candidateId: held._id, rawTextKey: fields.rawTextKey, jobHistory, hasEmbedding: false });
      else if (!resume.jobHistory?.length && jobHistory?.length) await ctx.db.patch(resume._id, { jobHistory });
      if (Object.keys(patch).length) {
        await refreshEmployersText(ctx, held._id);
        await syncCandidateSummaryToApplications(ctx, held._id);
        if (patch.location !== undefined) await ctx.scheduler.runAfter(0, internal.candidates.place.one, { candidateId: held._id });
      }
      return { kind: "held" as const, id: held._id };
    }

    const uploadId = await ctx.db.insert("cvUploads", upload);
    const id = await ctx.db.insert("candidates", { ...fields, cvUploadId: uploadId });
    await ctx.db.patch(uploadId, { candidateId: id });
    await ctx.db.insert("candidateResumes", { candidateId: id, rawTextKey: fields.rawTextKey, jobHistory, hasEmbedding: false });
    await refreshEmployersText(ctx, id);
    if (fields.location) await ctx.scheduler.runAfter(0, internal.candidates.place.one, { candidateId: id });
    return { kind: "new" as const, id };
  },
});
