/**
 * Read-only paginated export of TA System clients, positions (jobs), TA users,
 * and LinkedIn job posts for migrating into the Ops System via a scoped ZIP
 * archive (30 Dec 2026).
 *
 * Why a dedicated export instead of raw `npx convex export` or `/integrations/v1`:
 *   1. TA's full database holds 78,000+ real candidates (PII) and ~15 GB of data;
 *      Ops must never ingest candidate records or CV storage keys.
 *   2. `/integrations/v1` caps reads at 100 rows and omits fields Ops needs
 *      (priorityTier, salary, jdApprovedAt, plannerStatus, assignedTaIds,
 *      workLocations, packageNotes, closedAt, LinkedIn jobPosts).
 *
 * Strictly read-only: nothing in TA is modified.
 */

import { v } from "convex/values";
import { internalQuery } from "../_generated/server";
import type { Doc } from "../_generated/dataModel";

export const OPS_EXPORT_SCHEMA_VERSION = 1;
const DEFAULT_PAGE_SIZE = 200;
const MAX_PAGE_SIZE = 500;

export interface ExportClient {
  id: string;
  name: string;
  nameKey: string;
  industry: string;
  status: "active" | "dormant" | "archived";
  esaSignedAt: number | null;
  opsOwnerEmail: string | null;
  opsOwnerName: string | null;
  researchNotes: string | null;
  contacts: {
    name: string;
    title: string;
    email: string;
    isPrimary: boolean;
  }[];
  createdAt: number;
}

export interface ExportPosition {
  id: string;
  clientId: string | null;
  clientName: string;
  clientIndustry: string;
  title: string;
  status: "active" | "on_hold" | "filled" | "cancelled" | "draft";
  positionStatus: string | null;
  plannerStatus: string | null;
  priorityTier: string | null;
  isConfidential: boolean;
  location: string;
  taLocations: string[];
  workLocations: { id: string; name: string; vacancies: number; archived?: boolean }[];
  headcount: number;
  salaryMin: number | null;
  salaryMax: number | null;
  salaryCurrency: string | null;
  packageNotes: string | null;
  positionCode: string | null;
  jobOrderNumber: string | null;
  primaryRecruiterId: string;
  taLeadId: string | null;
  assignedTaIds: string[];
  jdStatus: string | null;
  jdApprovedAt: number | null;
  requirementReceivedAt: number | null;
  assignedAt: number | null;
  closedAt: number | null;
  filledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ExportUser {
  id: string;
  fullName: string;
  email: string;
  role: string;
  taRole: string | null;
  isActive: boolean;
}

export interface ExportJobPost {
  id: string;
  openingId: string;
  channel: string;
  status: string;
  externalUrl: string | null;
  publicUrl: string | null;
  postedAt: number | null;
  createdAt: number;
}

export function isLiveClient(client: Pick<Doc<"clients">, "binnedAt">): boolean {
  return client.binnedAt == null;
}

export function isLiveJob(job: Pick<Doc<"jobs">, "binnedAt" | "deletingAt">): boolean {
  return job.binnedAt == null && job.deletingAt == null;
}

export function toExportClient(client: Doc<"clients">): ExportClient {
  return {
    id: client._id as string,
    name: client.name,
    nameKey: client.nameKey,
    industry: client.industry,
    status: client.status,
    esaSignedAt: client.esaSignedAt ?? null,
    opsOwnerEmail: client.opsOwnerEmail ?? null,
    opsOwnerName: client.opsOwnerName ?? null,
    researchNotes: client.researchNotes ?? null,
    contacts: (client.contacts ?? []).map((c) => ({
      name: c.name,
      title: c.title,
      email: c.email,
      isPrimary: c.isPrimary,
    })),
    createdAt: client.createdAt,
  };
}

export function toExportPosition(job: Doc<"jobs">): ExportPosition {
  return {
    id: job._id as string,
    clientId: (job.clientId as string | undefined) ?? null,
    clientName: job.clientName,
    clientIndustry: job.clientIndustry,
    title: job.title,
    status: job.status,
    positionStatus: job.positionStatus ?? null,
    plannerStatus: job.plannerStatus ?? null,
    priorityTier: job.priorityTier ?? null,
    isConfidential: job.isConfidential,
    location: job.location,
    taLocations: job.taLocations ?? [],
    workLocations: (job.workLocations ?? []).map((wl) => ({
      id: wl.id,
      name: wl.name,
      vacancies: wl.vacancies,
      ...(wl.archived ? { archived: true } : {}),
    })),
    headcount: job.headcount ?? 1,
    salaryMin: job.salaryMin ?? null,
    salaryMax: job.salaryMax ?? null,
    salaryCurrency: job.salaryCurrency ?? null,
    packageNotes: job.packageNotes ?? null,
    positionCode: job.positionCode ?? null,
    jobOrderNumber: job.jobOrderNumber ?? null,
    primaryRecruiterId: job.primaryRecruiterId as string,
    taLeadId: (job.taLeadId as string | undefined) ?? null,
    assignedTaIds: (job.assignedTaIds ?? []).map((id) => id as string),
    jdStatus: job.jdStatus ?? null,
    jdApprovedAt: job.jdApprovedAt ?? null,
    requirementReceivedAt: job.requirementReceivedAt ?? null,
    assignedAt: job.assignedAt ?? null,
    closedAt: job.closedAt ?? null,
    filledAt: job.filledAt ?? null,
    createdAt: job.createdAt,
    updatedAt: job.updatedAt,
  };
}

export function toExportUser(user: Doc<"users">): ExportUser {
  return {
    id: user._id as string,
    fullName: user.fullName,
    email: user.email,
    role: user.role,
    taRole: user.taRole ?? null,
    isActive: user.isActive,
  };
}

export function toExportJobPost(post: Doc<"jobPosts">): ExportJobPost {
  return {
    id: post._id as string,
    openingId: post.openingId as string,
    channel: post.channel,
    status: post.status,
    externalUrl: post.externalUrl ?? null,
    publicUrl: post.publicUrl ?? null,
    postedAt: post.postedAt ?? null,
    createdAt: post.createdAt,
  };
}

function clampLimit(limit: number | undefined): number {
  return Math.min(Math.max(limit ?? DEFAULT_PAGE_SIZE, 1), MAX_PAGE_SIZE);
}

export const exportClientsPage = internalQuery({
  args: { cursor: v.union(v.string(), v.null()), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const page = await ctx.db.query("clients").paginate({
      cursor: args.cursor,
      numItems: clampLimit(args.limit),
    });
    return {
      items: page.page.filter(isLiveClient).map(toExportClient),
      continueCursor: page.continueCursor,
      isDone: page.isDone,
    };
  },
});

export const exportPositionsPage = internalQuery({
  args: { cursor: v.union(v.string(), v.null()), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const page = await ctx.db.query("jobs").paginate({
      cursor: args.cursor,
      numItems: clampLimit(args.limit),
    });
    return {
      items: page.page.filter(isLiveJob).map(toExportPosition),
      continueCursor: page.continueCursor,
      isDone: page.isDone,
    };
  },
});

export const exportUsersPage = internalQuery({
  args: { cursor: v.union(v.string(), v.null()), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const page = await ctx.db.query("users").paginate({
      cursor: args.cursor,
      numItems: clampLimit(args.limit),
    });
    return {
      items: page.page.map(toExportUser),
      continueCursor: page.continueCursor,
      isDone: page.isDone,
    };
  },
});

export const exportJobPostsPage = internalQuery({
  args: { cursor: v.union(v.string(), v.null()), limit: v.optional(v.number()) },
  handler: async (ctx, args) => {
    const page = await ctx.db.query("jobPosts").paginate({
      cursor: args.cursor,
      numItems: clampLimit(args.limit),
    });
    return {
      items: page.page
        .filter((p) => p.channel === "linkedin" && Boolean(p.externalUrl || p.publicUrl))
        .map(toExportJobPost),
      continueCursor: page.continueCursor,
      isDone: page.isDone,
    };
  },
});
