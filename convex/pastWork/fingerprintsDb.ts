/** Reads and the save behind pastWork/fingerprints (8 Dec 2026). Internal only. */
import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { internalMutation, internalQuery } from "../_generated/server";
import { kindOf, placeOf } from "../lib/sharePointFiles";

/** A page of the saved rows, each marked held when the database already has a CV with that fingerprint. */
export const page = internalQuery({
  args: { paginationOpts: paginationOptsValidator, held: v.optional(v.boolean()) },
  handler: async (ctx, { paginationOpts, held }) => {
    const out = await ctx.db.query("pastFiles").paginate(paginationOpts);
    const rows = await Promise.all(out.page.map(async (r) => ({
      key: r.key, sha256: r.sha256, kind: r.kind, size: r.size, year: r.year, client: r.client, position: r.position, name: r.name,
      held: !!held && r.kind === "cv"
        // A cvUploads row counts only when it belongs to a person (16 Dec: a failed upload holds no one).
        ? (await ctx.db.query("cvUploads").withIndex("by_fileHash", (q) => q.eq("fileHash", r.sha256)).take(5)).some((u) => !!u.candidateId)
          || !!(await ctx.db.query("candidates").withIndex("by_fileHash", (q) => q.eq("fileHash", r.sha256)).first())
        : false,
    })));
    return { rows, isDone: out.isDone, continueCursor: out.continueCursor };
  },
});

/** Saves fingerprinted files; a key saved already is left as it is, so a re-run is safe. */
export const save = internalMutation({
  args: { rows: v.array(v.object({ key: v.string(), size: v.number(), sha256: v.string() })) },
  handler: async (ctx, { rows }) => {
    let added = 0;
    for (const r of rows) {
      if (await ctx.db.query("pastFiles").withIndex("by_key", (q) => q.eq("key", r.key)).first()) continue;
      const p = placeOf(r.key);
      await ctx.db.insert("pastFiles", { ...r, ...p, kind: kindOf(p.name) });
      added++;
    }
    return added;
  },
});
