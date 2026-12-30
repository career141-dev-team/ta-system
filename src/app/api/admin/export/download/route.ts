import { primeStore } from "@/data/prime";
import { can } from "@/lib/auth";
import {
  dateBoundaryMs,
  exportFiltersSchema,
  formatJobDescriptionText,
  safePathSegment,
  shortId,
  toCsv,
  uniqueZipPath,
} from "@/lib/adminExport";
import { convexAction, convexMutation, convexQuery, internalUploadUrl } from "@/lib/convexServer";
import { currentUser } from "@/lib/session";
import { isTrackingSameOrigin } from "@/lib/taTrackingOrigin";
import { createZipStream } from "@/lib/zipStream";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 3600;

interface PositionBundle {
  job: {
    id: string;
    title: string;
    clientName: string;
    clientIndustry: string;
    status: string;
    seniorityLevel: string;
    experienceMinYears: number;
    experienceMaxYears?: number;
    location: string;
    salaryMin?: number;
    salaryMax?: number;
    salaryCurrency?: string;
    requiredSkills: string[];
    niceToHaveSkills: string[];
    jobDescription: string;
    taLeadId: string | null;
    taLeadName: string | null;
  };
  company: {
    id: string | null;
    name: string;
    industry: string;
    status: string | null;
    esaSignedAt: number | null;
    opsOwnerName: string | null;
    opsOwnerEmail: string | null;
    researchNotes: string | null;
    contacts: { name: string; title: string; email: string; isPrimary: boolean }[];
  };
  assignments: {
    userId: string;
    userName: string;
    userEmail: string;
    assignmentRole: string;
    workingStage: string;
    isActive: boolean;
    assignedAt: string;
    revokedAt: string;
  }[];
  taSummary: {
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
  }[];
  links: {
    id: string;
    addedById: string;
    addedByName: string;
    name: string;
    title: string;
    company: string;
    linkedinUrl: string;
    sourcingChannel: string;
    outcome: string;
    isEyeMarked: boolean;
    level: number | null;
    phoneNumber: string;
    createdAt: string;
  }[];
  candidates: {
    applicationId: string;
    candidateId: string;
    fullName: string;
    email: string;
    phone: string;
    title: string;
    currentEmployer: string;
    currentSalary: string | number;
    expectedSalary: string | number;
    noticePeriodDays: string | number;
    currentStage: string;
    aiMatchScore: string | number;
    sourceCategory: string;
    sourceCode: string;
    sourceChannelRaw: string;
    taSourcingChannel: string;
    jobPostTitle: string;
    scoopFrom: string;
    movedFrom: string;
    ownerTaId: string;
    ownerTaName: string;
    taShortlistStatus: string;
    taShortlistBy: string;
    taShortlistAt: string;
    shortlistedAt: string;
    secondShortlistBy: string;
    directorDecision: string;
    clientDecision: string;
    rejectReason: string;
    placedAt: string;
    stageHistorySummary: string;
    cvUploadId: string | null;
    cvFileName: string;
    cvFileType: string;
    cvFileSize: number;
  }[];
}

const CAND_HEADERS = [
  "Position ID",
  "Client",
  "Position",
  "Application ID",
  "Candidate ID",
  "Candidate Name",
  "Email",
  "Phone",
  "Title",
  "Current Employer",
  "Current Salary",
  "Expected Salary",
  "Notice Days",
  "Stage",
  "AI Match Score",
  "Source Category",
  "Source Code",
  "Raw Source Channel",
  "TA Sourcing Channel",
  "Job Post",
  "Scoop From",
  "Moved From",
  "Owner TA",
  "TA Shortlist Status",
  "Shortlisted By",
  "TA Shortlist At",
  "Shortlisted At",
  "Second Shortlist By",
  "Director Decision",
  "Client Decision",
  "Reject Reason",
  "Placed At",
  "Stage History",
  "CV File",
  "CV Included",
];

const LINK_HEADERS = [
  "Link ID",
  "Added By TA",
  "Name",
  "Title",
  "Company",
  "LinkedIn URL",
  "Channel",
  "Outcome",
  "Eye Marked",
  "Level (L)",
  "Phone",
  "Created At",
];

const TA_HEADERS = [
  "Client",
  "Position",
  "TA Name",
  "TA Role",
  "Assignment Role",
  "Working Stage",
  "Active On Job",
  "Total Candidates",
  "TA Shortlisted",
  "Director Shortlisted",
  "Client Review",
  "Interview",
  "Offer",
  "Placed",
  "Rejected",
  "LinkedIn Links (Excel)",
  "LinkedIn Search / L",
  "Database / SCOOP",
  "LinkedIn Post",
  "Other Sources",
];

async function readFilters(req: Request): Promise<unknown> {
  const ct = req.headers.get("content-type") ?? "";
  if (ct.includes("application/json")) return await req.json().catch(() => null);
  if (ct.includes("application/x-www-form-urlencoded") || ct.includes("multipart/form-data")) {
    const form = await req.formData().catch(() => null);
    const raw = form?.get("payload");
    if (typeof raw === "string") {
      try {
        return JSON.parse(raw);
      } catch {
        return null;
      }
    }
  }
  return null;
}

export async function POST(req: Request) {
  if (!isTrackingSameOrigin(req)) {
    return new Response("Invalid origin.", { status: 403 });
  }
  await primeStore();
  const user = await currentUser();
  if (!user || !user.isActive) {
    return new Response("Sign in to continue.", { status: 401 });
  }
  if (user.role !== "admin" || !can(user, "user.manage").ok) {
    return new Response("Only an admin can export data.", { status: 403 });
  }

  const parsed = exportFiltersSchema.safeParse(await readFilters(req));
  if (!parsed.success) {
    return new Response("Invalid export filters.", { status: 400 });
  }
  const f = parsed.data;
  const dateFromMs = dateBoundaryMs(f.dateFrom, false);
  const dateToMs = dateBoundaryMs(f.dateTo, true);

  const jobIds = await convexQuery<string[]>("admin/dataExport:resolveJobIds", { jobIds: f.jobIds });
  if (jobIds.length === 0) {
    return new Response("No matching positions found for export.", { status: 404 });
  }

  await convexMutation("admin/dataExport:recordExportAudit", {
    actorEmail: user.email,
    action: "export_download",
    metadata: {
      jobCount: jobIds.length,
      taCount: f.taIds.length,
      stageScope: f.stageScope,
      sources: f.sources,
      dateFrom: f.dateFrom || null,
      dateTo: f.dateTo || null,
      includeCvs: f.includeCvs,
      includeJd: f.includeJd,
      includeCompanyDetails: f.includeCompanyDetails,
      includeLinks: f.includeLinks,
      groupCvsBySource: f.groupCvsBySource,
      layout: f.layout,
    },
  }).catch(() => null);

  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `career141-export-${stamp}.zip`;

  const stream = createZipStream(async (zip) => {
    const usedPaths = new Set<string>();
    const positionRows: unknown[][] = [];
    const companyMap = new Map<string, PositionBundle["company"]>();
    const assignmentRows: unknown[][] = [];
    const taPerfRows: unknown[][] = [];
    const allCandidateRows: unknown[][] = [];
    const missingCvRows: unknown[][] = [];
    const sourceCounts = new Map<string, number>();

    let totalCvsWritten = 0;
    let totalCvsMissing = 0;
    let totalCandidatesWritten = 0;

    for (const jobId of jobIds) {
      if (req.signal.aborted) break;

      const bundle = await convexQuery<PositionBundle | null>("admin/dataExport:positionBundle", {
        jobId,
        taIds: f.taIds,
        stageScope: f.stageScope,
        sources: f.sources,
        ...(dateFromMs !== undefined ? { dateFromMs } : {}),
        ...(dateToMs !== undefined ? { dateToMs } : {}),
        includeLinks: f.includeLinks,
      });
      if (!bundle) continue;

      const { job, company, assignments, taSummary, links, candidates } = bundle;
      const posFolder = `${safePathSegment(`${job.clientName} - ${job.title}`, 64)} (${shortId(job.id)})`;

      positionRows.push([
        job.id,
        job.clientName,
        job.title,
        job.clientIndustry,
        job.status,
        job.seniorityLevel,
        job.experienceMinYears,
        job.experienceMaxYears ?? "",
        job.location,
        job.salaryCurrency ?? "",
        job.salaryMin ?? "",
        job.salaryMax ?? "",
        job.taLeadName ?? "",
      ]);

      const compKey = company.id ?? company.name.toLowerCase();
      if (!companyMap.has(compKey)) companyMap.set(compKey, company);

      const posAssignRows = assignments.map((a) => [
        job.id,
        job.clientName,
        job.title,
        a.userName,
        a.userEmail,
        a.assignmentRole,
        a.workingStage,
        a.isActive ? "Yes" : "No",
        a.assignedAt,
        a.revokedAt,
      ]);
      assignmentRows.push(...posAssignRows);

      const posTaRows = taSummary.map((t) => [
        job.clientName,
        job.title,
        t.taName,
        t.taRole,
        t.assignmentRole,
        t.workingStage,
        t.isActiveOnJob ? "Yes" : "No",
        t.totalCandidates,
        t.taShortlisted,
        t.directorShortlisted,
        t.clientReview,
        t.interview,
        t.offer,
        t.placed,
        t.rejected,
        t.linkedinLinks,
        t.linkedinSearchL,
        t.databaseScoop,
        t.linkedinPost,
        t.otherSources,
      ]);
      taPerfRows.push(...posTaRows);

      // Position-level JD, metadata, company details, assignments, TA summary, links
      const posBase = `positions/${posFolder}`;
      if (f.includeJd) {
        zip.addBuffer(uniqueZipPath(`${posBase}/job_description.txt`, usedPaths), formatJobDescriptionText(job));
        zip.addBuffer(uniqueZipPath(`${posBase}/job_details.json`, usedPaths), JSON.stringify(job, null, 2));
      }
      if (f.includeCompanyDetails) {
        zip.addBuffer(uniqueZipPath(`${posBase}/company_details.json`, usedPaths), JSON.stringify(company, null, 2));
      }
      zip.addBuffer(
        uniqueZipPath(`${posBase}/assignments.csv`, usedPaths),
        toCsv(
          ["Position ID", "Client", "Position", "TA Name", "Email", "Role", "Working Stage", "Active", "Assigned At", "Revoked At"],
          posAssignRows,
        ),
      );
      zip.addBuffer(uniqueZipPath(`${posBase}/ta_summary.csv`, usedPaths), toCsv(TA_HEADERS, posTaRows));
      if (f.includeLinks && links.length > 0) {
        zip.addBuffer(
          uniqueZipPath(`${posBase}/linkedin_links.csv`, usedPaths),
          toCsv(
            LINK_HEADERS,
            links.map((l) => [
              l.id,
              l.addedByName,
              l.name,
              l.title,
              l.company,
              l.linkedinUrl,
              l.sourcingChannel,
              l.outcome,
              l.isEyeMarked ? "Yes" : "No",
              l.level ?? "",
              l.phoneNumber,
              l.createdAt,
            ]),
          ),
        );
      }

      // Stream CVs in small batches of resolved signed URLs (never buffered)
      const cvIncludedByApp = new Map<string, string>();
      if (f.includeCvs && candidates.length > 0) {
        const withUpload = candidates.filter((c) => c.cvUploadId);
        for (let i = 0; i < withUpload.length; i += 20) {
          if (req.signal.aborted) break;
          const batch = withUpload.slice(i, i + 20);
          const urls = await convexAction<Record<string, { url: string; fileName: string; fileType: string } | null>>(
            "admin/dataExport:resolveCvBatch",
            { uploadIds: batch.map((c) => c.cvUploadId!) },
          ).catch(() => ({} as Record<string, { url: string; fileName: string; fileType: string } | null>));

          for (const c of batch) {
            if (req.signal.aborted) break;
            const info = urls[c.cvUploadId!];
            if (!info?.url) {
              totalCvsMissing++;
              cvIncludedByApp.set(c.applicationId, "Missing (no download URL)");
              missingCvRows.push([job.clientName, job.title, c.ownerTaName, c.fullName, c.candidateId, c.sourceCategory, "No download URL"]);
              continue;
            }
            let fetched: Response | null = null;
            for (let attempt = 0; attempt < 2; attempt++) {
              try {
                const res = await fetch(internalUploadUrl(info.url), {
                  signal: AbortSignal.any([req.signal, AbortSignal.timeout(30_000)]),
                });
                if (res.ok && res.body) {
                  fetched = res;
                  break;
                }
              } catch {
                if (req.signal.aborted) break;
              }
            }
            if (!fetched || !fetched.body) {
              totalCvsMissing++;
              cvIncludedByApp.set(c.applicationId, "Missing (fetch failed)");
              missingCvRows.push([job.clientName, job.title, c.ownerTaName, c.fullName, c.candidateId, c.sourceCategory, "Storage fetch failed"]);
              continue;
            }
            const ext = (info.fileName.match(/\.([a-z0-9]{2,5})$/i)?.[1] ?? "pdf").toLowerCase();
            const taFolder = safePathSegment(c.ownerTaName, 48);
            const srcFolder = f.groupCvsBySource ? `/${safePathSegment(c.sourceCategory, 40)}` : "";
            const baseDir =
              f.layout === "by_ta"
                ? `tas/${taFolder}/${posFolder}/cvs${srcFolder}`
                : `${posBase}/${taFolder}/cvs${srcFolder}`;
            const cvPath = uniqueZipPath(
              `${baseDir}/${safePathSegment(c.fullName, 60)} (${shortId(c.candidateId)}).${ext}`,
              usedPaths,
            );
            await zip.addStream(cvPath, fetched.body);
            totalCvsWritten++;
            cvIncludedByApp.set(c.applicationId, cvPath);
          }
        }
      }

      // Track candidates without any CV record
      if (f.includeCvs) {
        for (const c of candidates) {
          if (!c.cvUploadId) {
            totalCvsMissing++;
            cvIncludedByApp.set(c.applicationId, "Missing (no file on record)");
            missingCvRows.push([job.clientName, job.title, c.ownerTaName, c.fullName, c.candidateId, c.sourceCategory, "No CV file on record"]);
          }
        }
      }

      // Build candidate CSV rows (with final CV path/status)
      const byTa = new Map<string, { name: string; rows: unknown[][] }>();
      const posCandRows: unknown[][] = [];

      for (const c of candidates) {
        totalCandidatesWritten++;
        const key = `${job.clientName}|||${job.title}|||${c.ownerTaName}|||${c.sourceCategory}`;
        sourceCounts.set(key, (sourceCounts.get(key) ?? 0) + 1);

        const row = [
          job.id,
          job.clientName,
          job.title,
          c.applicationId,
          c.candidateId,
          c.fullName,
          c.email,
          c.phone,
          c.title,
          c.currentEmployer,
          c.currentSalary,
          c.expectedSalary,
          c.noticePeriodDays,
          c.currentStage,
          c.aiMatchScore,
          c.sourceCategory,
          c.sourceCode,
          c.sourceChannelRaw,
          c.taSourcingChannel,
          c.jobPostTitle,
          c.scoopFrom,
          c.movedFrom,
          c.ownerTaName,
          c.taShortlistStatus,
          c.taShortlistBy,
          c.taShortlistAt,
          c.shortlistedAt,
          c.secondShortlistBy,
          c.directorDecision,
          c.clientDecision,
          c.rejectReason,
          c.placedAt,
          c.stageHistorySummary,
          c.cvFileName,
          f.includeCvs ? cvIncludedByApp.get(c.applicationId) ?? "" : "Not requested",
        ];
        posCandRows.push(row);
        allCandidateRows.push(row);

        const entry = byTa.get(c.ownerTaId) ?? { name: c.ownerTaName, rows: [] };
        entry.rows.push(row);
        byTa.set(c.ownerTaId, entry);
      }

      zip.addBuffer(uniqueZipPath(`${posBase}/candidates.csv`, usedPaths), toCsv(CAND_HEADERS, posCandRows));

      // Per-TA folders (summary.json + shortlisted.csv + linkedin_links.csv)
      const taSummaryById = new Map(taSummary.map((t) => [t.taId, t]));
      const linksByTa = new Map<string, PositionBundle["links"]>();
      for (const l of links) {
        const arr = linksByTa.get(l.addedById) ?? [];
        arr.push(l);
        linksByTa.set(l.addedById, arr);
      }
      const allTaIdsOnPos = new Set<string>([...byTa.keys(), ...taSummaryById.keys(), ...linksByTa.keys()]);
      for (const taId of allTaIdsOnPos) {
        const t = taSummaryById.get(taId);
        const taName = t?.taName ?? byTa.get(taId)?.name ?? "Unassigned";
        const taFolder = safePathSegment(taName, 48);
        const taBase = f.layout === "by_ta" ? `tas/${taFolder}/${posFolder}` : `${posBase}/${taFolder}`;
        if (t) {
          zip.addBuffer(uniqueZipPath(`${taBase}/summary.json`, usedPaths), JSON.stringify(t, null, 2));
        }
        const rows = byTa.get(taId)?.rows ?? [];
        if (rows.length > 0) {
          zip.addBuffer(uniqueZipPath(`${taBase}/shortlisted.csv`, usedPaths), toCsv(CAND_HEADERS, rows));
        }
        const taLinks = linksByTa.get(taId) ?? [];
        if (f.includeLinks && taLinks.length > 0) {
          zip.addBuffer(
            uniqueZipPath(`${taBase}/linkedin_links.csv`, usedPaths),
            toCsv(
              LINK_HEADERS,
              taLinks.map((l) => [
                l.id,
                l.addedByName,
                l.name,
                l.title,
                l.company,
                l.linkedinUrl,
                l.sourcingChannel,
                l.outcome,
                l.isEyeMarked ? "Yes" : "No",
                l.level ?? "",
                l.phoneNumber,
                l.createdAt,
              ]),
            ),
          );
        }
      }
    }

    // ── 00_summary/ written at the end so all numbers match what streamed ──
    const sourceRows = [...sourceCounts.entries()]
      .map(([k, count]) => [...k.split("|||"), count])
      .sort((a, b) => Number(b[4]) - Number(a[4]));

    const companyRows = [...companyMap.values()].map((c) => [
      c.id ?? "",
      c.name,
      c.industry,
      c.status ?? "",
      c.esaSignedAt ? new Date(c.esaSignedAt).toISOString() : "",
      c.opsOwnerName ?? "",
      c.opsOwnerEmail ?? "",
      c.contacts.map((ct) => `${ct.name} (${ct.title}) <${ct.email}>`).join("; "),
      c.researchNotes ?? "",
    ]);

    const manifest = {
      generatedAt: new Date().toISOString(),
      exportedBy: { id: user.id, name: user.name, email: user.email },
      filters: f,
      totals: {
        positions: positionRows.length,
        companies: companyRows.length,
        candidates: totalCandidatesWritten,
        cvsWritten: totalCvsWritten,
        cvsMissing: totalCvsMissing,
      },
    };

    zip.addBuffer(
      "00_summary/README.txt",
      [
        "Career141 TA System — Admin Data Export",
        `Generated: ${manifest.generatedAt}`,
        `Exported by: ${user.name} (${user.email})`,
        "",
        `Positions: ${positionRows.length}`,
        `Companies: ${companyRows.length}`,
        `Candidates: ${totalCandidatesWritten}`,
        `CVs included: ${totalCvsWritten}`,
        `CVs missing: ${totalCvsMissing}`,
        "",
        "Files in 00_summary/:",
        "  manifest.json        - filters and exact counts",
        "  companies.csv        - company/client profiles and contacts",
        "  positions.csv        - selected positions metadata",
        "  assignments.csv      - position <-> TA connections",
        "  ta_performance.csv   - per-TA funnel counts (shortlisted, director shortlisted, LinkedIn/L, SCOOP)",
        "  candidates_all.csv   - all exported candidate rows with source categorization",
        "  source_breakdown.csv - counts grouped by position x TA x source category",
        "  missing_cvs.csv      - candidates whose CV file could not be included",
        "",
      ].join("\n"),
    );
    zip.addBuffer("00_summary/manifest.json", JSON.stringify(manifest, null, 2));
    if (f.includeCompanyDetails) {
      zip.addBuffer(
        "00_summary/companies.csv",
        toCsv(["Client ID", "Name", "Industry", "Status", "ESA Signed", "Ops Owner", "Ops Email", "Contacts", "Research Notes"], companyRows),
      );
    }
    zip.addBuffer(
      "00_summary/positions.csv",
      toCsv(
        ["Position ID", "Client", "Title", "Industry", "Status", "Seniority", "Exp Min", "Exp Max", "Location", "Currency", "Salary Min", "Salary Max", "TA Lead"],
        positionRows,
      ),
    );
    zip.addBuffer(
      "00_summary/assignments.csv",
      toCsv(["Position ID", "Client", "Position", "TA Name", "Email", "Role", "Working Stage", "Active", "Assigned At", "Revoked At"], assignmentRows),
    );
    zip.addBuffer("00_summary/ta_performance.csv", toCsv(TA_HEADERS, taPerfRows));
    zip.addBuffer("00_summary/candidates_all.csv", toCsv(CAND_HEADERS, allCandidateRows));
    zip.addBuffer("00_summary/source_breakdown.csv", toCsv(["Client", "Position", "TA Name", "Source Category", "Count"], sourceRows));
    zip.addBuffer("00_summary/missing_cvs.csv", toCsv(["Client", "Position", "TA Name", "Candidate Name", "Candidate ID", "Source Category", "Reason"], missingCvRows));
  });

  return new Response(stream, {
    status: 200,
    headers: {
      "Content-Type": "application/zip",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
      "X-Accel-Buffering": "no",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
