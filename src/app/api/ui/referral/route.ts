/**
 * The new UI's Referees chat on the real referees (2 Dec 2026). It answered from twelve
 * made-up referees even signed in, so every search looked like Dialog. Now it runs old
 * AURA's own Referral Search (/database/referral): the same reading of the sentence and
 * the same lookup, so both screens find the same people.
 *
 * POST { q, drop? }: `q` is the chat's messages one per line (newest last); `drop` the
 * chips the TA took off. Read only. Phone numbers and emails go out, so it needs
 * database.read like the old page. Only new.career141.com may call it from a browser.
 */
import { NextRequest, NextResponse } from "next/server";
import { isConvex } from "@/data/mode";
import { can } from "@/lib/auth";
import { findByNames } from "@/lib/nameCheck";
import { referralSearch } from "@/lib/referralSearch";
import { currentUser } from "@/lib/session";
import { uiCors } from "@/lib/uiCors";
import { readReferralBody, uiReferees, type UiCv } from "@/lib/uiReferral";
import { safeErrorMessage } from "@/lib/userError";

export const dynamic = "force-dynamic";

const cors = (req: Request) => uiCors(req.headers.get("origin"), "POST, OPTIONS");
const answer = (req: Request, body: unknown, status = 200) => NextResponse.json(body, { status, headers: cors(req) });

export function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: cors(req) });
}

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return answer(req, { ok: false, message: "Sign in to continue." }, 401);
  const may = can(user, "database.read");
  if (!may.ok) return answer(req, { ok: false, message: may.message }, 403);
  if (!isConvex()) return answer(req, { ok: false, message: "Referral Search needs the TA System backend." }, 503);
  const read = readReferralBody(await req.json().catch(() => null));
  if (!read.ok) return answer(req, read, 400);
  const { q, drop } = read.body;
  try {
    const found = await referralSearch(q, drop, user.id);
    // A CV we may hold under the same name, as the old card says (one indexed search each).
    const checks = found.people.length ? await findByNames(found.people.map((p) => p.name), user.id, { loose: false }).catch(() => []) : [];
    const cvs = new Map<string, UiCv | null>();
    for (const c of checks) {
      const m = c.matches[0];
      cvs.set(c.name, m ? { id: m.id, name: m.fullName, title: m.title ?? "", company: m.employer ?? "", city: m.location ?? "" } : null);
    }
    const { chips, referees } = uiReferees(found, drop, (name) => cvs.get(name) ?? null);
    return answer(req, { ok: true, q, drop, summary: found.summary, total: found.total, deep: found.deep, chips, referees });
  } catch (e) {
    return answer(req, { ok: false, message: safeErrorMessage(e, "The referee search could not run. Try again.") }, 500);
  }
}
