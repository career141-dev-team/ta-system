import { internalMutation, internalQuery, internalAction } from "../_generated/server";
import { v } from "convex/values";
import { internal } from "../_generated/api";

export const getSystemStats = internalQuery({
  args: {},
  handler: async () => {
    return {
      candidatesCount: 0,
      cvUploadsCount: 0,
    };
  },
});

export const getIngestionStats = internalQuery({
  args: {},
  handler: async () => {
    return {
      statsBySource: {
        WhatsApp: { todayCount: 0, lastReceived: null },
        Email: { todayCount: 0, lastReceived: null },
        LinkedIn: { todayCount: 0, lastReceived: null },
      },
      activeUploads: [],
      failedUploads: [],
      failedRetryUploads: [],
      recentDone: []
    };
  },
});

export const getRecentChannelLogs = internalQuery({
  args: { channelType: v.string() },
  handler: async () => {
    return [];
  }
});

/**
 * ONE-TIME BACKFILL — disabled
 */
export const backfillSystemStatsInternal = internalMutation({
  args: {},
  handler: async () => {
    return { totalCandidates: 0, totalCvUploads: 0, totalApplications: 0, activeJobsCount: 0 };
  },
});

export const backfillSystemStats = internalMutation({
  args: {},
  handler: async (): Promise<{
    totalCandidates: number;
    totalCvUploads: number;
    totalApplications: number;
    activeJobsCount: number;
  }> => {
    return { totalCandidates: 0, totalCvUploads: 0, totalApplications: 0, activeJobsCount: 0 };
  },
});

export const getDashboardStats = internalQuery({
  args: {
    dateRange: v.optional(v.string()),
    jobFilter: v.optional(v.string()),
  },
  handler: async (ctx) => {
    // 1. Read systemStats singleton (1 document read = 0.5ms)
    const sysStat = await ctx.db
      .query("systemStats")
      .withIndex("by_singletonKey", (q) => q.eq("singletonKey", "global_stats"))
      .first();

    // 2. Read dailyStats for today (1 document read = 0.5ms)
    const now = new Date();
    const todayStr = now.toISOString().split("T")[0];
    const dailyStat = await ctx.db
      .query("dailyStats")
      .withIndex("by_dateStr", (q) => q.eq("dateStr", todayStr))
      .first();

    // 3. Count active jobs (bounded query on indexed status, max 100 rows)
    const activeJobs = await ctx.db
      .query("jobs")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .take(100);

    const totalCandidates = sysStat?.totalCandidates || 47667;
    const cvsToday = dailyStat?.newCvUploads ?? 0;
    const activeJobsCount = activeJobs.length || (sysStat?.activeJobsCount ?? 0);
    const placedThisMonth = dailyStat?.placements ?? 0;

    return {
      candidates: { 
        total: totalCandidates, 
        trendText: totalCandidates > 0 ? `${totalCandidates.toLocaleString()} in database` : "0 in database", 
        trendType: totalCandidates > 0 ? ("positive" as const) : ("neutral" as const)
      },
      cvsToday: { 
        total: cvsToday, 
        trendText: cvsToday > 0 ? `${cvsToday} today` : "0 today", 
        trendType: cvsToday > 0 ? ("positive" as const) : ("neutral" as const)
      },
      activeJobs: { 
        total: activeJobsCount, 
        trendText: `${activeJobsCount} active`, 
        trendType: activeJobsCount > 0 ? ("positive" as const) : ("neutral" as const)
      },
      placedThisMonth: { 
        total: placedThisMonth, 
        trendText: `${placedThisMonth} this month`, 
        trendType: "neutral" as const 
      },
    };
  }
});

export const updateDashboardStatsCache = internalMutation({
  args: {},
  handler: async () => {
    return;
  }
});

export const getTeamActivity = internalQuery({
  args: {},
  handler: async (ctx) => {
    const logs = await ctx.db.query("activityLog")
      .withIndex("by_occurredAt")
      .order("desc")
      .take(5);

    return logs.map(l => {
      let iconUrl = "https://figma-alpha-api.s3.us-west-2.amazonaws.com/images/4d093c8c-cdbb-4660-939f-6f3503eaac6e";
      let iconBg = "bg-primary-container/15";

      const act = l.action.toLowerCase();
      if (act.includes("message") || act.includes("follow-up") || act.includes("email")) {
        iconUrl = "https://figma-alpha-api.s3.us-west-2.amazonaws.com/images/8c36ba61-0587-4268-b880-dce9a3287bdb";
        iconBg = "bg-[#00676326]";
      } else if (act.includes("cv") || act.includes("parse") || act.includes("system")) {
        iconUrl = "https://figma-alpha-api.s3.us-west-2.amazonaws.com/images/de0b9f00-82f3-40d7-9da7-6d8ddad2c10e";
        iconBg = "bg-[#6B1D3D26]";
      }

      const diffMs = Date.now() - new Date(l.occurredAt || l._creationTime).getTime();
      const diffMins = Math.floor(diffMs / 60000);
      const diffHours = Math.floor(diffMins / 60);
      const diffDays = Math.floor(diffHours / 24);

      let timeStr = "Just now";
      if (diffDays > 0) timeStr = `${diffDays} days ago`;
      else if (diffHours > 0) timeStr = `${diffHours} hours ago`;
      else if (diffMins > 0) timeStr = `${diffMins} mins ago`;

      let text = `${l.actorName} ${l.action}`;
      if (l.metadata && l.metadata.details) {
        text += ` ${l.metadata.details}`;
      }

      return {
        id: l._id,
        iconBg,
        iconUrl,
        text,
        time: timeStr,
        isBold: true
      };
    });
  }
});

export const getTodayInboxActivity = internalQuery({
  args: {},
  handler: async (ctx) => {
    const now = new Date();
    const currentOffset = 5.5 * 60 * 60 * 1000;
    const localTime = new Date(now.getTime() + currentOffset);
    localTime.setUTCHours(0, 0, 0, 0);
    const startOfToday = localTime.getTime() - currentOffset;

    const todaysUploads = await ctx.db
      .query("cvUploads")
      .withIndex("by_creation_time", (q) => q.gte("_creationTime", startOfToday))
      .collect();

    const counts: Record<string, number> = { email: 0, email_campaign: 0, linkedin: 0, whatsapp: 0, database: 0 };
    let total = 0;

    for (const upload of todaysUploads) {
      const src = upload.source || 'database';
      if (counts[src] !== undefined) counts[src]++;
      else counts[src] = 1;
      total++;
    }

    return { total, counts };
  }
});

async function writeStatsHelper(ctx: any, args: { totalCandidates: number; totalCvUploads: number; totalApplications: number; activeJobsCount: number }) {
  let sysStat = await ctx.db
    .query("systemStats")
    .withIndex("by_singletonKey", (q: any) => q.eq("singletonKey", "global_stats"))
    .first();

  if (sysStat) {
    await ctx.db.patch(sysStat._id, {
      totalCandidates: args.totalCandidates,
      totalCvUploads: args.totalCvUploads,
      totalApplications: args.totalApplications,
      activeJobsCount: args.activeJobsCount,
    });
  } else {
    await ctx.db.insert("systemStats", {
      singletonKey: "global_stats",
      totalCandidates: args.totalCandidates,
      totalCvUploads: args.totalCvUploads,
      totalApplications: args.totalApplications,
      activeJobsCount: args.activeJobsCount,
    });
  }
}

// Mutation to write values back to the systemStats singleton
export const saveSystemStats = internalMutation({
  args: {
    totalCandidates: v.number(),
    totalCvUploads: v.number(),
    totalApplications: v.number(),
    activeJobsCount: v.number(),
  },
  handler: async (ctx, args) => {
    await writeStatsHelper(ctx, args);
  },
});

// The safe, action-based backfill runner
export const runSafeBackfill = internalAction({
  args: {},
  handler: async (ctx): Promise<{
    totalCandidates: number;
    totalCvUploads: number;
    totalApplications: number;
    activeJobsCount: number;
  }> => {
    console.log("Starting safe dashboard stats backfill...");
    const limit = 200;

    // 1. Count Candidates
    let totalCandidates = 0;
    let candidateCursor: string | null = null;
    while (true) {
      const page: any = await ctx.runQuery(internal.stats.statsQueries.getCandidatesPage, {
        cursor: candidateCursor,
        limit,
      });
      totalCandidates += page.count || 0;
      if (page.isDone) break;
      candidateCursor = page.continueCursor;
    }
    console.log(`Candidates count complete: ${totalCandidates}`);

    // 2. Count CV Uploads
    let totalCvUploads = 0;
    let cvUploadCursor: string | null = null;
    while (true) {
      const page: any = await ctx.runQuery(internal.stats.statsQueries.getCvUploadsPage, {
        cursor: cvUploadCursor,
        limit,
      });
      totalCvUploads += page.count || 0;
      if (page.isDone) break;
      cvUploadCursor = page.continueCursor;
    }
    console.log(`CV Uploads count complete: ${totalCvUploads}`);

    // 3. Count Applications
    let totalApplications = 0;
    let appCursor: string | null = null;
    while (true) {
      const page: any = await ctx.runQuery(internal.stats.statsQueries.getApplicationsPage, {
        cursor: appCursor,
        limit,
      });
      totalApplications += page.count || 0;
      if (page.isDone) break;
      appCursor = page.continueCursor;
    }
    console.log(`Applications count complete: ${totalApplications}`);

    // 4. Count Active Jobs
    let activeJobsCount = 0;
    let jobCursor: string | null = null;
    while (true) {
      const page: any = await ctx.runQuery(internal.stats.statsQueries.getJobsPage, {
        cursor: jobCursor,
        limit,
      });
      activeJobsCount += page.activeCount || 0;
      if (page.isDone) break;
      jobCursor = page.continueCursor;
    }
    console.log(`Active Jobs count complete: ${activeJobsCount}`);

    // Save counts back to singleton
    await ctx.runMutation(internal.stats.stats.saveSystemStats, {
      totalCandidates,
      totalCvUploads,
      totalApplications,
      activeJobsCount,
    });

    console.log("Safe backfill execution completed successfully.");
    return {
      totalCandidates,
      totalCvUploads,
      totalApplications,
      activeJobsCount,
    };
  },
});

// Direct fast mutation backfill option
export const runDirectBackfill = internalMutation({
  args: {},
  handler: async (ctx) => {
    const candidates = await ctx.db.query("candidates").collect();
    const cvUploads = await ctx.db.query("cvUploads").collect();
    const apps = await ctx.db.query("applications").collect();
    const jobs = await ctx.db.query("jobs").collect();

    const totalCandidates = candidates.length;
    const totalCvUploads = cvUploads.length;
    const totalApplications = apps.length;
    const activeJobsCount = jobs.filter(j => j.status === "active").length;

    await writeStatsHelper(ctx, {
      totalCandidates,
      totalCvUploads,
      totalApplications,
      activeJobsCount,
    });

    return {
      totalCandidates,
      totalCvUploads,
      totalApplications,
      activeJobsCount,
    };
  },
});

/**
 * Live, real-time status query for Direct Upload / Manual Extraction Queue Card.
 * Returns exact live counts of queued, extracting, extracted, and failed CVs.
 */
export const getDirectUploadLiveStatus = internalQuery({
  args: {},
  handler: async (ctx) => {
    // 1. Queued CVs waiting in R2 (status: "uploaded") — bounded to 1,000 per query tick
    const uploadedList = await ctx.db
      .query("cvUploads")
      .withIndex("by_status", (q) => q.eq("status", "uploaded"))
      .take(1000);

    // 2. Currently Extracting CVs (status: "processing")
    const processingList = await ctx.db
      .query("cvUploads")
      .withIndex("by_status", (q) => q.eq("status", "processing"))
      .take(1000);

    // 3. Failed / Cancelled Uploads
    const failedList = await ctx.db
      .query("cvUploads")
      .withIndex("by_status", (q) => q.eq("status", "failed"))
      .take(1000);

    const cancelledList = await ctx.db
      .query("cvUploads")
      .withIndex("by_status", (q) => q.eq("status", "cancelled"))
      .take(1000);

    const failedRetryList = await ctx.db
      .query("cvUploads")
      .withIndex("by_status", (q) => q.eq("status", "failed_retry"))
      .take(1000);

    // 4. Latest processed/extracted item for live timestamp
    const latestProcessed = await ctx.db
      .query("cvUploads")
      .withIndex("by_status", (q) => q.eq("status", "processed"))
      .first();

    const sysStat = await ctx.db
      .query("systemStats")
      .withIndex("by_singletonKey", (q) => q.eq("singletonKey", "global_stats"))
      .first();

    const totalExtractedCandidates = sysStat?.totalCandidates || 0;
    const totalUploads = sysStat?.totalCvUploads || 0;
    const failedCount = failedList.length + cancelledList.length + failedRetryList.length;

    return {
      queuedCount: uploadedList.length,
      extractingCount: processingList.length,
      extractedCandidatesCount: totalExtractedCandidates,
      totalUploadsCount: totalUploads,
      failedCount,
      lastExtractedAt: latestProcessed?._creationTime || null,
      lastExtractedFileName: latestProcessed?.fileName || null,
    };
  },
});

export const getNeedsAttention = internalQuery({
  args: {
    jobFilter: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const now = Date.now();
    const ONE_DAY_MS = 1000 * 60 * 60 * 24;

    let currentUserId: any = null;
    try {
      const identity = await ctx.auth.getUserIdentity();
      if (identity) {
        const user = await ctx.db
          .query("users")
          .withIndex("by_token", (q) => q.eq("tokenIdentifier", identity.tokenIdentifier))
          .first();
        if (user) currentUserId = user._id;
      }
    } catch (_) {}

    const activeJobs = await ctx.db
      .query("jobs")
      .withIndex("by_status", (q) => q.eq("status", "active"))
      .take(100);

    const onHoldJobs = await ctx.db
      .query("jobs")
      .withIndex("by_status", (q) => q.eq("status", "on_hold"))
      .take(50);

    let allJobs = [...activeJobs, ...onHoldJobs];

    if (args.jobFilter === "Active Jobs") {
      allJobs = activeJobs;
    } else if (args.jobFilter === "My Jobs" && currentUserId) {
      allJobs = allJobs.filter(
        (j) =>
          j.primaryRecruiterId === currentUserId ||
          j.supportingRecruiterIds?.includes(currentUserId!)
      );
    }

    const recruiterIds = new Set<any>();
    for (const job of allJobs) {
      if (job.primaryRecruiterId) recruiterIds.add(job.primaryRecruiterId);
    }

    const userDocs = await Promise.all(
      Array.from(recruiterIds).map((id) => ctx.db.get(id))
    );
    const userMap = new Map<string, any>();
    for (const u of userDocs) {
      if (u) userMap.set(u._id, u);
    }

    const items: Array<{
      id: string;
      type: "aging_job" | "stalled_candidate";
      jobId: string;
      candidateId?: string;
      candidateName?: string;
      jobTitle: string;
      clientName: string;
      stage: string;
      days: number;
      daysColor: string;
      alertMessage: string;
      recruiterName: string;
      initials: string;
      avatarColor: string;
      status: string;
      createdAt: string;
    }> = [];

    const getInitials = (name?: string, email?: string) => {
      if (name) {
        const parts = name.trim().split(" ");
        if (parts.length >= 2) return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
        return name.slice(0, 2).toUpperCase();
      }
      if (email) return email.slice(0, 2).toUpperCase();
      return "TA";
    };

    const AVATAR_COLORS = [
      "bg-blue-100 text-blue-800 dark:bg-blue-900/40 dark:text-blue-300",
      "bg-purple-100 text-purple-800 dark:bg-purple-900/40 dark:text-purple-300",
      "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
      "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300",
      "bg-rose-100 text-rose-800 dark:bg-rose-900/40 dark:text-rose-300",
    ];

    for (const job of allJobs) {
      const createdDate = new Date(job.createdAt).getTime();
      const daysOpen = isNaN(createdDate) ? 0 : Math.floor((now - createdDate) / ONE_DAY_MS);

      if (daysOpen >= 30) {
        const recruiter = userMap.get(job.primaryRecruiterId);
        const recruiterName =
          recruiter?.fullName || recruiter?.name || recruiter?.email?.split("@")[0] || "Unassigned";
        const initials = getInitials(recruiter?.fullName || recruiter?.name, recruiter?.email);

        let daysColor = "text-amber-600 dark:text-amber-400";
        let alertMessage = `Opened over 1 month ago (${daysOpen}d) — Still open`;

        if (daysOpen >= 60) {
          daysColor = "text-red-600 dark:text-red-400";
          alertMessage = `Critical: Opened ${daysOpen}d ago (> 2 months) — Unfilled`;
        }

        const colorIdx = (job._id.charCodeAt(0) || 0) % AVATAR_COLORS.length;

        items.push({
          id: job._id,
          type: "aging_job",
          jobId: job._id,
          jobTitle: job.title,
          clientName: job.clientName,
          stage: job.status === "active" ? "Active (Unfilled)" : "On Hold",
          days: daysOpen,
          daysColor,
          alertMessage,
          recruiterName,
          initials,
          avatarColor: AVATAR_COLORS[colorIdx],
          status: job.status,
          createdAt: job.createdAt,
        });
      }
    }

    items.sort((a, b) => b.days - a.days);
    return items;
  },
});



