import { primeStore } from "@/data/prime";
import { can } from "@/lib/auth";
import { dateBoundaryMs, exportFiltersSchema } from "@/lib/adminExport";
import { convexMutation, convexQuery } from "@/lib/convexServer";
import { currentUser } from "@/lib/session";
import { isTrackingSameOrigin } from "@/lib/taTrackingOrigin";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  if (!isTrackingSameOrigin(req)) {
    return Response.json({ error: "Invalid origin." }, { status: 403 });
  }
  await primeStore();
  const user = await currentUser();
  if (!user || !user.isActive) {
    return Response.json({ error: "Sign in to continue." }, { status: 401 });
  }
  if (user.role !== "admin" || !can(user, "user.manage").ok) {
    return Response.json({ error: "Only an admin can export data." }, { status: 403 });
  }

  const parsed = exportFiltersSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) {
    return Response.json({ error: "Invalid export filters." }, { status: 400 });
  }
  const f = parsed.data;
  try {
    const preview = await convexQuery<Record<string, unknown>>("admin/dataExport:previewExport", {
      jobIds: f.jobIds,
      taIds: f.taIds,
      stageScope: f.stageScope,
      sources: f.sources,
      ...(dateBoundaryMs(f.dateFrom, false) !== undefined ? { dateFromMs: dateBoundaryMs(f.dateFrom, false) } : {}),
      ...(dateBoundaryMs(f.dateTo, true) !== undefined ? { dateToMs: dateBoundaryMs(f.dateTo, true) } : {}),
      includeCvs: f.includeCvs,
      includeLinks: f.includeLinks,
    });
    await convexMutation("admin/dataExport:recordExportAudit", {
      actorEmail: user.email,
      action: "export_preview",
      metadata: {
        jobCount: f.jobIds.length,
        taCount: f.taIds.length,
        stageScope: f.stageScope,
        includeCvs: f.includeCvs,
        estimatedBytes: preview.estimatedBytes,
      },
    }).catch(() => null);
    return Response.json(preview, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    console.error("[admin/export/preview]", e);
    return Response.json({ error: "Could not calculate export preview." }, { status: 500 });
  }
}
