/**
 * The new UI's "Export to Excel" for ticked people (meeting 26 Nov 2026, PR 3):
 * Name, Phone, Email, LinkedIn, Current designation, Current company.
 *
 * The browser sends only who was ticked and where from; the rows come from the
 * record here (src/lib/uiExport.ts), so screens that never held phone or email
 * still do not. The browser turns the rows into the .xlsx (apps/new-ui/src/lib/xlsx).
 *
 * Owner, 30 Nov: at most 100 per export; every export recorded in the activity log
 * (who, when, how many) BEFORE the rows go out - not recorded, not sent; the claim
 * lock kept here - another TA's claimed person on this opening is left out.
 * Who may: from an opening, a seat that sees its sourcing (as the Referral export);
 * from the Database, `database.read`.
 */
import { NextResponse } from "next/server";
import { primeStore } from "@/data/prime";
import { repo } from "@/data/store";
import { isConvex } from "@/data/mode";
import { can, isDeskWide } from "@/lib/auth";
import { convexMutation } from "@/lib/convexServer";
import { currentUser } from "@/lib/session";
import { EXPORT_COLUMNS, exportNote, exportRows, readExportBody } from "@/lib/uiExport";
import { uiCors } from "@/lib/uiCors";
import { seatFor } from "@/lib/visibility";

export const dynamic = "force-dynamic";

const cors = (req: Request) => uiCors(req.headers.get("origin"), "POST, OPTIONS");
const answer = (req: Request, body: unknown, status = 200) =>
  NextResponse.json(body, { status, headers: { ...cors(req), "Cache-Control": "no-store" } });

export function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: cors(req) });
}

export async function POST(req: Request) {
  if (!req.headers.get("authorization")?.startsWith("Bearer ")) return answer(req, { ok: false, message: "Sign in to continue." }, 401);
  const user = await currentUser();
  if (!user) return answer(req, { ok: false, message: "Sign in to continue." }, 401);
  const read = readExportBody(await req.json().catch(() => null));
  if (!read.ok) return answer(req, read, 400);
  const { from, openingId, candidateIds } = read.value;

  await primeStore({ ...(openingId ? { openingId } : {}), candidateIds });
  const holders = new Map<string, string>();
  if (openingId) {
    const opening = repo.opening(openingId);
    if (!opening) return answer(req, { ok: false, message: "That opening is no longer there." }, 404);
    const assignment = repo.assignmentFor(openingId, user.id) ?? null;
    const onStrategy = repo.strategyAssignments(openingId).some((r) => r.doneBy.includes(user.id));
    if (!seatFor(user, assignment?.role ?? null, onStrategy).canSeeSourcing) return answer(req, { ok: false, message: "Only the opening's team can export its people." }, 403);
    for (const a of repo.applications(openingId)) if (a.ownerTaId) holders.set(a.candidateId, a.ownerTaId);
  } else if (!can(user, "database.read").ok) {
    return answer(req, { ok: false, message: "You do not have access to the database." }, 403);
  }

  const result = exportRows(candidateIds, (id) => repo.candidate(id), { me: user.id, deskWide: isDeskWide(user), holder: (id) => holders.get(id) });
  if (!result.rows.length) return answer(req, { ok: false, message: exportNote(result) ?? "Nobody to export." }, 409);

  if (isConvex()) {
    try {
      await convexMutation("ta/exports:record", { actorId: user.id, from, ...(openingId ? { openingId } : {}), count: result.rows.length, lockedOut: result.lockedOut });
    } catch {
      return answer(req, { ok: false, message: "The export could not be recorded, so nothing was exported. Try again." }, 503);
    }
  }
  console.info(`[ui-export] ${user.id} exported ${result.rows.length} from ${from}${openingId ? ` on ${openingId}` : ""} (${result.lockedOut} locked out)`);
  return answer(req, { ok: true, columns: EXPORT_COLUMNS, rows: result.rows, note: exportNote(result), title: openingId ? repo.opening(openingId)?.title ?? "Opening" : "Database" });
}
