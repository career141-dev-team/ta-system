/**
 * Capacity Planner Hub idempotent writes to TA System (TA-W0 through TA-W11).
 *
 * Follows the exact same safety rules as `opsWrite.ts`:
 * - Every write carries an `idempotencyKey` cached in `plannerApiWrites`.
 * - Every write is attributed to `PLANNER_API_ACTOR_EMAIL` (active TA user).
 * - Routes through TA's own internal mutations (`ta/openings:create`, `updateMasterSheet`,
 *   `executeStageTransition`) so TA rules, audit logs, and bells stay consistent.
 * - Planner-created `reviewRounds` carry `source: "planner"` and do NOT emit `client_set.ready`
 *   (Ops receives the Set strictly once, directly from Capacity Planner).
 */

import { v } from "convex/values";
import { internal } from "../_generated/api";
import { internalMutation, internalQuery, type MutationCtx } from "../_generated/server";
import type { Id } from "../_generated/dataModel";
import { executeStageTransition } from "../pipeline/pipelineStateMachine";
import { workdayDate } from "../../src/lib/workday";

export const recallWrite = internalQuery({
  args: { idempotencyKey: v.string() },
  handler: async (ctx, args) => {
    const seen = await ctx.db
      .query("plannerApiWrites")
      .withIndex("by_key", (q) => q.eq("idempotencyKey", args.idempotencyKey))
      .first();
    return seen ? { answer: seen.answer, at: seen.createdAt } : null;
  },
});

export const plannerActor = internalQuery({
  args: { email: v.string() },
  handler: async (ctx, args) => {
    const wanted = args.email.trim().toLowerCase();
    if (!wanted) return null;
    const users = await ctx.db.query("users").take(500);
    const actor = users.find((u) => u.email.toLowerCase() === wanted && u.isActive);
    return actor ? { id: actor._id as string, fullName: actor.fullName, role: actor.role } : null;
  },
});

async function remember(ctx: MutationCtx, idempotencyKey: string, path: string, answer: unknown) {
  await ctx.db.insert("plannerApiWrites", {
    idempotencyKey,
    path,
    answer: JSON.stringify(answer ?? null).slice(0, 4000),
    createdAt: Date.now(),
  });
}

async function notifyPlanner(
  ctx: MutationCtx,
  userId: Id<"users">,
  title: string,
  body: string,
  jobId?: Id<"jobs">,
) {
  await ctx.db.insert("notifications", {
    userId,
    type: "from_planner" as const,
    title: title.slice(0, 200),
    body: body.slice(0, 600),
    ...(jobId ? { jobId } : {}),
    read: false,
    createdAt: new Date().toISOString(),
  });
}

async function ensureJobSeat(
  ctx: MutationCtx,
  jobId: Id<"jobs">,
  userId: Id<"users">,
  actorId: Id<"users">,
  role: "primary_recruiter" | "supporting_recruiter" = "supporting_recruiter",
  workingStage?: "100%" | "Add-on" | "Follow-up",
) {
  const existing = await ctx.db
    .query("jobAssignments")
    .withIndex("by_jobId_userId", (q) => q.eq("jobId", jobId).eq("userId", userId))
    .first();
  if (existing) {
    await ctx.db.patch(existing._id, {
      isActive: true,
      revokedAt: undefined,
      ...(workingStage ? { workingStage } : {}),
    });
  } else {
    await ctx.db.insert("jobAssignments", {
      jobId,
      userId,
      assignmentRole: role,
      assignedBy: actorId,
      assignedAt: new Date().toISOString(),
      isActive: true,
      ...(workingStage ? { workingStage } : {}),
    });
  }
}

/** TA-W0: Upsert client by nameKey so taClientId exists before opening creation. */
export const plannerUpsertClient = internalMutation({
  args: {
    idempotencyKey: v.string(),
    name: v.string(),
    nameKey: v.string(),
    industry: v.optional(v.string()),
    contacts: v.optional(
      v.array(v.object({ name: v.string(), title: v.string(), email: v.string(), isPrimary: v.boolean() })),
    ),
    esaSignedAt: v.optional(v.union(v.number(), v.null())),
    opsOwnerName: v.optional(v.string()),
    opsOwnerEmail: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const existing = await ctx.db
      .query("clients")
      .withIndex("by_nameKey", (q) => q.eq("nameKey", args.nameKey))
      .first();
    if (existing) {
      await ctx.db.patch(existing._id, {
        ...(args.opsOwnerName ? { opsOwnerName: args.opsOwnerName } : {}),
        ...(args.opsOwnerEmail ? { opsOwnerEmail: args.opsOwnerEmail } : {}),
        ...(args.esaSignedAt !== undefined ? { esaSignedAt: args.esaSignedAt } : {}),
      });
      const answer = { taClientId: existing._id as string, created: false };
      await remember(ctx, args.idempotencyKey, "clients", answer);
      return answer;
    }
    const id = await ctx.db.insert("clients", {
      name: args.name.trim(),
      nameKey: args.nameKey.trim(),
      industry: args.industry?.trim() || "Other",
      contacts: args.contacts ?? [],
      esaSignedAt: args.esaSignedAt ?? null,
      status: "active",
      createdAt: Date.now(),
      opsOwnerName: args.opsOwnerName,
      opsOwnerEmail: args.opsOwnerEmail,
    });
    const answer = { taClientId: id as string, created: true };
    await remember(ctx, args.idempotencyKey, "clients", answer);
    return answer;
  },
});

/** TA-W1: Create opening from Capacity Planner, optionally approving JD immediately. */
export const plannerCreateOpening = internalMutation({
  args: {
    idempotencyKey: v.string(),
    actorId: v.string(),
    taClientId: v.string(),
    jobOrderNumber: v.optional(v.string()),
    title: v.string(),
    country: v.optional(v.string()),
    jdMarkdown: v.optional(v.string()),
    approveJd: v.optional(v.boolean()),
    briefMarkdown: v.optional(v.string()),
    assignedTaIds: v.array(v.string()),
    taLeadId: v.optional(v.union(v.string(), v.null())),
    priorityTier: v.optional(v.string()),
    plannerStatus: v.optional(v.string()),
    confident: v.optional(v.union(v.literal("yes"), v.literal("no"), v.literal("not_set"))),
    plannerFlags: v.optional(v.array(v.string())),
    packageNotes: v.optional(v.string()),
    salaryMin: v.optional(v.number()),
    salaryMax: v.optional(v.number()),
    salaryCurrency: v.optional(v.string()),
    headcount: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const made = (await ctx.runMutation(internal.ta.openings.create, {
      actorId: args.actorId,
      clientId: args.taClientId,
      title: args.title,
      country: args.country,
      jdMarkdown: args.jdMarkdown,
      assignedTaIds: args.assignedTaIds,
      taLeadId: args.taLeadId ?? null,
      notesMarkdown: args.briefMarkdown,
      briefKind: "management_to_lead" as const,
      priorityTier: args.priorityTier,
    })) as { id?: string; openingId?: string } | null;

    const openingId = (made?.id ?? made?.openingId) as Id<"jobs"> | undefined;
    if (!openingId) throw new Error("Failed to create opening in TA System");

    await ctx.db.patch(openingId, {
      ...(args.jobOrderNumber ? { jobOrderNumber: args.jobOrderNumber } : {}),
      ...(args.priorityTier ? { priorityTier: args.priorityTier } : {}),
      ...(args.plannerStatus ? { plannerStatus: args.plannerStatus } : {}),
      ...(args.confident ? { confident: args.confident } : {}),
      ...(args.plannerFlags ? { plannerFlags: args.plannerFlags } : {}),
      ...(args.packageNotes ? { packageNotes: args.packageNotes } : {}),
      ...(args.salaryMin !== undefined ? { salaryMin: args.salaryMin } : {}),
      ...(args.salaryMax !== undefined ? { salaryMax: args.salaryMax } : {}),
      ...(args.salaryCurrency ? { salaryCurrency: args.salaryCurrency } : {}),
      ...(args.headcount !== undefined ? { headcount: args.headcount } : {}),
      ...(args.approveJd
        ? { jdStatus: "approved" as const, jdApprovedBy: args.actorId as Id<"users">, jdApprovedAt: Date.now() }
        : {}),
    });

    const answer = { ok: true, openingId: openingId as string, jdStatus: args.approveJd ? "approved" : "pending_ta_approval" };
    await remember(ctx, args.idempotencyKey, "openings", answer);
    return answer;
  },
});

/** TA-W2: Sync Planner-managed position status, priority (P1-P6), flags, confident, and package. */
export const plannerUpdateOpeningState = internalMutation({
  args: {
    idempotencyKey: v.string(),
    actorId: v.string(),
    openingId: v.string(),
    positionStatus: v.union(v.literal("active"), v.literal("hold"), v.literal("lost"), v.literal("filled")),
    plannerStatus: v.optional(v.string()),
    priorityTier: v.optional(v.string()),
    confident: v.optional(v.union(v.literal("yes"), v.literal("no"), v.literal("not_set"))),
    plannerFlags: v.optional(v.array(v.string())),
    packageNotes: v.optional(v.string()),
    headcount: v.optional(v.number()),
    reason: v.string(),
  },
  handler: async (ctx, args) => {
    const jobId = args.openingId as Id<"jobs">;
    const job = await ctx.db.get(jobId);
    if (!job) throw new Error("Opening not found");

    await ctx.runMutation(internal.ta.openings.updateMasterSheet, {
      actorId: args.actorId,
      openingId: args.openingId,
      positionStatus: args.positionStatus,
      assignedAt: job.assignedAt ?? null,
      closedAt: args.positionStatus === "filled" || args.positionStatus === "lost" ? Date.now() : (job.closedAt ?? null),
      valueOnProgressing: job.valueOnProgressing ?? null,
      valueOfPlacement: job.valueOfPlacement ?? null,
      valueLost: job.valueLost ?? null,
      reason: args.reason,
    });

    await ctx.db.patch(jobId, {
      ...(args.plannerStatus !== undefined ? { plannerStatus: args.plannerStatus } : {}),
      ...(args.priorityTier !== undefined ? { priorityTier: args.priorityTier } : {}),
      ...(args.confident !== undefined ? { confident: args.confident } : {}),
      ...(args.plannerFlags !== undefined ? { plannerFlags: args.plannerFlags } : {}),
      ...(args.packageNotes !== undefined ? { packageNotes: args.packageNotes } : {}),
      ...(args.headcount !== undefined ? { headcount: args.headcount } : {}),
    });

    const answer = { ok: true, openingId: args.openingId };
    await remember(ctx, args.idempotencyKey, "opening-state", answer);
    return answer;
  },
});

/** TA-W3: Reassign primary/parallel TAs and notify outgoing & incoming TAs with handover note. */
export const plannerUpdateTeam = internalMutation({
  args: {
    idempotencyKey: v.string(),
    actorId: v.string(),
    openingId: v.string(),
    primaryRecruiterId: v.string(),
    supportingRecruiterIds: v.array(v.string()),
    reason: v.string(),
    handoverNote: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const jobId = args.openingId as Id<"jobs">;
    const job = await ctx.db.get(jobId);
    if (!job) throw new Error("Opening not found");

    const primaryId = args.primaryRecruiterId as Id<"users">;
    const supportIds = args.supportingRecruiterIds.map((id) => id as Id<"users">);
    const allIds = [...new Set([primaryId, ...supportIds])];

    await ctx.db.patch(jobId, {
      primaryRecruiterId: primaryId,
      supportingRecruiterIds: supportIds,
      assignedTaIds: allIds,
      isAssignedTAExplicit: true,
      updatedAt: new Date().toISOString(),
    });

    const existing = await ctx.db.query("jobAssignments").withIndex("by_jobId", (q) => q.eq("jobId", jobId)).collect();
    const activeSet = new Set(allIds.map(String));
    for (const seat of existing) {
      if (!activeSet.has(String(seat.userId)) && seat.isActive) {
        await ctx.db.patch(seat._id, { isActive: false, revokedAt: new Date().toISOString() });
        await notifyPlanner(ctx, seat.userId, `Reassigned off ${job.title}`, args.reason, jobId);
      }
    }
    for (const uid of allIds) {
      await ensureJobSeat(
        ctx,
        jobId,
        uid,
        args.actorId as Id<"users">,
        uid === primaryId ? "primary_recruiter" : "supporting_recruiter",
      );
      await notifyPlanner(
        ctx,
        uid,
        `Assigned to ${job.title}`,
        args.handoverNote ? `${args.reason}. Handover: ${args.handoverNote}` : args.reason,
        jobId,
      );
    }

    const answer = { ok: true, openingId: args.openingId, assignedCount: allIds.length };
    await remember(ctx, args.idempotencyKey, "opening-team", answer);
    return answer;
  },
});

/** TA-W4: Publish weekly plan slots, auto-upsert jobAssignments & taTargets, and seed today's workday. */
export const plannerPublishWeek = internalMutation({
  args: {
    idempotencyKey: v.string(),
    actorId: v.string(),
    week: v.number(),
    sentBy: v.string(),
    slots: v.array(
      v.object({
        date: v.string(),
        taUserId: v.string(),
        openingId: v.string(),
        plannerWorkType: v.string(),
        taWorkType: v.union(v.literal("100%"), v.literal("Add-on"), v.literal("Follow-up")),
        strategyIds: v.array(v.string()),
        targets: v.object({ links: v.number(), cvs: v.number(), calls: v.number() }),
        focusNote: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const today = workdayDate(now);
    const oldSlots = await ctx.db
      .query("plannerWeekSlots")
      .withIndex("by_week", (q) => q.eq("week", args.week))
      .collect();
    for (const s of oldSlots) await ctx.db.delete(s._id);

    const notified = new Set<string>();
    for (const slot of args.slots) {
      const userId = slot.taUserId as Id<"users">;
      const openingId = slot.openingId as Id<"jobs">;
      await ctx.db.insert("plannerWeekSlots", {
        week: args.week,
        date: slot.date,
        userId,
        openingId,
        plannerWorkType: slot.plannerWorkType,
        taWorkType: slot.taWorkType,
        strategyIds: slot.strategyIds,
        targets: slot.targets,
        focusNote: slot.focusNote,
        sentBy: args.sentBy,
        sentAt: now,
      });

      // Gap #3 fix: guarantee TA has an active seat so assertWorkdayScope never blocks them
      await ensureJobSeat(ctx, openingId, userId, args.actorId as Id<"users">, "supporting_recruiter", slot.taWorkType);

      const targetRow = await ctx.db
        .query("taTargets")
        .withIndex("by_jobId_userId", (q) => q.eq("jobId", openingId).eq("userId", userId))
        .first();
      if (targetRow) {
        await ctx.db.patch(targetRow._id, {
          linksPerDay: slot.targets.links,
          cvsPerDay: slot.targets.cvs,
          callsPerDay: slot.targets.calls,
          setBy: args.actorId as Id<"users">,
          updatedAt: now,
        });
      } else {
        await ctx.db.insert("taTargets", {
          jobId: openingId,
          userId,
          linksPerDay: slot.targets.links,
          cvsPerDay: slot.targets.cvs,
          callsPerDay: slot.targets.calls,
          setBy: args.actorId as Id<"users">,
          updatedAt: now,
        });
      }

      // If this slot is for today and the TA already started their workday, attach the job cleanly
      if (slot.date === today) {
        const wd = await ctx.db
          .query("taWorkdays")
          .withIndex("by_user_date", (q) => q.eq("userId", userId).eq("date", today))
          .first();
        if (wd && !wd.finishedAt && !wd.jobs.some((j) => j.jobId === openingId)) {
          await ctx.db.patch(wd._id, {
            jobs: [
              ...wd.jobs,
              {
                jobId: openingId,
                workType: slot.taWorkType,
                addedAt: now,
                modeHistory: [{ at: now, workType: slot.taWorkType }],
              },
            ],
          });
        }
      }

      if (!notified.has(slot.taUserId)) {
        notified.add(slot.taUserId);
        await notifyPlanner(ctx, userId, `Week ${args.week} plan published`, `Your schedule for Week ${args.week} is ready.`, openingId);
      }
    }

    const answer = { ok: true, slotsWritten: args.slots.length };
    await remember(ctx, args.idempotencyKey, `week-${args.week}`, answer);
    return answer;
  },
});

/** TA-W7: Sync Planner-owned TA leave dates into TA System. */
export const plannerSyncLeave = internalMutation({
  args: {
    idempotencyKey: v.string(),
    entries: v.array(
      v.object({
        leaveId: v.string(),
        taUserId: v.string(),
        date: v.string(),
        kind: v.union(v.literal("full"), v.literal("short")),
        reason: v.string(),
        coverTaUserId: v.optional(v.union(v.string(), v.null())),
        deleted: v.optional(v.boolean()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    for (const e of args.entries) {
      const existing = await ctx.db
        .query("plannerLeave")
        .withIndex("by_leaveId", (q) => q.eq("leaveId", e.leaveId))
        .first();
      if (e.deleted) {
        if (existing) await ctx.db.delete(existing._id);
        continue;
      }
      const patch = {
        userId: e.taUserId as Id<"users">,
        date: e.date,
        kind: e.kind,
        reason: e.reason,
        coverUserId: e.coverTaUserId ? (e.coverTaUserId as Id<"users">) : null,
        updatedAt: now,
      };
      if (existing) await ctx.db.patch(existing._id, patch);
      else await ctx.db.insert("plannerLeave", { leaveId: e.leaveId, ...patch });
    }
    const answer = { ok: true, count: args.entries.length };
    await remember(ctx, args.idempotencyKey, "leave", answer);
    return answer;
  },
});

/**
 * TA-W8: Record Management shortlist decisions back into TA.
 * Deliberately writes `reviewRounds` with `source: "planner"` and suppresses `client_set.ready`
 * so Ops receives the Set strictly once, directly from Capacity Planner.
 */
export const plannerShortlistDecisions = internalMutation({
  args: {
    idempotencyKey: v.string(),
    actorId: v.string(),
    openingId: v.string(),
    setNumber: v.optional(v.number()),
    decisions: v.array(
      v.object({
        applicationId: v.string(),
        decision: v.union(v.literal("shortlisted"), v.literal("hold"), v.literal("rejected")),
        rejectReason: v.optional(v.string()),
        leadCvScore: v.optional(v.number()),
        qualityRating: v.optional(v.union(v.literal("good"), v.literal("optional"), v.null())),
        noteToTa: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const jobId = args.openingId as Id<"jobs">;
    const shortlistedIds: Id<"applications">[] = [];

    for (const d of args.decisions) {
      const appId = d.applicationId as Id<"applications">;
      const app = await ctx.db.get(appId);
      if (!app) continue;

      if (d.decision === "shortlisted") {
        shortlistedIds.push(appId);
        await executeStageTransition(ctx, {
          applicationId: appId,
          targetStage: "client_review",
          actorId: args.actorId,
          reason: d.noteToTa || "Shortlisted by TA Lead in Capacity Planner",
          bypassRoleCheck: true,
        });
      } else if (d.decision === "rejected") {
        await executeStageTransition(ctx, {
          applicationId: appId,
          targetStage: "rejected",
          actorId: args.actorId,
          reason: d.rejectReason || "Rejected in Capacity Planner Shortlist",
          bypassRoleCheck: true,
        });
      }

      const nextNotes = d.noteToTa
        ? [
            ...(app.reviewNotes ?? []),
            { id: `pl_${now}`, at: now, note: d.noteToTa, by: args.actorId as Id<"users">, byRole: "ta_lead" },
          ]
        : app.reviewNotes;

      await ctx.db.patch(appId, {
        secondShortlistStatus: d.decision === "shortlisted" ? "shortlisted" : d.decision === "rejected" ? "rejected" : "pending",
        secondShortlistById: args.actorId as Id<"users">,
        secondShortlistAt: now,
        ...(d.rejectReason ? { secondRejectReason: d.rejectReason } : {}),
        ...(d.qualityRating !== undefined ? { taQualityRating: d.qualityRating } : {}),
        ...(d.leadCvScore !== undefined ? { rating: d.leadCvScore } : {}),
        ...(nextNotes ? { reviewNotes: nextNotes } : {}),
      });

      if (app.ownerTaId) {
        await notifyPlanner(
          ctx,
          app.ownerTaId,
          `Shortlist ${d.decision}: ${app.candidateName ?? "Candidate"}`,
          d.rejectReason || d.noteToTa || `Marked ${d.decision} in Capacity Planner.`,
          jobId,
        );
      }
    }

    let roundId: string | null = null;
    if (shortlistedIds.length > 0) {
      const id = await ctx.db.insert("reviewRounds", {
        openingId: jobId,
        kind: "client",
        source: "planner",
        token: `pl_${now.toString(36)}`,
        setNumber: args.setNumber ?? null,
        applicationIds: shortlistedIds,
        sentBy: args.actorId as Id<"users">,
        sentAt: now,
        sentTo: "Ops (via Capacity Planner)",
        subject: `Set ${args.setNumber ?? ""}`.trim(),
        dispatch: "held",
        status: "awaiting",
        decisions: [],
      });
      roundId = id as string;
    }

    const answer = { ok: true, roundId, processed: args.decisions.length };
    await remember(ctx, args.idempotencyKey, "shortlist-decisions", answer);
    return answer;
  },
});

/** TA-W10: Direct Lead -> TA message & optional linkVault leadNote. */
export const plannerSendMessage = internalMutation({
  args: {
    idempotencyKey: v.string(),
    actorId: v.string(),
    toTaUserId: v.string(),
    openingId: v.optional(v.string()),
    applicationId: v.optional(v.string()),
    linkId: v.optional(v.string()),
    fromName: v.string(),
    text: v.string(),
    inReplyTo: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const userId = args.toTaUserId as Id<"users">;
    const id = await ctx.db.insert("plannerMessages", {
      direction: "from_planner",
      userId,
      ...(args.openingId ? { openingId: args.openingId as Id<"jobs"> } : {}),
      ...(args.applicationId ? { applicationId: args.applicationId as Id<"applications"> } : {}),
      ...(args.linkId ? { linkId: args.linkId as Id<"linkVault"> } : {}),
      fromName: args.fromName,
      text: args.text.slice(0, 1000),
      inReplyTo: args.inReplyTo,
      createdAt: now,
    });
    await notifyPlanner(
      ctx,
      userId,
      `Message from ${args.fromName}`,
      args.text,
      args.openingId ? (args.openingId as Id<"jobs">) : undefined,
    );
    const answer = { ok: true, messageId: id as string };
    await remember(ctx, args.idempotencyKey, "messages", answer);
    return answer;
  },
});

/** TA-W5: Incremental mid-week schedule changes — updates only changed slots & notifies only affected TAs. */
export const plannerApplyWeekChanges = internalMutation({
  args: {
    idempotencyKey: v.string(),
    actorId: v.string(),
    week: v.number(),
    sentBy: v.string(),
    changeSummary: v.string(),
    affectedTaIds: v.array(v.string()),
    upserts: v.array(
      v.object({
        date: v.string(),
        taUserId: v.string(),
        openingId: v.string(),
        plannerWorkType: v.string(),
        taWorkType: v.union(v.literal("100%"), v.literal("Add-on"), v.literal("Follow-up")),
        strategyIds: v.array(v.string()),
        targets: v.object({ links: v.number(), cvs: v.number(), calls: v.number() }),
        focusNote: v.optional(v.string()),
      }),
    ),
    removals: v.optional(
      v.array(
        v.object({
          date: v.string(),
          taUserId: v.string(),
          openingId: v.string(),
        }),
      ),
    ),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const today = workdayDate(now);
    const existing = await ctx.db
      .query("plannerWeekSlots")
      .withIndex("by_week", (q) => q.eq("week", args.week))
      .collect();

    for (const rem of args.removals ?? []) {
      const hit = existing.find(
        (s) => s.date === rem.date && String(s.userId) === rem.taUserId && String(s.openingId) === rem.openingId,
      );
      if (hit) await ctx.db.delete(hit._id);
    }

    for (const slot of args.upserts) {
      const userId = slot.taUserId as Id<"users">;
      const openingId = slot.openingId as Id<"jobs">;
      const hit = existing.find(
        (s) => s.date === slot.date && String(s.userId) === slot.taUserId && String(s.openingId) === slot.openingId,
      );
      const doc = {
        week: args.week,
        date: slot.date,
        userId,
        openingId,
        plannerWorkType: slot.plannerWorkType,
        taWorkType: slot.taWorkType,
        strategyIds: slot.strategyIds,
        targets: slot.targets,
        focusNote: slot.focusNote,
        sentBy: args.sentBy,
        sentAt: now,
      };
      if (hit) await ctx.db.patch(hit._id, doc);
      else await ctx.db.insert("plannerWeekSlots", doc);

      await ensureJobSeat(ctx, openingId, userId, args.actorId as Id<"users">, "supporting_recruiter", slot.taWorkType);

      const targetRow = await ctx.db
        .query("taTargets")
        .withIndex("by_jobId_userId", (q) => q.eq("jobId", openingId).eq("userId", userId))
        .first();
      if (targetRow) {
        await ctx.db.patch(targetRow._id, {
          linksPerDay: slot.targets.links,
          cvsPerDay: slot.targets.cvs,
          callsPerDay: slot.targets.calls,
          setBy: args.actorId as Id<"users">,
          updatedAt: now,
        });
      } else {
        await ctx.db.insert("taTargets", {
          jobId: openingId,
          userId,
          linksPerDay: slot.targets.links,
          cvsPerDay: slot.targets.cvs,
          callsPerDay: slot.targets.calls,
          setBy: args.actorId as Id<"users">,
          updatedAt: now,
        });
      }

      if (slot.date === today) {
        const wd = await ctx.db
          .query("taWorkdays")
          .withIndex("by_user_date", (q) => q.eq("userId", userId).eq("date", today))
          .first();
        if (wd && !wd.finishedAt && !wd.jobs.some((j) => j.jobId === openingId)) {
          await ctx.db.patch(wd._id, {
            jobs: [
              ...wd.jobs,
              {
                jobId: openingId,
                workType: slot.taWorkType,
                addedAt: now,
                modeHistory: [{ at: now, workType: slot.taWorkType }],
              },
            ],
          });
        }
      }
    }

    for (const taId of [...new Set(args.affectedTaIds)]) {
      await notifyPlanner(ctx, taId as Id<"users">, `Week ${args.week} schedule updated`, args.changeSummary);
    }

    const answer = { ok: true, upserted: args.upserts.length, removed: (args.removals ?? []).length };
    await remember(ctx, args.idempotencyKey, `week-${args.week}-changes`, answer);
    return answer;
  },
});

/** TA-W6: Sync strategy matrix assignments for an opening and notify assigned TAs. */
export const plannerSyncStrategies = internalMutation({
  args: {
    idempotencyKey: v.string(),
    actorId: v.string(),
    openingId: v.string(),
    strategies: v.array(
      v.object({
        strategyId: v.string(),
        strategyName: v.string(),
        selected: v.boolean(),
        notApplicable: v.optional(v.boolean()),
        assignedTaIds: v.optional(v.array(v.string())),
        note: v.optional(v.string()),
      }),
    ),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const jobId = args.openingId as Id<"jobs">;
    const job = await ctx.db.get(jobId);
    if (!job) throw new Error("Opening not found");

    const notified = new Set<string>();
    for (const st of args.strategies) {
      const stratId = st.strategyId as Id<"strategies">;
      const existing = await ctx.db
        .query("strategyAssignments")
        .withIndex("by_opening_strategy", (q) => q.eq("openingId", jobId).eq("strategyId", stratId))
        .first();
      const acks = (st.assignedTaIds ?? []).map((id) => ({
        taId: id as Id<"users">,
        assignedAt: now,
        acceptedAt: null as number | null,
      }));
      if (existing) {
        await ctx.db.patch(existing._id, {
          strategyName: st.strategyName,
          selected: st.selected,
          notApplicable: st.notApplicable ?? false,
          assignedAt: now,
          assignedBy: args.actorId as Id<"users">,
          byRole: "ta_lead",
          ...(st.note !== undefined ? { note: st.note } : {}),
          ...(acks.length ? { acknowledgements: acks } : {}),
        });
      } else {
        await ctx.db.insert("strategyAssignments", {
          openingId: jobId,
          strategyId: stratId,
          strategyName: st.strategyName,
          doneBy: [],
          acknowledgements: acks,
          assignedAt: now,
          assignedBy: args.actorId as Id<"users">,
          byRole: "ta_lead",
          selected: st.selected,
          notApplicable: st.notApplicable ?? false,
          doneAt: null,
          note: st.note ?? null,
          proofs: [],
          submittedAt: null,
          submittedBy: null,
        });
      }
      if (st.selected) {
        for (const taId of st.assignedTaIds ?? []) {
          if (!notified.has(taId)) {
            notified.add(taId);
            await notifyPlanner(ctx, taId as Id<"users">, `Strategy assigned on ${job.title}`, st.strategyName, jobId);
          }
        }
      }
    }

    const answer = { ok: true, openingId: args.openingId, synced: args.strategies.length };
    await remember(ctx, args.idempotencyKey, "strategies", answer);
    return answer;
  },
});

/** TA-W9: Per-candidate management actions (ask_ta, request_cv_reupload, edit_facts, move_opening, withdraw, change_credit). */
export const plannerApplicationAction = internalMutation({
  args: {
    idempotencyKey: v.string(),
    actorId: v.string(),
    applicationId: v.string(),
    action: v.union(
      v.literal("ask_ta"),
      v.literal("request_cv_reupload"),
      v.literal("edit_facts"),
      v.literal("move_opening"),
      v.literal("withdraw"),
      v.literal("change_credit"),
    ),
    note: v.optional(v.string()),
    fromName: v.optional(v.string()),
    facts: v.optional(
      v.object({
        expectedSalary: v.optional(v.string()),
        currentSalary: v.optional(v.string()),
        noticePeriod: v.optional(v.string()),
        location: v.optional(v.string()),
      }),
    ),
    targetOpeningId: v.optional(v.string()),
    newOwnerTaId: v.optional(v.string()),
    reason: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const appId = args.applicationId as Id<"applications">;
    const app = await ctx.db.get(appId);
    if (!app) throw new Error("Application not found");
    const actor = args.actorId as Id<"users">;

    const appendReviewNote = (text: string) => [
      ...(app.reviewNotes ?? []),
      { id: `pl_${now}`, at: now, note: text, by: actor, byRole: "ta_lead" },
    ];

    if (args.action === "ask_ta" || args.action === "request_cv_reupload") {
      const text =
        args.note?.trim() ||
        (args.action === "request_cv_reupload"
          ? "Please re-upload an updated formatted CV for this candidate."
          : "Please check this candidate.");
      await ctx.db.patch(appId, { reviewNotes: appendReviewNote(text) });
      if (app.ownerTaId) {
        await ctx.db.insert("plannerMessages", {
          direction: "from_planner",
          userId: app.ownerTaId,
          openingId: app.jobId,
          applicationId: appId,
          fromName: args.fromName || "TA Lead",
          text: text.slice(0, 1000),
          createdAt: now,
        });
        await notifyPlanner(
          ctx,
          app.ownerTaId,
          args.action === "request_cv_reupload"
            ? `CV re-upload requested: ${app.candidateName ?? "Candidate"}`
            : `Question on ${app.candidateName ?? "Candidate"}`,
          text,
          app.jobId,
        );
      }
    } else if (args.action === "edit_facts" && args.facts) {
      const history = [...(app.salaryNoticeEditHistory ?? [])];
      const patch: Record<string, unknown> = {};
      const editedAt = new Date(now).toISOString();
      const recordChange = (field: string, oldVal: unknown, newVal: string | undefined) => {
        if (newVal === undefined || newVal === String(oldVal ?? "")) return;
        history.push({ field, oldValue: String(oldVal ?? ""), newValue: newVal, editedBy: actor, editedAt });
        patch[field] = newVal;
      };
      recordChange("expectedSalary", (app as Record<string, unknown>).expectedSalary, args.facts.expectedSalary);
      recordChange("currentSalary", (app as Record<string, unknown>).currentSalary, args.facts.currentSalary);
      recordChange("noticePeriod", (app as Record<string, unknown>).noticePeriod, args.facts.noticePeriod);
      recordChange("location", (app as Record<string, unknown>).location, args.facts.location);
      patch.salaryNoticeEditHistory = history;
      await ctx.db.patch(appId, patch as never);
    } else if (args.action === "move_opening") {
      if (!args.targetOpeningId) throw new Error("targetOpeningId is required for move_opening");
      const targetJobId = args.targetOpeningId as Id<"jobs">;
      await ctx.db.patch(appId, {
        jobId: targetJobId,
        reviewNotes: appendReviewNote(args.reason || `Moved to opening ${args.targetOpeningId} from Capacity Planner.`),
      });
      if (app.ownerTaId) {
        await notifyPlanner(ctx, app.ownerTaId, `Candidate moved: ${app.candidateName ?? "Candidate"}`, args.reason || "Moved to another opening.", targetJobId);
      }
    } else if (args.action === "withdraw") {
      await executeStageTransition(ctx, {
        applicationId: appId,
        targetStage: "rejected",
        actorId: args.actorId,
        reason: args.reason || "Withdrawn in Capacity Planner",
        bypassRoleCheck: true,
      });
    } else if (args.action === "change_credit") {
      if (!args.newOwnerTaId) throw new Error("newOwnerTaId is required for change_credit");
      const prevOwner = app.ownerTaId;
      const nextOwner = args.newOwnerTaId as Id<"users">;
      await ctx.db.patch(appId, {
        ownerTaId: nextOwner,
        reviewNotes: appendReviewNote(args.reason || "Candidate credit updated from Capacity Planner."),
      });
      if (prevOwner && prevOwner !== nextOwner) {
        await notifyPlanner(ctx, prevOwner, `Credit updated: ${app.candidateName ?? "Candidate"}`, args.reason || "Reassigned in Capacity Planner.", app.jobId);
      }
      await notifyPlanner(ctx, nextOwner, `Credited candidate: ${app.candidateName ?? "Candidate"}`, args.reason || "Assigned in Capacity Planner.", app.jobId);
    }

    const answer = { ok: true, applicationId: args.applicationId, action: args.action };
    await remember(ctx, args.idempotencyKey, `app-${args.action}`, answer);
    return answer;
  },
});

/** TA-W11: Lane-2 operational auto-relay from Ops (via Capacity Planner) to TA System. */
export const plannerOpsRelay = internalMutation({
  args: {
    idempotencyKey: v.string(),
    actorId: v.string(),
    eventType: v.union(
      v.literal("ad.updated"),
      v.literal("set.dispatched"),
      v.literal("set.client_answered"),
      v.literal("cv.client_owned"),
      v.literal("interview.booked"),
      v.literal("interview.outcome"),
      v.literal("reference.requested"),
      v.literal("offer.made"),
      v.literal("offer.accepted"),
      v.literal("offer.declined"),
      v.literal("placement.created"),
      v.literal("placement.outcome"),
    ),
    payload: v.any(),
  },
  handler: async (ctx, args): Promise<Record<string, unknown>> => {
    const p = (args.payload ?? {}) as Record<string, unknown>;
    const subKey = `${args.idempotencyKey}:relay`;
    let result: unknown = { ok: true };

    if (args.eventType === "ad.updated") {
      result = await ctx.runMutation(internal.integrations.opsWrite.opsAdChannel, {
        idempotencyKey: subKey,
        openingId: String(p.openingId ?? ""),
        channel: String(p.channel ?? "LinkedIn"),
        state: typeof p.state === "string" ? p.state : undefined,
        url: typeof p.url === "string" ? p.url : undefined,
        applyAlias: typeof p.applyAlias === "string" ? p.applyAlias : undefined,
        postedAt: typeof p.postedAt === "number" ? p.postedAt : undefined,
        liveAt: typeof p.liveAt === "number" ? p.liveAt : undefined,
        closedAt: typeof p.closedAt === "number" ? p.closedAt : undefined,
        cost: typeof p.cost === "number" ? p.cost : undefined,
      });
    } else if (args.eventType === "set.dispatched") {
      result = await ctx.runMutation(internal.integrations.opsWrite.opsClientSetSent, {
        idempotencyKey: subKey,
        roundId: String(p.roundId ?? ""),
        sentAt: typeof p.sentAt === "number" ? p.sentAt : Date.now(),
        receivedAt: typeof p.receivedAt === "number" ? p.receivedAt : undefined,
        sentTo: Array.isArray(p.sentTo) ? (p.sentTo as string[]) : undefined,
      });
    } else if (args.eventType === "set.client_answered") {
      result = await ctx.runMutation(internal.integrations.opsWrite.opsClientDecision, {
        idempotencyKey: subKey,
        actorId: args.actorId,
        applicationId: String(p.applicationId ?? ""),
        decision: (p.decision === "shortlisted" || p.decision === "hold" ? p.decision : "rejected") as "shortlisted" | "rejected" | "hold",
        reason: String(p.reason ?? "Client decision recorded by Ops"),
        reviewedByName: typeof p.reviewedByName === "string" ? p.reviewedByName : undefined,
        decidedAt: typeof p.decidedAt === "number" ? p.decidedAt : undefined,
      });
    } else if (args.eventType === "cv.client_owned") {
      result = await ctx.runMutation(internal.integrations.opsWrite.opsClientOwned, {
        idempotencyKey: subKey,
        actorId: args.actorId,
        applicationId: String(p.applicationId ?? ""),
        claimedAt: typeof p.claimedAt === "number" ? p.claimedAt : Date.now(),
        because: typeof p.because === "string" ? p.because : undefined,
      });
    } else if (args.eventType === "interview.booked") {
      result = await ctx.runMutation(internal.integrations.opsWrite.opsCreateInterview, {
        idempotencyKey: subKey,
        actorId: args.actorId,
        applicationId: String(p.applicationId ?? ""),
        scheduledAt: typeof p.scheduledAt === "number" ? p.scheduledAt : Date.now(),
        round: typeof p.round === "number" ? p.round : undefined,
        interviewFormat: typeof p.interviewFormat === "string" ? p.interviewFormat : undefined,
        interviewers: Array.isArray(p.interviewers) ? (p.interviewers as string[]) : undefined,
        whereOrLink: typeof p.whereOrLink === "string" ? p.whereOrLink : undefined,
      });
    } else if (args.eventType === "interview.outcome") {
      result = await ctx.runMutation(internal.integrations.opsWrite.opsInterviewOutcome, {
        idempotencyKey: subKey,
        interviewId: String(p.interviewId ?? ""),
        what: (p.what === "attendance" || p.what === "cancel" ? p.what : "client-decision") as "attendance" | "cancel" | "client-decision",
        outcome: typeof p.outcome === "string" ? p.outcome : undefined,
        decision: typeof p.decision === "string" ? p.decision : undefined,
        reason: typeof p.reason === "string" ? p.reason : undefined,
        at: typeof p.at === "number" ? p.at : undefined,
      });
    } else if (args.eventType === "reference.requested") {
      result = await ctx.runMutation(internal.integrations.opsWrite.opsReferenceRequest, {
        idempotencyKey: subKey,
        applicationId: String(p.applicationId ?? ""),
        requestedAt: typeof p.requestedAt === "number" ? p.requestedAt : undefined,
      });
    } else if (args.eventType === "offer.made" || args.eventType === "offer.accepted" || args.eventType === "offer.declined") {
      const appId = String(p.applicationId ?? "") as Id<"applications">;
      const app = await ctx.db.get(appId);
      if (!app) throw new Error("Application not found for offer relay");
      const now = Date.now();
      const existingOffer = await ctx.db
        .query("offers")
        .withIndex("by_applicationId", (q) => q.eq("applicationId", appId))
        .first();
      const status =
        args.eventType === "offer.accepted"
          ? ("accepted" as const)
          : args.eventType === "offer.declined"
            ? ("declined" as const)
            : ("pending" as const);
      let offerId: Id<"offers">;
      if (existingOffer) {
        await ctx.db.patch(existingOffer._id, {
          status,
          ...(typeof p.offeredSalary === "number" ? { offeredSalary: p.offeredSalary } : {}),
          ...(typeof p.declineReason === "string" ? { declineReason: p.declineReason } : {}),
          ...(status !== "pending" ? { candidateResponseAt: now } : {}),
        });
        offerId = existingOffer._id;
      } else {
        offerId = await ctx.db.insert("offers", {
          applicationId: appId,
          jobId: app.jobId,
          candidateId: app.candidateId,
          offeredSalary: typeof p.offeredSalary === "number" ? p.offeredSalary : 0,
          offeredSalaryCurrency: typeof p.currency === "string" ? p.currency : "LKR",
          salaryBasis: p.salaryBasis === "annual" ? "annual" : "monthly",
          contractTerms: typeof p.packageText === "string" ? p.packageText : undefined,
          status,
          aiCallConfirmation: false,
          madeBy: args.actorId as Id<"users">,
          createdAt: now,
        });
      }
      if (args.eventType === "offer.made") {
        await executeStageTransition(ctx, {
          applicationId: appId,
          targetStage: "offer",
          actorId: args.actorId,
          reason: "Offer recorded by Ops (relayed via Capacity Planner)",
          bypassRoleCheck: true,
        });
      } else if (args.eventType === "offer.declined") {
        await executeStageTransition(ctx, {
          applicationId: appId,
          targetStage: "rejected",
          actorId: args.actorId,
          reason: typeof p.declineReason === "string" ? p.declineReason : "Offer declined",
          bypassRoleCheck: true,
        });
      }
      if (app.ownerTaId) {
        await notifyPlanner(ctx, app.ownerTaId, `Offer ${status}: ${app.candidateName ?? "Candidate"}`, `Relayed from Ops via Capacity Planner.`, app.jobId);
      }
      result = { ok: true, offerId: offerId as string, status };
    } else if (args.eventType === "placement.created") {
      const appId = String(p.applicationId ?? "") as Id<"applications">;
      const app = await ctx.db.get(appId);
      if (!app) throw new Error("Application not found for placement relay");
      const now = Date.now();
      let offer = await ctx.db
        .query("offers")
        .withIndex("by_applicationId", (q) => q.eq("applicationId", appId))
        .first();
      if (!offer) {
        const oid = await ctx.db.insert("offers", {
          applicationId: appId,
          jobId: app.jobId,
          candidateId: app.candidateId,
          offeredSalary: typeof p.placedSalary === "number" ? p.placedSalary : 0,
          offeredSalaryCurrency: typeof p.currency === "string" ? p.currency : "LKR",
          salaryBasis: p.salaryBasis === "annual" ? "annual" : "monthly",
          status: "accepted",
          aiCallConfirmation: false,
          madeBy: args.actorId as Id<"users">,
          createdAt: now,
        });
        offer = await ctx.db.get(oid);
      }
      const joinDate = typeof p.joinDate === "string" ? p.joinDate : new Date(now).toISOString().slice(0, 10);
      const placementId = await ctx.db.insert("placements", {
        applicationId: appId,
        jobId: app.jobId,
        candidateId: app.candidateId,
        offerId: offer!._id,
        placedBy: app.ownerTaId ?? (args.actorId as Id<"users">),
        sourceChannel: "manual_upload",
        joinDate,
        placedSalary: typeof p.placedSalary === "number" ? p.placedSalary : offer!.offeredSalary,
        placedSalaryCurrency: typeof p.currency === "string" ? p.currency : offer!.offeredSalaryCurrency,
        invoiceSent: false,
        placementSnippetSent: false,
        createdAt: now,
      });
      await executeStageTransition(ctx, {
        applicationId: appId,
        targetStage: "placed",
        actorId: args.actorId,
        reason: "Placement confirmed by Ops (relayed via Capacity Planner)",
        bypassRoleCheck: true,
      });
      if (app.ownerTaId) {
        await notifyPlanner(ctx, app.ownerTaId, `Placement confirmed: ${app.candidateName ?? "Candidate"}`, `Join date: ${joinDate}`, app.jobId);
      }
      result = { ok: true, placementId: placementId as string };
    } else if (args.eventType === "placement.outcome") {
      result = await ctx.runMutation(internal.integrations.opsWrite.opsPlacementOutcome, {
        idempotencyKey: subKey,
        placementId: String(p.placementId ?? ""),
        what: (p.what as "join-date" | "no-show" | "cancel" | "left" | "invoice-state") ?? "join-date",
        joinDateMs: typeof p.joinDateMs === "number" ? p.joinDateMs : undefined,
        reason: typeof p.reason === "string" ? p.reason : undefined,
        at: typeof p.at === "number" ? p.at : undefined,
        invoiceNumber: typeof p.invoiceNumber === "string" ? p.invoiceNumber : undefined,
        amount: typeof p.amount === "number" ? p.amount : undefined,
      });
    }

    const answer: Record<string, unknown> = { ok: true, eventType: args.eventType, result };
    await remember(ctx, args.idempotencyKey, `relay-${args.eventType}`, answer);
    return answer;
  },
});
