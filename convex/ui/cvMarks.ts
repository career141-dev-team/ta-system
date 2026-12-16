/**
 * Yellow marks on a CV (owner's TA, 16 Dec 2026: "allow to annotate / highlight").
 * The TA selects words on the CV, presses Highlight, and may add a short note. Saved on
 * the application for the whole desk; never printed on the Prepared CV (owner's choice).
 * Anyone who may read the opening may read and change its marks.
 */
import { v } from "convex/values";
import { mutation, query } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";
import { isGone } from "../../src/lib/bin";
import { mayReadOpening, NotSignedIn, uiUser } from "./me";
import { cleanMarks } from "./cvMarksRules";

const refused = (message: string) => ({ ok: false as const, message });

export const get = query({
  args: { applicationId: v.string() },
  handler: async (ctx, args) => {
    let user: Doc<"users">;
    try {
      user = await uiUser(ctx);
    } catch (error) {
      return refused(error instanceof NotSignedIn ? error.message : "Could not check who you are.");
    }
    const appId = ctx.db.normalizeId("applications", args.applicationId);
    const app = appId ? await ctx.db.get(appId) : null;
    if (!app) return refused("That candidate is no longer on this opening.");
    if (!(await mayReadOpening(ctx, user, app.jobId))) return refused("You are not on this opening.");
    return { ok: true as const, marks: app.taCvMarks ?? [] };
  },
});

export const save = mutation({
  args: { applicationId: v.string(), marks: v.any() },
  handler: async (ctx, args) => {
    let user: Doc<"users">;
    try {
      user = await uiUser(ctx);
    } catch (error) {
      return refused(error instanceof NotSignedIn ? error.message : "Could not check who you are.");
    }
    const appId = ctx.db.normalizeId("applications", args.applicationId);
    const app = appId ? await ctx.db.get(appId) : null;
    const job = app ? await ctx.db.get(app.jobId) : null;
    if (!appId || !app || !job || isGone(job)) return refused("That candidate is no longer on this opening.");
    if (!(await mayReadOpening(ctx, user, app.jobId))) return refused("You are not on this opening.");
    const marks = cleanMarks(args.marks, user.fullName ?? "", Date.now());
    await ctx.db.patch(appId, { taCvMarks: marks });
    return { ok: true as const, message: marks.length ? "Highlights saved." : "Highlights cleared." };
  },
});
