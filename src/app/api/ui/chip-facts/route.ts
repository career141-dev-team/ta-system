/**
 * Non-identifying chip facts for AURA's candidate list filters (8 Dec 2026):
 * Database CVs, LinkedIn Job applicants, Scoops, and Database Search "See all".
 *
 * POST { openingId?: string | null, ids: string[] } (at most 200 ids):
 * - With openingId: checks the person's sourcing seat on that opening (or read-only viewer seat, never client).
 * - Without openingId (Database Search "See all"): checks database.read.
 * - When chip-search is unavailable, quietly returns { ok: true, facts: {} } so the browser falls back.
 */
import { NextRequest, NextResponse } from "next/server";
import { primeStore } from "@/data/prime";
import { repo } from "@/data/store";
import { can } from "@/lib/auth";
import { chipFacts } from "@/lib/chipSearchClient";
import { currentUser } from "@/lib/session";
import { uiCors } from "@/lib/uiCors";

export const dynamic = "force-dynamic";

const MAX_IDS = 200;

const cors = (req: Request) => uiCors(req.headers.get("origin"), "POST, OPTIONS");
const answer = (req: Request, body: unknown, status = 200) => NextResponse.json(body, { status, headers: cors(req) });

export function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: cors(req) });
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return answer(req, { ok: false, message: "Sign in to continue." }, 401);

  const body = (await req.json().catch(() => null)) as { openingId?: unknown; ids?: unknown } | null;
  if (!body || !Array.isArray(body.ids)) {
    return answer(req, { ok: false, message: "An ids list is needed." }, 400);
  }
  const ids = [...new Set(body.ids.map((x) => (typeof x === "string" ? x.trim() : "")).filter((x) => x.length > 0 && x.length <= 80))];
  if (ids.length > MAX_IDS) {
    return answer(req, { ok: false, message: `At most ${MAX_IDS} candidate ids at a time.` }, 400);
  }

  const openingId = typeof body.openingId === "string" ? body.openingId.trim() : "";
  if (openingId) {
    await primeStore({ openingId });
    const opening = repo.opening(openingId);
    if (!opening) return answer(req, { ok: false, message: "That opening is no longer here." }, 404);
    const assignment = repo.assignmentFor(openingId, user.id) ?? null;
    const onStrategy = repo.strategyAssignments(openingId).some((r) => r.doneBy.includes(user.id));
    const seat = can(user, "opening.sourcing", { openingId, assignment, onStrategy });
    const viewerSeat =
      !seat.ok &&
      user.role === "viewer" &&
      assignment?.role !== "client_contact" &&
      can(user, "opening.read", { openingId, assignment, onStrategy }).ok;
    if (!seat.ok && !viewerSeat) return answer(req, { ok: false, message: seat.message }, 403);
  } else {
    const may = can(user, "database.read");
    if (!may.ok) return answer(req, { ok: false, message: may.message }, 403);
  }

  if (!ids.length) return answer(req, { ok: true, facts: {} });
  const facts = await chipFacts(ids);
  if (facts === null) {
    // 11 Dec 2026: returning ok:true, {} made useChipFacts cache failed loads as "done" forever.
    return answer(req, { ok: false, message: "Filter details could not be loaded just now." }, 503);
  }
  return answer(req, { ok: true, facts });
}
