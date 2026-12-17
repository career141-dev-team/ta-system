/**
 * The database half of pastWork/notCvCheck (17 Dec 2026): every CV file the SharePoint
 * work put on a person, a page at a time. Read only. "batch-001" = the import (new people
 * and people already held who got a SharePoint CV added), "sharepoint-library" = the
 * library links (pastWork/linkLibrary).
 */
import { v } from "convex/values";
import { internalQuery } from "../_generated/server";
import { IMPORT_SOURCE } from "../lib/search/importSave";

export const page = internalQuery({
  args: { uploadedBy: v.string(), cursor: v.union(v.string(), v.null()), numItems: v.number() },
  handler: async (ctx, a) => {
    const p = await ctx.db
      .query("cvUploads")
      .withIndex("by_uploadedBy", (q) => q.eq("uploadedBy", a.uploadedBy))
      .paginate({ cursor: a.cursor, numItems: a.numItems });
    const rows = [];
    for (const u of p.page) {
      if (!u.candidateId || !u.fileHash) continue;
      const c = await ctx.db.get(u.candidateId);
      if (!c || c.mergedInto || c.isDuplicateOf) continue;
      const library = a.uploadedBy === "sharepoint-library";
      rows.push({
        id: c._id, uploadId: u._id, name: c.fullName ?? "", title: c.currentTitle ?? "", company: c.currentEmployer ?? "",
        file: u.fileName ?? "",
        // The import kept the read text; a library link only has the original file.
        key: library ? (u.s3Key ?? "") : `cv-rawtext/batch-001/${u.fileHash}.txt`,
        how: library ? "linked" : c.sourceChannel === IMPORT_SOURCE ? "new" : "held",
      });
    }
    return { rows, isDone: p.isDone, continueCursor: p.continueCursor };
  },
});
