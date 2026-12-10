/**
 * Capacity Planner filtered read queries (strictly read-only).
 *
 * Unlike `/integrations/v1/tables/*` (unfiltered table dumps), these queries use
 * Convex indexes so the Capacity Planner Hub can read live workdays, screened
 * shortlist candidates (`second_shortlist`), links, strategies, and events
 * without scanning 78,000+ candidate rows.
 */

import { v } from "convex/values";
import { internalQuery } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";

export function toPlannerPerson(user: Doc<"users">) {
  return {
    taUserId: user._id as string,
    fullName: user.fullName,
    email: user.email.trim().toLowerCase(),
    initials: user.initials ?? "",
    role: user.role,
    taRole: user.taRole ?? null,
    isActive: user.isActive,
    createdAt: user.createdAt,
    workCountry: user.workCountry ?? "Sri Lanka",
    timeZone: user.timeZone ?? "Asia/Colombo",
  };
}

export function toPlannerOpening(
  job: Doc<"jobs">,
  opts: { placedCount: number; briefMarkdown: string; workingStagesByTa: Record<string, string> },
) {
  return {
    openingId: job._id as string,
    jobOrderNumber: job.jobOrderNumber ?? "",
    positionCode: job.positionCode ?? "",
    title: job.title,
    taClientId: (job.clientId as string | undefined) ?? "",
    clientName: job.clientName,
    status: job.status,
    positionStatus: job.positionStatus ?? job.status,
    priorityTier: job.priorityTier ?? "P3",
    primaryRecruiterId: job.primaryRecruiterId as string,
    supportingRecruiterIds: (job.supportingRecruiterIds ?? []).map((id) => id as string),
    assignedTaIds: (job.assignedTaIds ?? []).map((id) => id as string),
    taLeadId: (job.taLeadId as string | undefined) ?? null,
    workingStagesByTa: opts.workingStagesByTa,
    salaryMin: job.salaryMin ?? null,
    salaryMax: job.salaryMax ?? null,
    salaryCurrency: job.salaryCurrency ?? "LKR",
    packageNotes: job.packageNotes ?? "",
    country: job.location,
    headcount: job.headcount ?? 1,
    workLocations: (job.workLocations ?? []).map((loc) => ({
      id: loc.id,
      name: loc.name,
      vacancies: loc.vacancies,
      archived: Boolean(loc.archived),
    })),
    placedCount: opts.placedCount,
    jdStatus: job.jdStatus ?? "draft",
    jdApprovedAt: job.jdApprovedAt ?? null,
    briefMarkdown: opts.briefMarkdown,
    requirementReceivedAt: job.requirementReceivedAt ?? null,
    assignedAt: job.assignedAt ?? null,
    closedAt: job.closedAt ?? null,
    updatedAt: job.updatedAt,
  };
}

export const plannerPeople = internalQuery({
  args: { activeOnly: v.optional(v.boolean()) },
  handler: async (ctx, args) => {
    const users = await ctx.db.query("users").take(500);
    const filtered = args.activeOnly ? users.filter((u) => u.isActive) : users;
    return filtered.map(toPlannerPerson);
  },
});

export const plannerOpenings = internalQuery({
  args: { status: v.optional(v.string()), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const cap = Math.min(Math.max(1, args.limit ?? 200), 300);
    const raw = args.status
      ? await ctx.db
          .query("jobs")
          .withIndex("by_status", (q) => q.eq("status", args.status as Doc<"jobs">["status"]))
          .order("desc")
          .take(cap)
      : await ctx.db.query("jobs").order("desc").take(cap);
    const live = raw.filter((j) => !j.binnedAt && !j.deletingAt);

    return Promise.all(
      live.map(async (job) => {
        const [assignments, placedApps, brief] = await Promise.all([
          ctx.db.query("jobAssignments").withIndex("by_jobId", (q) => q.eq("jobId", job._id)).take(40),
          ctx.db
            .query("applications")
            .withIndex("by_job_stage", (q) => q.eq("jobId", job._id).eq("currentStage", "placed"))
            .take(50),
          job.briefId ? ctx.db.get(job.briefId).catch(() => null) : Promise.resolve(null),
        ]);
        const workingStagesByTa: Record<string, string> = {};
        for (const a of assignments) {
          if (a.isActive && a.workingStage) workingStagesByTa[a.userId as string] = a.workingStage;
        }
        return toPlannerOpening(job, {
          placedCount: placedApps.filter((a) => a.isActive !== false).length,
          briefMarkdown: brief && "notesMarkdown" in brief ? brief.notesMarkdown : "",
          workingStagesByTa,
        });
      }),
    );
  },
});

export const plannerWorkdays = internalQuery({
  args: { date: v.string() },
  handler: async (ctx, args) => {
    const days = await ctx.db
      .query("taWorkdays")
      .withIndex("by_date", (q) => q.eq("date", args.date))
      .take(100);

    return Promise.all(
      days.map(async (day) => {
        const jobs = await Promise.all(
          day.jobs.map(async (entry) => {
            const [checklist, target, activities] = await Promise.all([
              ctx.db
                .query("taWorkdayChecklists")
                .withIndex("by_workday_job", (q) => q.eq("workdayId", day._id).eq("jobId", entry.jobId))
                .first(),
              ctx.db
                .query("taTargets")
                .withIndex("by_jobId_userId", (q) => q.eq("jobId", entry.jobId).eq("userId", day.userId))
                .first(),
              ctx.db
                .query("taWorkdayActivity")
                .withIndex("by_workday_job", (q) => q.eq("workdayId", day._id).eq("jobId", entry.jobId))
                .take(500),
            ]);
            const linksAdded = activities.filter((a) => a.kind === "link").length;
            const cvsUploaded = activities.filter((a) => a.kind === "cv" || a.kind === "shortlist").length;
            return {
              openingId: entry.jobId as string,
              workType: entry.workType,
              carried: Boolean(entry.carried),
              targets: {
                links: target?.linksPerDay ?? 0,
                cvs: target?.cvsPerDay ?? 0,
                calls: 0,
              },
              actuals: {
                linksAdded,
                cvsUploaded,
              },
              eodSentAt: (checklist?.view as { eodSentAt?: number } | undefined)?.eodSentAt ?? null,
            };
          }),
        );
        return {
          taUserId: day.userId as string,
          date: day.date,
          startedAt: day.startedAt,
          finishedAt: day.finishedAt ?? null,
          closureReason: day.closureReason ?? null,
          jobs,
        };
      }),
    );
  },
});

export const plannerLinks = internalQuery({
  args: { openingId: v.string(), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const jobId = ctx.db.normalizeId("jobs", args.openingId);
    if (!jobId) return { items: [], nextCursor: null };
    const cap = Math.min(Math.max(1, args.limit ?? 200), 500);
    const rows = await ctx.db
      .query("linkVault")
      .withIndex("by_opening", (q) => q.eq("openingId", jobId))
      .order("desc")
      .take(cap);
    return {
      items: rows.map((r) => ({
        linkId: r._id as string,
        openingId: r.openingId as string,
        addedByTaId: r.addedBy as string,
        linkedinUrl: r.linkedinUrl,
        candidateName: r.name ?? "",
        currentTitle: r.title ?? "",
        currentCompany: r.company ?? "",
        sourcingChannel: r.sourcingChannel,
        outcome: r.outcome,
        outcomeAt: r.outcomeAt ?? null,
        isEyeMarked: r.isEyeMarked,
        isAddOn: Boolean(r.isAddOn),
        candidateId: (r.candidateId as string | null | undefined) ?? null,
        taNotes: r.taNotes ?? [],
        leadNotes: r.leadNotes ?? [],
        createdAt: r.createdAt,
      })),
      nextCursor: null,
    };
  },
});

export const plannerApplications = internalQuery({
  args: {
    openingId: v.optional(v.string()),
    stage: v.optional(v.string()),
    since: v.optional(v.number()),
    limit: v.optional(v.number()),
  },
  handler: async (ctx, args) => {
    const cap = Math.min(Math.max(1, args.limit ?? 200), 400);
    let apps: Doc<"applications">[] = [];
    if (args.openingId) {
      const jobId = ctx.db.normalizeId("jobs", args.openingId);
      if (!jobId) return { items: [], nextCursor: null };
      apps = args.stage
        ? await ctx.db
            .query("applications")
            .withIndex("by_job_stage", (q) =>
              q.eq("jobId", jobId).eq("currentStage", args.stage as Doc<"applications">["currentStage"]),
            )
            .order("desc")
            .take(cap)
        : await ctx.db.query("applications").withIndex("by_jobId", (q) => q.eq("jobId", jobId)).order("desc").take(cap);
    } else if (args.stage) {
      apps = await ctx.db
        .query("applications")
        .withIndex("by_stage", (q) => q.eq("currentStage", args.stage as Doc<"applications">["currentStage"]))
        .order("desc")
        .take(cap);
    } else {
      apps = await ctx.db.query("applications").order("desc").take(cap);
    }

    const filtered = apps.filter(
      (a) => a.isActive !== false && (!args.since || (a.lastStageChangedAt ?? 0) >= args.since),
    );

    const items = await Promise.all(
      filtered.map(async (app) => {
        const cand = await ctx.db.get(app.candidateId).catch(() => null);
        const cvUploadId = (app.cvFileId ?? app.candidateCvUploadId) as Id<"cvUploads"> | undefined;
        const upload = cvUploadId ? await ctx.db.get(cvUploadId).catch(() => null) : null;
        return {
          applicationId: app._id as string,
          candidateId: app.candidateId as string,
          openingId: app.jobId as string,
          workLocationId: app.workLocationId ?? null,
          fullName: app.candidateName ?? cand?.fullName ?? "",
          email: app.candidateEmail ?? cand?.email ?? "",
          phone: app.candidatePhone ?? cand?.phone ?? "",
          linkedinUrl: cand?.linkedinUrl ?? null,
          currentJobTitle: app.candidateTitle ?? cand?.currentJobTitle ?? "",
          currentEmployer: cand?.currentEmployer ?? "",
          totalExperienceYears: app.candidateExperience ?? cand?.totalExperienceYears ?? null,
          location: cand?.location ?? "",
          currentSalary: app.candidateCurrentSalary ?? cand?.currentSalary ?? null,
          currentSalaryCurrency: cand?.currentSalaryCurrency ?? "LKR",
          expectedSalary: app.candidateExpectedSalary ?? cand?.expectedSalary ?? null,
          expectedSalaryCurrency: cand?.expectedSalaryCurrency ?? "LKR",
          noticePeriodDays: app.candidateNoticePeriodDays ?? null,
          sourcedByTaId: (app.ownerTaId as string | undefined) ?? null,
          scoopByTaId: app.scoopByUserId ?? null,
          sourceChannel: app.sourceChannel,
          taSourcingChannel: app.taSourcingChannel ?? null,
          currentStage: app.currentStage,
          numericRating: app.rating ?? null,
          aiMatchScore: app.aiMatchScore ?? null,
          taMatchScore: app.taMatchScore ?? null,
          taMatchReason: app.taMatchReason ?? null,
          taNotes: app.taNotes ?? [],
          reviewNotes: app.reviewNotes ?? [],
          cvUploadId: (cvUploadId as string | undefined) ?? null,
          cvFileName: upload?.fileName ?? app.cvFileName ?? null,
          cvFileHash: upload?.fileHash ?? null,
          hasPreparedCv: Boolean(cvUploadId),
          isAddOn: Boolean(app.isAddOn),
          backupForApplicationId: (app.backupForApplicationId as string | undefined) ?? null,
          clientOwnedAt: app.clientOwnedAt ?? null,
          rejectReason: app.rejectReason ?? app.secondRejectReason ?? null,
          droppedOutReason: app.droppedOutReason ?? null,
          shortlistedAt: app.shortlistedAt ?? null,
          setNumber: app.setNumber ?? null,
          lastStageChangedAt: app.lastStageChangedAt,
        };
      }),
    );

    return { items, nextCursor: null };
  },
});

export const plannerStrategies = internalQuery({
  args: { openingId: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const catalog = await ctx.db
      .query("strategies")
      .withIndex("by_active", (q) => q.eq("active", true))
      .take(200);

    let assignments: Doc<"strategyAssignments">[] = [];
    if (args.openingId) {
      const jobId = ctx.db.normalizeId("jobs", args.openingId);
      if (jobId) {
        assignments = await ctx.db
          .query("strategyAssignments")
          .withIndex("by_opening", (q) => q.eq("openingId", jobId))
          .take(200);
      }
    }

    return {
      catalog: catalog.map((s) => ({
        strategyId: s._id as string,
        name: s.name,
        group: s.group ?? null,
        sortOrder: s.sortOrder,
        active: s.active,
      })),
      assignments: assignments.map((a) => ({
        openingId: a.openingId as string,
        strategyId: a.strategyId as string,
        strategyName: a.strategyName,
        selected: Boolean(a.selected),
        notApplicable: a.notApplicable,
        doneByTaIds: a.doneBy.map((id) => id as string),
        acknowledgements: (a.acknowledgements ?? []).map((ack) => ({
          taUserId: ack.taId as string,
          assignedAt: ack.assignedAt,
          acceptedAt: ack.acceptedAt,
        })),
        assignedAt: a.assignedAt ?? null,
        doneAt: a.doneAt ?? null,
        note: a.note ?? null,
        proofCount: a.proofs.length,
      })),
    };
  },
});

export const plannerEventsAfter = internalQuery({
  args: { after: v.optional(v.number()), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const after = args.after ?? 0;
    const cap = Math.min(Math.max(1, args.limit ?? 200), 500);
    const rows = await ctx.db
      .query("opsEvents")
      .withIndex("by_at", (q) => q.gt("at", after))
      .take(cap);
    const events = rows.map((row) => {
      let data: Record<string, unknown> = {};
      try {
        data = JSON.parse(row.data) as Record<string, unknown>;
      } catch {
        data = {};
      }
      return {
        eventId: row._id as string,
        type: row.type,
        origin: "ta" as const,
        at: row.at,
        openingId: row.openingId ?? null,
        applicationId: row.applicationId ?? null,
        data,
      };
    });
    const nextCursor = events.length > 0 ? String(events[events.length - 1].at) : String(after);
    return { events, nextCursor };
  },
});
