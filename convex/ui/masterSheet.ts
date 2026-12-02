/**
 * The Master Sheet door (stage C, 2 Dec 2026): the old L lists, for everyone on the
 * desk (owner). Read only. Links and phone numbers never leave from here; a person
 * only says whether one is on file.
 */
import { v } from "convex/values";
import { query, type QueryCtx } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";
import { NotSignedIn, uiUser } from "./me";
import { hide, matchOf } from "./masterSheetRules";

const SHOWN = 100;

/** Who is asking, before anything is read: null to go on, or the refusal in words. */
async function who(ctx: QueryCtx, as?: string): Promise<string | null> {
  let me: Doc<"users">;
  try {
    me = await uiUser(ctx, as);
  } catch (error) {
    return error instanceof NotSignedIn ? error.message : "Could not check who you are.";
  }
  return me.role === "client" || me.role === "viewer" ? "The Master Sheet is for the recruitment desk." : null;
}

/** Past lists for a position: exact words first, then similar positions, newest year first. */
export const search = query({
  args: { q: v.string(), as: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const no = await who(ctx, args.as);
    if (no) return { ok: false as const, message: no };
    // ponytail: a few hundred small rows, read whole; add a search index if the lists reach thousands.
    const all = await ctx.db.query("pastAssignments").collect();
    const hits = all
      .map((a) => ({ a, match: matchOf(args.q.slice(0, 100), a.position ?? a.fileName, a.client) }))
      .filter((h) => h.match && h.a.peopleCount)
      .sort((x, y) => y.match - x.match || (y.a.year ?? 0) - (x.a.year ?? 0) || y.a.peopleCount - x.a.peopleCount);
    return {
      ok: true as const,
      found: hits.length,
      people: hits.reduce((n, h) => n + h.a.peopleCount, 0),
      lists: hits.slice(0, SHOWN).map(({ a, match }) => ({
        id: a._id as string,
        position: hide(a.position) ?? hide(a.fileName.replace(/\.\w+$/, "")) ?? "Position not written",
        client: hide(a.client),
        year: a.year,
        people: a.peopleCount,
        similar: match === 1,
        check: a.status === "check",
      })),
    };
  },
});

/** One old list's people, without their link or number. */
export const list = query({
  args: { id: v.string(), as: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const no = await who(ctx, args.as);
    if (no) return { ok: false as const, message: no };
    const id = ctx.db.normalizeId("pastAssignments", args.id);
    if (!id || !(await ctx.db.get(id))) return { ok: false as const, message: "That list is not here any more." };
    const rows = await ctx.db.query("pastProfiles").withIndex("by_assignment", (q) => q.eq("assignmentId", id)).take(1500);
    return {
      ok: true as const,
      people: rows.map((p) => ({
        id: p._id as string,
        name: hide(p.name),
        title: hide(p.title),
        company: hide(p.company),
        comment: hide(p.comment),
        hasLink: Boolean(p.url),
        hasPhone: Boolean(p.phone),
      })),
    };
  },
});
