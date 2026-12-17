/** The database half of pastWork/notCvCheck (17 Dec 2026): the people the SharePoint import made, a page at a time. Read only. */
import { v } from "convex/values";
import { internalQuery } from "../_generated/server";
import { IMPORT_SOURCE } from "../lib/search/importSave";

export const page = internalQuery({
  args: { cursor: v.union(v.string(), v.null()), numItems: v.number() },
  handler: async (ctx, a) => {
    const p = await ctx.db
      .query("candidates")
      .withIndex("by_sourceChannel", (q) => q.eq("sourceChannel", IMPORT_SOURCE))
      .paginate({ cursor: a.cursor, numItems: a.numItems });
    return {
      rows: p.page
        .filter((c) => !c.mergedInto && !c.isDuplicateOf && c.rawTextKey)
        .map((c) => ({ id: c._id, name: c.fullName ?? "", title: c.currentTitle ?? "", company: c.currentEmployer ?? "", key: c.rawTextKey! })),
      isDone: p.isDone,
      continueCursor: p.continueCursor,
    };
  },
});
