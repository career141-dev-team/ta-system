// convex/admin/dataExport.ts
//
// Strictly INTERNAL queries/mutations/actions for the admin-only Settings ->
// Export data page (/settings?tab=export). Never exposed publicly; only the
// Next.js server (after verifying user.role === "admin") calls these.

import { v } from "convex/values";
import { internalAction, internalMutation, internalQuery } from "../_generated/server";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";

const SHORTLISTED_STAGES = new Set([
  "ta_shortlist",
  "ai_call",
  "follow_up",
  "second_shortlist",
  "director_shortlist",
  "client_review",
  "interview",
  "offer",
  "placed",
]);

const DIRECTOR_STAGES = new Set([
  "director_shortlist",
  "client_review",
  "interview",
  "offer",
  "placed",
]);

const SELECTED_STAGES = new Set([
  "client_review",
  "interview",
  "offer",
  "placed",
]);

function matchesStageScope(stage: string, scope: string, taShortlistStatus?: string | null): boolean {
  if (scope === "all") return true;
  if (scope === "shortlisted") return SHORTLISTED_STAGES.has(stage) || taShortlistStatus === "shortlisted";
  if (scope === "director") return DIRECTOR_STAGES.has(stage);
  if (scope === "selected") return SELECTED_STAGES.has(stage);
  return true;
}

function deriveSource(app: Doc<"applications">): { category: string; code: string } {
  const code = (app.taSourcingChannel ?? "").trim().toUpperCase();
  const raw = (app.sourceChannel ?? "").trim().toLowerCase();

  if (app.movedFrom) {
    return { category: "Moved from Another Job", code: code || (app.movedFrom.copied ? "COPIED" : "MOVED") };
  }
  if (code === "SCOOP" || app.scoopFromUserId || app.scoopByUserId) {
    return { category: "Database / SCOOP", code: code || "SCOOP" };
  }
  if (code === "L" || code === "HH" || raw === "headhunting" || raw === "linkedin_search") {
    return { category: "LinkedIn Search / Headhunting (L)", code: code || "L" };
  }
  if (raw === "whatsapp" || code === "WA") return { category: "WhatsApp", code: code || "WA" };
  if (raw === "meta_campaign" || code === "FB" || code === "IM") return { category: "Meta Campaign", code: code || "FB" };
  if (raw === "email_campaign" || raw === "website" || code === "E") return { category: "Website / Email Campaign", code: code || "E" };
  if (raw === "workable") return { category: "Workable", code: code || "WORKABLE" };
  if (raw === "linkedin" || app.jobPostId) return { category: "LinkedIn Post", code: code || "LINKEDIN" };
  if (raw === "manual_upload" || code === "DA") return { category: "Manual Upload", code: code || "DA" };
  return { category: "Other", code: code || raw.toUpperCase() || "OTHER" };
}

function nameKey(raw: string): string {
  return raw.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function toMs(val: number | string | undefined): number | undefined {
  if (typeof val === "number" && Number.isFinite(val)) return val;
  if (typeof val === "string") {
    const parsed = Date.parse(val);
    if (Number.isFinite(parsed)) return parsed;
  }
  return undefined;
}

function inDateRange(app: Doc<"applications">, dateFromMs?: number, dateToMs?: number): boolean {
  if (dateFromMs === undefined && dateToMs === undefined) return true;
  const ts = app.shortlistedAt ?? app.taShortlistAt ?? toMs(app.createdAt);
  if (ts === undefined) return false;
  if (dateFromMs !== undefined && ts < dateFromMs) return false;
  if (dateToMs !== undefined && ts > dateToMs) return false;
  return true;
}

function appTaId(app: Doc<"applications">): string | null {
  return (app.ownerTaId ?? app.taShortlistById ?? app.secondShortlistById ?? null) as string | null;
}

/** Compact lists for the Settings -> Export data pickers. */
export const filterOptions = internalQuery({
  args: {},
  handler: async (ctx) => {
    const [jobs, users] = await Promise.all([
      ctx.db.query("jobs").take(600),
      ctx.db.query("users").take(400),
    ]);
    return {
      positions: jobs
        .filter((j) => !j.binnedAt)
        .map((j) => ({
          id: j._id as string,
          title: j.title,
          clientName: j.clientName,
          status: j.status,
          createdAt: j._creationTime,
        }))
        .sort((a, b) => `${a.clientName} ${a.title}`.localeCompare(`${b.clientName} ${b.title}`)),
      users: users
        .map((u) => ({
          id: u._id as string,
          fullName: u.fullName,
          email: u.email,
          role: u.taRole ?? u.role,
          isActive: u.isActive,
        }))
        .sort((a, b) => Number(b.isActive) - Number(a.isActive) || a.fullName.localeCompare(b.fullName)),
    };
  },
});

const filterArgs = {
  jobIds: v.array(v.string()),
  taIds: v.array(v.string()),
  stageScope: v.string(),
  sources: v.array(v.string()),
  dateFromMs: v.optional(v.number()),
  dateToMs: v.optional(v.number()),
  includeCvs: v.boolean(),
  includeLinks: v.boolean(),
};

/** Exact preview counts, source breakdown, and estimated ZIP size before downloading. */
export const previewExport = internalQuery({
  args: filterArgs,
  handler: async (ctx, args) => {
    const selectedJobs =
      args.jobIds.length > 0
        ? args.jobIds
        : (await ctx.db.query("jobs").withIndex("by_status", (q) => q.eq("status", "active")).take(500)).map((j) => j._id as string);

    const taSet = new Set(args.taIds);
    const sourceSet = new Set(args.sources);

    let positionsCount = 0;
    const companies = new Set<string>();
    const taSeen = new Set<string>();
    let totalApplications = 0;
    let shortlistedCount = 0;
    let directorShortlistedCount = 0;
    let linkedinLinksCount = 0;
    let cvsAvailable = 0;
    let cvsMissing = 0;
    let estimatedCvBytes = 0;
    const bySource: Record<string, number> = {};

    for (const rawJobId of selectedJobs) {
      const jobId = ctx.db.normalizeId("jobs", rawJobId);
      if (!jobId) continue;
      const job = await ctx.db.get(jobId);
      if (!job || job.binnedAt) continue;
      positionsCount++;
      if (job.clientName) companies.add(job.clientName.toLowerCase());

      const [assignments, apps, links] = await Promise.all([
        ctx.db.query("jobAssignments").withIndex("by_jobId", (q) => q.eq("jobId", jobId)).take(200),
        ctx.db.query("applications").withIndex("by_jobId", (q) => q.eq("jobId", jobId)).take(5000),
        args.includeLinks
          ? ctx.db.query("linkVault").withIndex("by_opening", (q) => q.eq("openingId", jobId)).take(5000)
          : Promise.resolve([] as Doc<"linkVault">[]),
      ]);

      for (const a of assignments) {
        if (taSet.size === 0 || taSet.has(a.userId as string)) taSeen.add(a.userId as string);
      }
      for (const l of links) {
        if (taSet.size === 0 || taSet.has(l.addedBy as string)) linkedinLinksCount++;
      }

      const filtered = apps.filter((app) => {
        if (!matchesStageScope(app.currentStage, args.stageScope, app.taShortlistStatus)) return false;
        if (!inDateRange(app, args.dateFromMs, args.dateToMs)) return false;
        const owner = appTaId(app);
        if (taSet.size > 0 && (!owner || !taSet.has(owner))) return false;
        const src = deriveSource(app);
        if (sourceSet.size > 0 && !sourceSet.has(src.category)) return false;
        return true;
      });

      const uploadIds: Id<"cvUploads">[] = [];
      for (const app of filtered) {
        totalApplications++;
        const owner = appTaId(app);
        if (owner) taSeen.add(owner);
        if (SHORTLISTED_STAGES.has(app.currentStage) || app.taShortlistStatus === "shortlisted") shortlistedCount++;
        if (DIRECTOR_STAGES.has(app.currentStage)) directorShortlistedCount++;
        const src = deriveSource(app);
        bySource[src.category] = (bySource[src.category] ?? 0) + 1;

        if (args.includeCvs) {
          const uploadId = app.candidateCvUploadId ?? app.cvFileId;
          if (uploadId) uploadIds.push(uploadId);
          else cvsMissing++;
        }
      }

      if (args.includeCvs && uploadIds.length > 0) {
        // Resolve file sizes in batches to estimate download size.
        for (let i = 0; i < uploadIds.length; i += 50) {
          const docs = await Promise.all(uploadIds.slice(i, i + 50).map((id) => ctx.db.get(id)));
          for (const d of docs) {
            if (d && (d.s3Key || d.storageId)) {
              cvsAvailable++;
              estimatedCvBytes += Number.isFinite(d.fileSize) && d.fileSize > 0 ? d.fileSize : 350_000;
            } else {
              cvsMissing++;
            }
          }
        }
      }
    }

    return {
      positionsCount,
      companiesCount: companies.size,
      tasCount: taSeen.size,
      totalApplications,
      shortlistedCount,
      directorShortlistedCount,
      linkedinLinksCount,
      cvsAvailable,
      cvsMissing,
      estimatedBytes: estimatedCvBytes + totalApplications * 1500 + positionsCount * 16_000,
      sourceBreakdown: Object.entries(bySource)
        .map(([source, count]) => ({ source, count }))
        .sort((a, b) => b.count - a.count),
    };
  },
});

/** Resolves all selected positions (defaults to active positions when empty). */
export const resolveJobIds = internalQuery({
  args: { jobIds: v.array(v.string()) },
  handler: async (ctx, args) => {
    if (args.jobIds.length > 0) {
      const out: string[] = [];
      for (const raw of args.jobIds) {
        const id = ctx.db.normalizeId("jobs", raw);
        if (!id) continue;
        const job = await ctx.db.get(id);
        if (job && !job.binnedAt) out.push(id as string);
      }
      return out;
    }
    const active = await ctx.db.query("jobs").withIndex("by_status", (q) => q.eq("status", "active")).take(500);
    return active.filter((j) => !j.binnedAt).map((j) => j._id as string);
  },
});

/** Full deterministic export bundle for ONE position (keeps Convex memory bounded). */
export const positionBundle = internalQuery({
  args: {
    jobId: v.string(),
    taIds: v.array(v.string()),
    stageScope: v.string(),
    sources: v.array(v.string()),
    dateFromMs: v.optional(v.number()),
    dateToMs: v.optional(v.number()),
    includeLinks: v.boolean(),
  },
  handler: async (ctx, args) => {
    const jobId = ctx.db.normalizeId("jobs", args.jobId);
    if (!jobId) return null;
    const job = await ctx.db.get(jobId);
    if (!job || job.binnedAt) return null;

    const [assignments, apps, posts, links, directorReviews, clientReviews] = await Promise.all([
      ctx.db.query("jobAssignments").withIndex("by_jobId", (q) => q.eq("jobId", jobId)).take(200),
      ctx.db.query("applications").withIndex("by_jobId", (q) => q.eq("jobId", jobId)).take(5000),
      ctx.db.query("jobPosts").withIndex("by_opening", (q) => q.eq("openingId", jobId)).take(200),
      args.includeLinks
        ? ctx.db.query("linkVault").withIndex("by_opening", (q) => q.eq("openingId", jobId)).take(5000)
        : Promise.resolve([] as Doc<"linkVault">[]),
      ctx.db.query("directorReviews").withIndex("by_jobId", (q) => q.eq("jobId", jobId)).take(2000),
      ctx.db.query("clientReviews").withIndex("by_jobId", (q) => q.eq("jobId", jobId)).take(2000),
    ]);

    // Company/client lookup by nameKey
    const client = job.clientName
      ? await ctx.db.query("clients").withIndex("by_nameKey", (q) => q.eq("nameKey", nameKey(job.clientName))).first()
      : null;

    // Collect referenced user ids
    const userIdSet = new Set<string>();
    if (job.taLeadId) userIdSet.add(job.taLeadId as string);
    for (const a of assignments) userIdSet.add(a.userId as string);
    for (const app of apps) {
      if (app.ownerTaId) userIdSet.add(app.ownerTaId as string);
      if (app.taShortlistById) userIdSet.add(app.taShortlistById as string);
      if (app.secondShortlistById) userIdSet.add(app.secondShortlistById as string);
      if (app.scoopByUserId) userIdSet.add(app.scoopByUserId);
      if (app.scoopFromUserId) userIdSet.add(app.scoopFromUserId as string);
    }
    for (const l of links) userIdSet.add(l.addedBy as string);

    const userMap = new Map<string, Doc<"users">>();
    const validUserIds = [...userIdSet];
    for (let i = 0; i < validUserIds.length; i += 50) {
      const batch = await Promise.all(
        validUserIds.slice(i, i + 50).map(async (raw) => {
          const id = ctx.db.normalizeId("users", raw);
          return id ? await ctx.db.get(id) : null;
        }),
      );
      for (const u of batch) if (u) userMap.set(u._id as string, u);
    }

    const userName = (id?: string | null) => (id ? userMap.get(id)?.fullName ?? id : "");
    const postMap = new Map(posts.map((p) => [p._id as string, p.title ?? p.channel ?? "Post"]));

    const dirByApp = new Map<string, Doc<"directorReviews">>();
    for (const r of directorReviews) dirByApp.set(r.applicationId as string, r);
    const cliByApp = new Map<string, Doc<"clientReviews">>();
    for (const r of clientReviews) cliByApp.set(r.applicationId as string, r);

    const taFilter = new Set(args.taIds);
    const sourceFilter = new Set(args.sources);

    const filteredApps = apps.filter((app) => {
      if (!matchesStageScope(app.currentStage, args.stageScope, app.taShortlistStatus)) return false;
      if (!inDateRange(app, args.dateFromMs, args.dateToMs)) return false;
      const owner = appTaId(app);
      if (taFilter.size > 0 && (!owner || !taFilter.has(owner))) return false;
      const src = deriveSource(app);
      if (sourceFilter.size > 0 && !sourceFilter.has(src.category)) return false;
      return true;
    });

    // Candidate records + CV upload metadata for filtered applications
    const candMap = new Map<string, Doc<"candidates">>();
    const candIds = [...new Set(filteredApps.map((a) => a.candidateId as string))];
    for (let i = 0; i < candIds.length; i += 50) {
      const batch = await Promise.all(
        candIds.slice(i, i + 50).map((id) => ctx.db.get(id as Id<"candidates">)),
      );
      for (const c of batch) if (c) candMap.set(c._id as string, c);
    }

    const uploadMap = new Map<string, Doc<"cvUploads">>();
    const uploadIds = [
      ...new Set(
        filteredApps
          .map((a) => {
            const c = candMap.get(a.candidateId as string);
            return (a.candidateCvUploadId ?? a.cvFileId ?? (c as { cvUploadId?: Id<"cvUploads"> } | undefined)?.cvUploadId) as string | undefined;
          })
          .filter((x): x is string => Boolean(x)),
      ),
    ];
    for (let i = 0; i < uploadIds.length; i += 50) {
      const batch = await Promise.all(
        uploadIds.slice(i, i + 50).map(async (raw) => {
          const id = ctx.db.normalizeId("cvUploads", raw);
          return id ? await ctx.db.get(id) : null;
        }),
      );
      for (const u of batch) if (u) uploadMap.set(u._id as string, u);
    }

    // Build per-TA funnel across ALL applications + linkVault rows on this position
    const taFunnel = new Map<
      string,
      {
        taId: string;
        taName: string;
        taRole: string;
        assignmentRole: string;
        workingStage: string;
        isActiveOnJob: boolean;
        totalCandidates: number;
        taShortlisted: number;
        directorShortlisted: number;
        clientReview: number;
        interview: number;
        offer: number;
        placed: number;
        rejected: number;
        linkedinLinks: number;
        linkedinSearchL: number;
        databaseScoop: number;
        linkedinPost: number;
        otherSources: number;
      }
    >();

    const ensureTa = (id: string) => {
      let row = taFunnel.get(id);
      if (!row) {
        const u = userMap.get(id);
        row = {
          taId: id,
          taName: u?.fullName ?? (id === "unassigned" ? "Unassigned" : id),
          taRole: u ? String(u.taRole ?? u.role) : "",
          assignmentRole: "",
          workingStage: "",
          isActiveOnJob: false,
          totalCandidates: 0,
          taShortlisted: 0,
          directorShortlisted: 0,
          clientReview: 0,
          interview: 0,
          offer: 0,
          placed: 0,
          rejected: 0,
          linkedinLinks: 0,
          linkedinSearchL: 0,
          databaseScoop: 0,
          linkedinPost: 0,
          otherSources: 0,
        };
        taFunnel.set(id, row);
      }
      return row;
    };

    for (const a of assignments) {
      if (taFilter.size > 0 && !taFilter.has(a.userId as string)) continue;
      const row = ensureTa(a.userId as string);
      row.assignmentRole = a.assignmentRole;
      row.workingStage = a.workingStage ?? "";
      row.isActiveOnJob = a.isActive;
    }

    for (const app of apps) {
      const id = appTaId(app) ?? "unassigned";
      if (taFilter.size > 0 && !taFilter.has(id)) continue;
      const row = ensureTa(id);
      row.totalCandidates++;
      if (SHORTLISTED_STAGES.has(app.currentStage) || app.taShortlistStatus === "shortlisted") row.taShortlisted++;
      if (DIRECTOR_STAGES.has(app.currentStage)) row.directorShortlisted++;
      if (app.currentStage === "client_review") row.clientReview++;
      if (app.currentStage === "interview") row.interview++;
      if (app.currentStage === "offer") row.offer++;
      if (app.currentStage === "placed") row.placed++;
      if (app.currentStage === "rejected") row.rejected++;
      const src = deriveSource(app);
      if (src.category === "LinkedIn Search / Headhunting (L)") row.linkedinSearchL++;
      else if (src.category === "Database / SCOOP") row.databaseScoop++;
      else if (src.category === "LinkedIn Post") row.linkedinPost++;
      else row.otherSources++;
    }

    const filteredLinks = links.filter((l) => taFilter.size === 0 || taFilter.has(l.addedBy as string));
    for (const l of filteredLinks) {
      const row = ensureTa(l.addedBy as string);
      row.linkedinLinks++;
    }

    return {
      job: {
        id: job._id as string,
        title: job.title,
        clientName: job.clientName,
        clientIndustry: job.clientIndustry,
        status: job.status,
        seniorityLevel: job.seniorityLevel,
        experienceMinYears: job.experienceMinYears,
        experienceMaxYears: job.experienceMaxYears,
        location: job.location,
        salaryMin: job.salaryMin,
        salaryMax: job.salaryMax,
        salaryCurrency: job.salaryCurrency,
        requiredSkills: job.requiredSkills ?? [],
        niceToHaveSkills: job.niceToHaveSkills ?? [],
        jobDescription: job.jobDescription,
        taLeadId: (job.taLeadId ?? null) as string | null,
        taLeadName: job.taLeadId ? userName(job.taLeadId as string) : null,
      },
      company: client
        ? {
            id: client._id as string,
            name: client.name,
            industry: client.industry,
            status: client.status,
            esaSignedAt: client.esaSignedAt ?? null,
            opsOwnerName: client.opsOwnerName ?? null,
            opsOwnerEmail: client.opsOwnerEmail ?? null,
            researchNotes: client.researchNotes ?? null,
            contacts: client.contacts ?? [],
          }
        : {
            id: null,
            name: job.clientName,
            industry: job.clientIndustry,
            status: null,
            esaSignedAt: null,
            opsOwnerName: null,
            opsOwnerEmail: null,
            researchNotes: null,
            contacts: [],
          },
      assignments: assignments
        .filter((a) => taFilter.size === 0 || taFilter.has(a.userId as string))
        .map((a) => ({
          userId: a.userId as string,
          userName: userName(a.userId as string),
          userEmail: userMap.get(a.userId as string)?.email ?? "",
          assignmentRole: a.assignmentRole,
          workingStage: a.workingStage ?? "",
          isActive: a.isActive,
          assignedAt: a.assignedAt,
          revokedAt: a.revokedAt ?? "",
        })),
      taSummary: [...taFunnel.values()].sort((a, b) => b.taShortlisted - a.taShortlisted || a.taName.localeCompare(b.taName)),
      links: filteredLinks.map((l) => ({
        id: l._id as string,
        addedById: l.addedBy as string,
        addedByName: userName(l.addedBy as string),
        name: l.name ?? "",
        title: l.title ?? "",
        company: l.company ?? "",
        linkedinUrl: l.linkedinUrl,
        sourcingChannel: l.sourcingChannel,
        outcome: l.outcome,
        isEyeMarked: l.isEyeMarked,
        level: l.level ?? null,
        phoneNumber: l.phoneNumber ?? "",
        createdAt: new Date(l.createdAt).toISOString(),
      })),
      candidates: filteredApps.map((app) => {
        const c = candMap.get(app.candidateId as string);
        const ownerId = appTaId(app);
        const src = deriveSource(app);
        const uploadId = (app.candidateCvUploadId ??
          app.cvFileId ??
          (c as { cvUploadId?: Id<"cvUploads"> } | undefined)?.cvUploadId ??
          null) as string | null;
        const upload = uploadId ? uploadMap.get(uploadId) : undefined;
        const dir = dirByApp.get(app._id as string);
        const cli = cliByApp.get(app._id as string);

        return {
          applicationId: app._id as string,
          candidateId: app.candidateId as string,
          fullName: (app.candidateName ?? c?.fullName ?? "Unnamed candidate").trim() || "Unnamed candidate",
          email: app.candidateEmail ?? c?.email ?? "",
          phone: app.candidatePhone ?? c?.phone ?? "",
          title: app.candidateTitle ?? c?.currentTitle ?? "",
          currentEmployer: c?.currentEmployer ?? "",
          currentSalary: app.candidateCurrentSalary ?? c?.currentSalary ?? "",
          expectedSalary: app.candidateExpectedSalary ?? c?.expectedSalary ?? "",
          noticePeriodDays: app.candidateNoticePeriodDays ?? c?.noticePeriodDays ?? "",
          currentStage: app.currentStage,
          aiMatchScore: app.aiMatchScore ?? "",
          sourceCategory: src.category,
          sourceCode: src.code,
          sourceChannelRaw: app.sourceChannel ?? "",
          taSourcingChannel: app.taSourcingChannel ?? "",
          jobPostTitle: app.jobPostId ? postMap.get(app.jobPostId as string) ?? "" : "",
          scoopFrom: app.scoopFromUserId
            ? userName(app.scoopFromUserId as string)
            : app.scoopByUserId
              ? userName(app.scoopByUserId)
              : "",
          movedFrom: app.movedFrom ? `${app.movedFrom.jobTitle} (${app.movedFrom.postTitle})` : "",
          ownerTaId: ownerId ?? "unassigned",
          ownerTaName: ownerId ? userName(ownerId) : "Unassigned",
          taShortlistStatus: app.taShortlistStatus ?? "",
          taShortlistBy: app.taShortlistById ? userName(app.taShortlistById as string) : "",
          taShortlistAt: app.taShortlistAt ? new Date(app.taShortlistAt).toISOString() : "",
          shortlistedAt: app.shortlistedAt ? new Date(app.shortlistedAt).toISOString() : "",
          secondShortlistBy: app.secondShortlistById ? userName(app.secondShortlistById as string) : "",
          directorDecision: dir?.decision ?? "",
          clientDecision: cli?.decision ?? "",
          rejectReason: app.rejectReason ?? app.taRejectionReason ?? "",
          placedAt: app.placedAt ? new Date(app.placedAt).toISOString() : "",
          stageHistorySummary: (app.stageHistory ?? [])
            .map((h) => `${h.stage}@${h.enteredAt}${h.note ? `(${h.note})` : ""}`)
            .join(" -> "),
          cvUploadId: upload && (upload.s3Key || upload.storageId) ? (upload._id as string) : null,
          cvFileName: upload?.fileName ?? app.cvFileName ?? "",
          cvFileType: upload?.fileType ?? "",
          cvFileSize: upload?.fileSize ?? 0,
        };
      }),
    };
  },
});

/** Resolves fresh presigned/storage URLs for a small batch of CV upload IDs. */
export const resolveCvBatch = internalAction({
  args: { uploadIds: v.array(v.string()) },
  handler: async (ctx, args): Promise<Record<string, { url: string; fileName: string; fileType: string } | null>> => {
    const out: Record<string, { url: string; fileName: string; fileType: string } | null> = {};
    const limited = args.uploadIds.slice(0, 25);
    await Promise.all(
      limited.map(async (uploadId) => {
        try {
          out[uploadId] = await ctx.runAction(internal.integrations.partnerRead.getCvDownload, { uploadId });
        } catch {
          out[uploadId] = null;
        }
      }),
    );
    return out;
  },
});

/** Writes an immutable audit log row whenever an admin previews or downloads an export. */
export const recordExportAudit = internalMutation({
  args: {
    actorEmail: v.string(),
    action: v.string(),
    metadata: v.any(),
  },
  handler: async (ctx, args) => {
    const user = await ctx.db
      .query("users")
      .withIndex("by_email", (q) => q.eq("email", args.actorEmail.trim().toLowerCase()))
      .first();
    if (!user) return;
    await ctx.db.insert("activityLog", {
      actorId: user._id,
      actorName: user.fullName,
      action: args.action,
      entityType: "data_export",
      entityId: new Date().toISOString().slice(0, 10),
      metadata: args.metadata,
      occurredAt: new Date().toISOString(),
    });
  },
});
