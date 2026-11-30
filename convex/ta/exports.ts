import { v } from "convex/values";
import { internalMutation } from "../_generated/server";
import { requireActor } from "./guard";

/**
 * One row in the activity log for every people export from the new UI (owner,
 * 30 Nov 2026: "record each export - who, when, how many"). Written by
 * src/app/api/ui/export BEFORE the file is handed over, so an export that could
 * not be recorded is refused rather than sent unrecorded.
 */
export const record = internalMutation({
  args: {
    actorId: v.string(),
    from: v.string(),
    openingId: v.optional(v.string()),
    count: v.number(),
    lockedOut: v.number(),
  },
  handler: async (ctx, args) => {
    const user = await requireActor(ctx, args.actorId);
    await ctx.db.insert("activityLog", {
      actorId: user._id,
      actorName: user.fullName,
      action: "people_exported",
      entityType: args.openingId ? "job" : "database",
      entityId: args.openingId ?? "database",
      metadata: { from: args.from, count: args.count, lockedOut: args.lockedOut },
      occurredAt: new Date().toISOString(),
    });
    return { ok: true };
  },
});
