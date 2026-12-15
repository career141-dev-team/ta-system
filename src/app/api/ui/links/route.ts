/**
 * The new UI's Excel Tables (D8a, 19 Nov): the rows and every button, through
 * the old app's own rules.
 *
 * GET ?opening=&location= gives the rows the old table would show this person
 * (scopeLinks: a TA their own plus what a lead put in; leads, ops, TA Support
 * everyone's), each with the same interest, pipeline and "taken by" answers the
 * old table works out, and the person's own L-sheets. POST { do, ...fields } runs
 * the old action for that button (src/lib/uiLinks.ts says which, with which of the
 * old form's fields) through inline(), so every rule stays in one place.
 *
 * Who is asking: the person's Clerk session token (Bearer), read by Clerk exactly
 * like the old page's cookie. Only new.career141.com may call it from a browser.
 */
import { after, NextRequest, NextResponse } from "next/server";
import { matchUnchecked } from "@/lib/cvMatch";
import { rowHasCv } from "@/lib/linkRowHasCv";
import { isRedirectError } from "next/dist/client/components/redirect-error";
import {
  addLeadNote, addLink, addLinkLevel, addLinksBulk, addLinksToPipeline, addLinkTaNote, addLinkToPipeline, assignSelectedWorkLocations,
  assignWorkLocation, chooseCv, decideCvMatch, deleteLink, deleteLinkLevel, extractLinkProfile, findCv, getCompanyReferences, logOutreach,
  moveSelectedCandidates, removeLeadNote, removeLinkTaNote, renameLinkLevel, restoreLinkLevel, saveLinkCall, setLinkInterest,
  toggleEyeMark, toggleLinkAddOn, updateLink,
} from "@/app/actions";
import { GET as exportLinks } from "@/app/api/openings/[id]/links/export/route";
import { extensionToken } from "@/lib/extension";
import { resultOf } from "@/lib/refereeCalls";
import { workdayDate } from "@/lib/workday";
import { primeStore } from "@/data/prime";
import { LINK_LEVEL_UNDO_MS, repo } from "@/data/store";
import { STAGE_LABEL } from "@/data/types";
import { can, isDeskWide, seesEveryTaRow } from "@/lib/auth";
import { inline } from "@/lib/inlineResult";
import { interestOf } from "@/lib/linkViews";
import { awaitingShortlist, movedBackToTables } from "@/lib/pipeline";
import { currentUser } from "@/lib/session";
import { rowApplication } from "@/lib/sharedLinks";
import { redirectUrl } from "@/lib/uiDailyEmail";
import { INTEREST_WORD, readLinkBody, REDIRECTING, type LinkAction } from "@/lib/uiLinks";
import { uiCors } from "@/lib/uiCors";
import { scopeLinks } from "@/lib/visibility";
import { inWorkLocation, workLocationView } from "@/lib/workLocations";

export const dynamic = "force-dynamic";

const RUN: Record<LinkAction, (form: FormData) => Promise<unknown>> = {
  add: addLink, extract: extractLinkProfile, paste: addLinksBulk,
  addSheet: addLinkLevel, deleteSheet: deleteLinkLevel, restoreSheet: restoreLinkLevel, renameSheet: renameLinkLevel,
  eye: toggleEyeMark, addon: toggleLinkAddOn, interest: setLinkInterest, toPipeline: addLinkToPipeline, toPipelineMany: addLinksToPipeline,
  update: updateLink, log: logOutreach, remove: deleteLink, leadNote: addLeadNote, removeLeadNote, note: addLinkTaNote,
  removeNote: removeLinkTaNote, location: assignWorkLocation, locationMany: assignSelectedWorkLocations, cvMatch: decideCvMatch, chooseCv,
  call: saveLinkCall, stageMany: moveSelectedCandidates,
};

const cors = (req: Request) => uiCors(req.headers.get("origin"), "GET, POST, OPTIONS");
const answer = (req: Request, body: unknown, status = 200) => NextResponse.json(body, { status, headers: cors(req) });
const signIn = (req: Request) => answer(req, { ok: false, message: "Sign in to continue." }, 401);

/** What AURA holds on a "may be X" person, so a TA can tell whether the LinkedIn row is
 *  them before pressing Same person (QA 15 Dec 2026: a name alone decided nothing). */
function heldOf(candidateId: string, hasCv: boolean) {
  const c = repo.candidate(candidateId);
  if (!c) return null;
  const openings = [...new Set(repo.applicationsForCandidate(candidateId).map((a) => repo.opening(a.openingId)?.title).filter((t): t is string => !!t))].slice(0, 3);
  return {
    name: c.fullName,
    title: c.currentTitle,
    company: c.currentEmployer,
    location: c.location,
    years: c.totalExperienceYears,
    phone: c.phone,
    email: c.email,
    linkedin: c.linkedinUrl,
    hasCv: hasCv && !c.cvFileMissing,
    jobs: (c.workHistory ?? []).slice(0, 4).map((w) => ({ title: w.title, company: w.employer, years: `${w.fromYear}-${w.toYear ?? "now"}` })),
    openings,
  };
}

export function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: cors(req) });
}

export async function GET(req: NextRequest) {
  const openingId = req.nextUrl.searchParams.get("opening") ?? "";
  const user = await currentUser();
  if (!user) return signIn(req);
  // The old .xlsx export (one sheet per person and L, hyperlinks), with its own rules,
  // handed to the new UI with CORS (2 Dec 2026; was a CSV of the rows on screen).
  if (req.nextUrl.searchParams.get("export")) {
    const sp = new URLSearchParams(req.nextUrl.searchParams);
    sp.delete("export");
    sp.delete("opening");
    // 11 Dec 2026: "Every location" omits location; forward "all" so export includes every location without changing legacy callers.
    if (!sp.get("location")) sp.set("location", "all");
    const res = await exportLinks(new Request(`https://x/api/openings/${encodeURIComponent(openingId)}/links/export?${sp}`, { headers: req.headers }), { params: Promise.resolve({ id: openingId }) });
    const headers = new Headers(res.headers);
    for (const [k, v] of Object.entries(cors(req))) headers.set(k, v);
    headers.set("Access-Control-Expose-Headers", "Content-Disposition");
    return new NextResponse(res.body, { status: res.status, headers });
  }
  await primeStore({ openingId });
  const opening = repo.opening(openingId);
  if (!opening) return answer(req, { ok: false, message: "That opening is no longer here." }, 404);
  // Pasted rows get their CV match after the answer, as the old Excel page did on load (QA 9 Dec, 11 Dec 2026).
  after(() => matchUnchecked(openingId, user.id).catch((e) => console.warn(`[cvMatch ${openingId}]`, (e as Error).message)));
  // Who sees which rows is the old table's own rule (scopeLinks, below); the old page checks nothing more.

  // The same answers as the old table (components/LinkVaultTable.tsx).
  const users = repo.users();
  const nameOf = new Map(users.map((u) => [u.id, u.name]));
  const nameOfId = (id: string) => nameOf.get(id) ?? "";
  const deskWide = new Set(users.filter(isDeskWide).map((u) => u.id));
  const rawLoc = req.nextUrl.searchParams.get("location");
  // 11 Dec 2026: no location asked = "Every location" (all rows, assigned and unassigned).
  // Legacy screens still use workLocationView directly.
  const location = rawLoc ? workLocationView(opening, rawLoc) : null;
  // Referee calls made for each row (2 Dec 2026), newest first, ten at most.
  const today = workdayDate(Date.now());
  type Call = { id: string; referral: string; contactNumber: string; feedback: string; result: "positive" | "negative"; date: string; today: boolean; mine: boolean; by: string };
  const callsOf = new Map<string, Call[]>();
  for (const c of repo.refereeCalls(openingId, {}).filter((c) => c.linkVaultId).sort((a, b) => b.createdAt - a.createdAt)) {
    const list = callsOf.get(c.linkVaultId!) ?? [];
    if (list.length < 10) list.push({ id: c.id, referral: c.referral, contactNumber: c.contactNumber ?? "", feedback: c.feedback, result: resultOf(c), date: c.date, today: c.date === today, mine: c.addedBy === user.id, by: nameOfId(c.addedBy) });
    callsOf.set(c.linkVaultId!, list);
  }
  // The linked people's own facts for the shared filters (gender, education, where
  // they live, notice - meeting 26 Nov 2026): every linked candidate fetched in ONE
  // batch, then read from memory - never one lookup per row (up to 2,000 rows).
  // Undecided "may be X" people too, so the Compare panel can show who they are (QA 15 Dec 2026).
  const linked = [...new Set(repo.linkVault(openingId).flatMap((r) => [r.candidateId, r.cvMatch && !r.cvMatch.decided ? r.cvMatch.candidateId : null]).filter((x): x is string => !!x))];
  if (linked.length) await primeStore({ openingId, candidateIds: linked });
  const rows = scopeLinks(repo.linkVault(openingId), user, (id) => deskWide.has(id))
    .filter(({ row }) => location === null || inWorkLocation(row, location))
    .map(({ row: r }) => {
      const found = r.candidateId
        ? repo.applicationsForCandidate(r.candidateId).find((a) => a.openingId === openingId && inWorkLocation(a, r.workLocationId ?? ""))
        : undefined;
      const onPipeline = found && !movedBackToTables(found) && !awaitingShortlist(found) ? found : null;
      const { app, takenBy } = rowApplication(r, onPipeline, (id) => deskWide.has(id));
      const declined = [...(r.conversationLog ?? [])].reverse().find((l) => l.channel === "Not interested");
      const person = r.candidateId ? repo.candidate(r.candidateId) : null;
      return {
        id: r.id,
        sheet: r.level ?? null,
        name: r.name ?? r.capture?.fullName ?? null,
        title: r.title ?? r.capture?.currentTitle ?? null,
        company: r.company ?? r.capture?.currentCompany ?? null,
        url: r.linkedinUrl,
        phone: r.phoneNumber ?? null,
        phoneSource: r.phoneSource ?? null,
        interest: INTEREST_WORD[interestOf(r, app)] ?? "approach",
        // The stored outcome as it is: the old edit form sends it back with every
        // save, so a phone or name edit never changes it (D8a UI, 20 Nov).
        outcome: r.outcome,
        why: declined?.note ?? null,
        eye: !!r.isEyeMarked,
        hasCv: rowHasCv(r),
        // The linked candidate, so the new UI's "View CV" opens their real CV through
        // /api/ui/cv?candidate= (which checks the reader may open it) - 23 Nov 2026.
        cvId: r.candidateId ?? null,
        // Nothing on file when the row has no linked candidate: every filter lets it through.
        gender: person?.gender ?? null,
        qualification: [person?.educationDegree, person?.qualifications].filter(Boolean).join(" · ") || null,
        education: person?.educationInstitution ?? null,
        home: person?.location ?? r.capture?.location ?? null,
        noticeDays: person?.noticePeriodDays ?? null,
        cvMatch: r.cvMatch && !r.cvMatch.decided ? { name: r.cvMatch.fullName, strength: r.cvMatch.strength, reasons: r.cvMatch.reasons, candidateId: r.cvMatch.candidateId, held: heldOf(r.cvMatch.candidateId, r.cvMatch.hasCv) } : null,
        addOn: !!r.isAddOn,
        pipeline: app ? STAGE_LABEL[app.stage as keyof typeof STAGE_LABEL] ?? app.stage : null,
        appId: app?.id ?? null,
        shortlistedBy: takenBy ? nameOf.get(takenBy) ?? "another TA" : null,
        addedBy: nameOf.get(r.addedBy) ?? "",
        mine: r.addedBy === user.id,
        // TA Support reads every TA's rows but changes only its own (old table, 9 Oct).
        readOnly: seesEveryTaRow(user) && r.addedBy !== user.id && !deskWide.has(r.addedBy),
        createdAt: r.createdAt,
        workLocationId: r.workLocationId ?? null,
        notes: (r.taNotes ?? []).map((n) => ({ id: n.id, note: n.note, mine: n.by === user.id })),
        leadNotes: (r.leadNotes ?? []).map((n) => ({ id: n.id, note: n.note, byRole: n.byRole, by: nameOfId(n.by), at: n.at, mine: n.by === user.id })),
        log: (r.conversationLog ?? []).slice(-20).map((l) => ({ at: l.at, channel: l.channel, note: l.note, by: nameOfId(l.by) })),
        addedById: r.addedBy,
        calls: callsOf.get(r.id) ?? [],
        // The saved LinkedIn capture (extension or Extract), for "See details" (2 Dec 2026).
        profile: r.capture ? {
          name: r.capture.fullName ?? "", headline: r.capture.headline ?? "", place: r.capture.location ?? "",
          title: r.capture.currentTitle ?? "", company: r.capture.currentCompany ?? "", about: r.capture.about ?? "",
          skills: r.capture.skills ?? [],
          experience: (r.capture.experience ?? []).map((x) => ({ title: x.title, company: x.company, period: x.dates ?? "" })),
          education: (r.capture.education ?? []).map((x) => ({ school: x.school, degree: x.detail ?? "" })),
        } : null,
      };
    });
  // A sheet is one person's (old table): the viewer's own L-sheets, or - for someone who sees
  // everyone - the person picked under "Added by" (?by=); and one deleted in the last 10 minutes (Undo).
  const key = location || undefined;
  const seesEveryone = isDeskWide(user) || seesEveryTaRow(user);
  const picked = req.nextUrl.searchParams.get("by") ?? "";
  const owner = seesEveryone && picked && users.some((u) => u.id === picked) ? picked : user.id;
  const sheets = repo.linkLevels(openingId, owner, key).map((l) => ({ n: l.n, at: l.at, name: l.name ?? null }));
  const now = Date.now();
  const undo = owner === user.id ? repo.allLinkLevels(openingId, user.id, key).find((l) => l.deleted && l.deletedAt && now - l.deletedAt < LINK_LEVEL_UNDO_MS) : undefined;
  // Everyone with a row here, for "Added by" and the work-by-person cards.
  const people = [...new Set(repo.linkVault(openingId).map((r) => r.addedBy))].map((id) => ({ id, name: nameOfId(id) })).filter((p) => p.name);
  return answer(req, {
    ok: true,
    rows,
    sheets,
    undo: undo ? { n: undo.n, name: undo.name ?? null } : null,
    locations: (opening.workLocations ?? []).map((w) => ({ id: w.id, name: w.name })),
    canNote: can(user, "link.note").ok,
    seesEveryone,
    sheetOwner: owner,
    people,
    me: user.id,
    today,
    // The browser extension's key, shown on the old table to the same people (Capture from LinkedIn).
    extensionToken: can(user, "opening.sourcing", { openingId, assignment: repo.assignmentFor(openingId, user.id) ?? null }).ok ? extensionToken() : null,
  });
}

export async function POST(req: Request) {
  if (!req.headers.get("authorization")?.startsWith("Bearer ")) return signIn(req);
  const raw = (await req.json().catch(() => null)) as Record<string, unknown> | null;
  // Company Reference only reads: people we hold who worked at the row's company (old row rule).
  if (raw?.do === "companyRefs") {
    if (typeof raw.openingId !== "string" || typeof raw.company !== "string") return answer(req, { ok: false, message: "Which company? Reload and try again." }, 400);
    try {
      return answer(req, await getCompanyReferences({ openingId: raw.openingId, company: raw.company.slice(0, 200), excludeCandidateId: typeof raw.candidateId === "string" ? raw.candidateId : null }));
    } catch {
      return signIn(req);
    }
  }
  // Find CV only reads: database people who may be this profile.
  if (raw?.do === "findCv") {
    if (typeof raw.openingId !== "string" || typeof raw.entryId !== "string") return answer(req, { ok: false, message: "Which profile is this? Reload and try again." }, 400);
    try {
      return answer(req, await findCv({ openingId: raw.openingId, entryId: raw.entryId }));
    } catch {
      return signIn(req);
    }
  }
  const read = readLinkBody(raw);
  if (!read.ok) return answer(req, read, 400);
  const form = new FormData();
  for (const [k, v] of read.fields) form.append(k, v);
  // The CV check runs after the answer for the new UI (R7, 21 Nov: an add took ~9 s).
  if (read.action === "add") form.set("matchLater", "1");
  try {
    const r = await inline(() => RUN[read.action](form));
    return answer(req, { ok: r.ok, message: r.message, confirm: r.confirm });
  } catch (e) {
    const url = isRedirectError(e) ? redirectUrl((e as { digest?: unknown }).digest) : null;
    if (!url || url.startsWith("/signin")) return signIn(req);
    // The sheet actions go back to the old page; that is their "done".
    const msg = new URL(url, "https://x").searchParams.get("msg");
    return answer(req, REDIRECTING.has(read.action) ? { ok: true, message: msg || "Saved." } : { ok: !msg, message: msg || "Saved." });
  }
}
