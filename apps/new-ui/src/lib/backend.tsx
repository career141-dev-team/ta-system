"use client";

// The live backend, straight from the browser (18 Nov 2026).
//
// The old TA System reached Convex through its own Next.js server, which kept a
// copy of the desk in memory and froze while it saved - the cause of the
// slowness. This UI talks to the same Convex backend directly, through the
// signed-in door in the TA repo (career141-dev-team/ta-system, convex/ui).
// The person is their Clerk sign-in (the same accounts as AURA); the backend
// trusts nothing else.
//
// With NEXT_PUBLIC_CONVEX_URL and NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY unset the
// UI runs on its sample data exactly as before, so a build without them (a
// design preview) never tries to sign anyone in.

import { ClerkProvider, SignedIn, SignedOut, useAuth, useClerk, useSignIn } from "@clerk/clerk-react";
import { isClerkAPIResponseError } from "@clerk/clerk-react/errors";
import { ConvexReactClient, useAction, useConvex, useMutation, useQuery } from "convex/react";
import { ConvexProviderWithClerk } from "convex/react-clerk";
import { getFunctionName, makeFunctionReference, type FunctionReference } from "convex/server";
import { createContext, useContext, useEffect, type ReactNode } from "react";
import { setSignedIn, type Role } from "@/lib/role";
import { useBusy } from "@/lib/busy";
import { getViewed, READS_AS, useViewed, viewingNote } from "@/lib/viewAs";
import { goLive, setLiveDay } from "@/lib/workday";
import { setLiveAlerts, type Alert } from "@/app/alerts/data";
import LoginScreen from "@/app/signin/LoginScreen";

const URL = process.env.NEXT_PUBLIC_CONVEX_URL ?? "";
const CLERK_KEY = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? "";

/** True when this build talks to the real backend. */
export const LIVE = Boolean(URL && CLERK_KEY);

const client = LIVE ? new ConvexReactClient(URL) : null;

// Convex's hooks throw when there is no provider - which is every build without the two
// env values (the live design preview). LIVE never changes in a build, so a screen uses
// these two: the real hooks when live, harmless stand-ins when not.
const noMutation = async () => undefined;
// A backend that is slow for a moment (a restart, a 1 s limit) makes Convex's useQuery THROW,
// which dropped the whole page onto "This page couldn't load" (19 Nov). The hook is called
// first, so the rule of hooks holds; a failed answer reads as "still loading" and the next
// answer from the backend replaces it.
// 19 Nov (later): a failed read now says so (READ_FAILED, one object so a screen comparing
// answers does not loop) instead of reading as "loading" for ever, and every read still
// waiting keeps the tab's loading bar running (src/lib/busy.ts) - one place for every screen.
const READ_FAILED = { ok: false as const, message: "Could not read this just now. Reload the page to try again." };
const safeQuery = ((query: Parameters<typeof useQuery>[0], args: Parameters<typeof useQuery>[1]) => {
  let answer: unknown;
  const viewed = useViewed();
  try {
    answer = useQuery(query, args !== "skip" && viewed && READS_AS.has(getFunctionName(query as never)) ? { ...(args as object), as: viewed.id } : args);
  } catch (error) {
    console.warn("[door] a read failed:", error instanceof Error ? error.message.split("\n")[0] : error);
    answer = READ_FAILED;
  }
  useBusy(args !== "skip" && answer === undefined);
  return answer;
}) as typeof useQuery;
export const useDoorQuery = (LIVE ? safeQuery : () => undefined) as typeof useQuery;
/** One read, no subscription: for a big read that should not re-run on every write (TA Track, 21 Nov). */
export const queryOnce = (ref: FunctionReference<"query">, args: Record<string, unknown>): Promise<unknown> => (client ? client.query(ref, args) : Promise.resolve(undefined));
// While an admin views as someone, nothing is written: a press answers in words (viewing note).
const readOnlyWhileViewing = <F extends (...a: never[]) => unknown>(run: F) =>
  ((...a: Parameters<F>) => (getViewed() ? Promise.resolve({ ok: false, message: viewingNote() }) : run(...a))) as unknown as F;
const mutationHook = ((fn: Parameters<typeof useMutation>[0]) => readOnlyWhileViewing(useMutation(fn))) as typeof useMutation;
// The admin assistant only reads and answers, so it may ask while viewing someone.
const actionHook = ((fn: Parameters<typeof useAction>[0]) => {
  const run = useAction(fn);
  return getFunctionName(fn as never) === "ui/adminAsk:ask" ? run : readOnlyWhileViewing(run);
}) as typeof useAction;
export const useDoorMutation = (LIVE ? mutationHook : () => noMutation) as typeof useMutation;
/** The client itself, for one-off reads from an event (the admin asks about a person). Null in sample mode. */
export const useDoorClient = (LIVE ? useConvex : () => null) as () => ReturnType<typeof useConvex> | null;
export const useDoorAction = (LIVE ? actionHook : () => noMutation) as typeof useAction;
/** Headers that prove who is asking, for our own money-spending routes (src/lib/signedIn.ts). */
export const useSignedHeaders = (LIVE
  ? () => {
      const { getToken } = useAuth();
      return async (): Promise<Record<string, string>> => {
        const token = await getToken({ template: "convex" });
        return token ? { Authorization: `Bearer ${token}` } : {};
      };
    }
  : () => async () => ({})) as () => () => Promise<Record<string, string>>;

/** The old server, where the email's CV files and workbook are made (D5 step 3). */
// Local runs set NEXT_PUBLIC_C141_OLD_SERVER so nothing reaches live from a laptop.
export const OLD_SERVER = process.env.NEXT_PUBLIC_C141_OLD_SERVER || "https://ta-system.career141.com";

/** A candidate's CV as a PDF (D6): by application, or a database match by candidate. */
export const cvUrl = (q: { app?: string; candidate?: string }) =>
  `${OLD_SERVER}/api/ui/cv?${q.app ? `app=${encodeURIComponent(q.app)}` : `candidate=${encodeURIComponent(q.candidate ?? "")}`}`;
/** The Prepared CV (the CV with the CAREER141 box stamped), with one-off box details. */
export const preparedCvUrl = (app: string, extra: Record<string, string> = {}) =>
  `${OLD_SERVER}/api/ui/prepared-cv?${new URLSearchParams({ app, ...extra })}`;

// pdf.js and downloads read old-server files with the person's session: the signed-in
// app registers how to get it (CvSession below), the CV viewer asks for it.
let cvSession: () => Promise<Record<string, string>> = async () => ({});
export const cvHeaders = (url: string) => (url.startsWith(OLD_SERVER) ? cvSession() : Promise.resolve({}));
/** Save an old-server file (a CV, a Prepared CV) under a name, with the session. */
export async function saveLiveFile(url: string, name: string): Promise<boolean> {
  const res = await fetch(url, { headers: await cvHeaders(url) }).catch(() => null);
  if (!res?.ok) return false;
  const a = document.createElement("a");
  a.href = globalThis.URL.createObjectURL(await res.blob());
  a.download = name;
  a.click();
  setTimeout(() => globalThis.URL.revokeObjectURL(a.href), 10_000);
  return true;
}
/**
 * The candidate and JD buttons the old server runs for us (D7, ta-system #30):
 * Add-on, Backup, add to another job, the Database CVs shortlist, approve and
 * re-read the JD, interview, offer and placement. A placement goes as a form with
 * the signed offer letter. The answer is the TA System's own sentence.
 */
export async function candidateCall(body: Record<string, unknown>, letter?: File | null): Promise<{ ok: boolean; message: string }> {
  const url = `${OLD_SERVER}/api/ui/candidate`;
  const auth = await cvHeaders(url);
  let init: RequestInit;
  if (letter) {
    const form = new FormData();
    form.append("payload", JSON.stringify(body));
    form.append("letter", letter);
    init = { method: "POST", headers: auth, body: form };
  } else {
    init = { method: "POST", headers: { "Content-Type": "application/json", ...auth }, body: JSON.stringify(body) };
  }
  const res = await fetch(url, init).catch(() => null);
  const got = (await res?.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
  return { ok: !!got?.ok, message: got?.message ?? "Could not reach the TA System. Check your connection and try again." };
}

/** Ticked people as Excel rows, built and logged on the server (PR 3, 30 Nov 2026):
 *  at most 100, another TA's claim left out, every export in the activity log. */
export async function exportPeople(body: { from: "pipeline" | "scoops" | "database-cvs" | "database"; openingId?: string | null; candidateIds: string[] }) {
  const url = `${OLD_SERVER}/api/ui/export`;
  const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json", ...(await cvHeaders(url)) }, body: JSON.stringify(body) }).catch(() => null);
  const got = (await res?.json().catch(() => null)) as { ok?: boolean; message?: string; columns?: string[]; rows?: string[][]; note?: string | null; title?: string } | null;
  if (!got?.ok || !got.columns || !got.rows) return { ok: false as const, message: got?.message ?? "Could not reach the TA System. Check your connection and try again." };
  return { ok: true as const, columns: got.columns, rows: got.rows, note: got.note ?? null, title: got.title ?? "People" };
}

/** One candidate's offers (to name the offer a placement is for). */
export async function candidateOffers(openingId: string, appId: string): Promise<{ id: string; status: string }[] | null> {
  const url = `${OLD_SERVER}/api/ui/candidate?${new URLSearchParams({ opening: openingId, app: appId })}`;
  const res = await fetch(url, { headers: await cvHeaders(url) }).catch(() => null);
  const got = (await res?.json().catch(() => null)) as { ok?: boolean; offers?: { id: string; status: string }[] } | null;
  return got?.ok ? (got.offers ?? []) : null;
}

/** Non-identifying chip facts for up to 200 listed candidates (8 Dec 2026); null on failure so filters fall back cleanly. */
export async function chipFacts<T = unknown>(openingId: string | null | undefined, ids: string[]): Promise<Record<string, T> | null> {
  if (!LIVE || !ids.length) return null;
  const url = `${OLD_SERVER}/api/ui/chip-facts`;
  const res = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await cvHeaders(url)) },
    body: JSON.stringify(openingId ? { openingId, ids } : { ids }),
  }).catch(() => null);
  const got = (await res?.json().catch(() => null)) as { ok?: boolean; facts?: Record<string, T> } | null;
  return got?.ok && got.facts && typeof got.facts === "object" ? got.facts : null;
}

function CvSession() {
  const session = useSessionHeaders();
  useEffect(() => {
    cvSession = session;
  }, [session]);
  return null;
}
/** Headers with the person's plain Clerk session, which the old server reads like its own cookie. */
export const useSessionHeaders = (LIVE
  ? () => {
      const { getToken } = useAuth();
      return async (): Promise<Record<string, string>> => {
        const token = await getToken();
        return token ? { Authorization: `Bearer ${token}` } : {};
      };
    }
  : () => async () => ({})) as () => () => Promise<Record<string, string>>;

// The sign-in screen's Clerk hook, with the same stand-in for a build without a backend.
export const useDoorSignIn = (LIVE ? useSignIn : () => ({ isLoaded: false, signIn: undefined, setActive: undefined })) as typeof useSignIn;

/** Sign out: Clerk's own when live (the menu's Sign out used to be only a link, so nobody was ever signed out). */
export const useDoorSignOut = (LIVE ? () => useClerk().signOut : () => undefined) as () => (() => Promise<void>) | undefined;

/** A Clerk failure in a sentence the person can act on. */
export function errorText(e: unknown): string {
  if (isClerkAPIResponseError(e)) return e.errors[0]?.longMessage ?? e.errors[0]?.message ?? "Could not sign in.";
  return "Could not sign in. Check your connection and try again.";
}

const Live = createContext(false);
/** Whether this screen should read the backend instead of its sample data. */
export const useLive = () => useContext(Live);

export function Backend({ children }: { children: ReactNode }) {
  if (!LIVE || !client) return <>{children}</>;
  return (
    <ClerkProvider publishableKey={CLERK_KEY} afterSignOutUrl="/">
      <ConvexProviderWithClerk client={client} useAuth={useAuth}>
        {/* The owner's sign-in screen (src/app/signin/LoginScreen.tsx), Clerk underneath:
            the same accounts as AURA. */}
        <SignedOut>
          <LoginScreen />
        </SignedOut>
        <SignedIn>
          <Live.Provider value={true}>
            <WhoIsLooking />
            <LiveWorkday />
            <CvSession />
            <LiveBell />
            <KeepSignedIn />
            {children}
          </Live.Provider>
        </SignedIn>
      </ConvexProviderWithClerk>
    </ClerkProvider>
  );
}

// The door's functions, named by path: the TA repo owns their types.
export const door = {
  report: makeFunctionReference<"query">("ui/adminView:report"),
  adminAsk: makeFunctionReference<"action">("ui/adminAsk:ask"),
  whoAmI: makeFunctionReference<"query">("ui/me:whoAmI"),
  setPhone: makeFunctionReference<"mutation">("ui/me:setPhone"),
  setTimeZone: makeFunctionReference<"mutation">("ui/me:setTimeZone"),
  board: makeFunctionReference<"query">("ui/pipeline:board"),
  move: makeFunctionReference<"mutation">("ui/pipeline:move"),
  shortlist: makeFunctionReference<"mutation">("ui/pipeline:shortlist"),
  openings: makeFunctionReference<"query">("ui/openings:list"),
  summary: makeFunctionReference<"query">("ui/opening:summary"),
  openingTargets: makeFunctionReference<"query">("ui/opening:targets"),
  setTargets: makeFunctionReference<"mutation">("ui/opening:setTargets"),
  saveJd: makeFunctionReference<"mutation">("ui/opening:saveJd"),
  saveRequirements: makeFunctionReference<"mutation">("ui/opening:saveRequirements"),
  team: makeFunctionReference<"query">("ui/team:team"),
  setTeam: makeFunctionReference<"mutation">("ui/team:setTeam"),
  setTeamStage: makeFunctionReference<"mutation">("ui/team:setStage"),
  placements: makeFunctionReference<"query">("ui/placements:status"),
  setTarget: makeFunctionReference<"mutation">("ui/placements:setTarget"),
  track: makeFunctionReference<"query">("ui/track:report"),
  feedbackNumbers: makeFunctionReference<"query">("ui/feedbackNumbers:month"),
  masterSearch: makeFunctionReference<"query">("ui/masterSheet:search"),
  masterList: makeFunctionReference<"query">("ui/masterSheet:list"),
  masterOverview: makeFunctionReference<"query">("ui/masterSheet:overview"),
  masterPeople: makeFunctionReference<"query">("ui/masterSheet:people"),
  masterSaved: makeFunctionReference<"query">("ui/masterSheet:saved"),
  masterSave: makeFunctionReference<"mutation">("ui/masterSheet:save"),
  masterUnsave: makeFunctionReference<"mutation">("ui/masterSheet:unsave"),
  masterUse: makeFunctionReference<"mutation">("ui/masterSheet:use"),
  masterHunted: makeFunctionReference<"query">("ui/masterSheet:hunted"),
  masterBrowse: makeFunctionReference<"query">("ui/masterSheet:browse"),
  masterAsk: makeFunctionReference<"action">("ui/masterAsk:read"),
  masterIdeas: makeFunctionReference<"query">("ui/masterSheet:ideas"),
  masterAddIdea: makeFunctionReference<"mutation">("ui/masterSheet:addIdea"),
  masterHelped: makeFunctionReference<"mutation">("ui/masterSheet:helped"),
  // The old library by position (9 Dec 2026): years, position cards, one position, its CVs, a read sheet, a file link.
  pastYears: makeFunctionReference<"query">("ui/masterSheet:years"),
  pastPositions: makeFunctionReference<"query">("ui/masterSheet:positions"),
  pastPosition: makeFunctionReference<"query">("ui/masterSheet:position"),
  pastFiles: makeFunctionReference<"query">("ui/masterSheet:files"),
  pastSheet: makeFunctionReference<"query">("ui/masterSheet:sheetFile"),
  pastSheetRows: makeFunctionReference<"query">("ui/masterSheet:sheetRowsOf"),
  pastLink: makeFunctionReference<"action">("ui/pastFile:link"),
  followUpChat: makeFunctionReference<"query">("ui/followUp:chat"),
  followUpAct: makeFunctionReference<"mutation">("ui/followUp:act"),
  accessAvailable: makeFunctionReference<"query">("ui/access:available"),
  accessRequest: makeFunctionReference<"mutation">("ui/access:request"),
  accessPending: makeFunctionReference<"query">("ui/access:pending"),
  accessDecide: makeFunctionReference<"mutation">("ui/access:decide"),
  setFollowUp: makeFunctionReference<"mutation">("ui/opening:setFollowUp"),
  setConfidential: makeFunctionReference<"mutation">("ui/opening:setConfidential"),
  rerunMatching: makeFunctionReference<"mutation">("ui/opening:rerunMatching"),
  setQuestions: makeFunctionReference<"mutation">("ui/manage:setQuestions"),
  scoops: makeFunctionReference<"query">("ui/opening:scoops"),
  matches: makeFunctionReference<"query">("ui/opening:matches"),
  strategies: makeFunctionReference<"query">("ui/opening:strategies"),
  postApplicants: makeFunctionReference<"query">("ui/opening:postApplicants"),
  acceptStrategies: makeFunctionReference<"mutation">("ui/manage:acceptStrategies"),
  submitStrategies: makeFunctionReference<"mutation">("ui/manage:submitStrategies"),
  removeFromOpening: makeFunctionReference<"mutation">("ui/manage:removeFromOpening"),
  notForJob: makeFunctionReference<"mutation">("ui/manage:notForJob"),
  addPost: makeFunctionReference<"mutation">("ui/posts:addPost"),
  updatePost: makeFunctionReference<"mutation">("ui/posts:updatePost"),
  setPostStatus: makeFunctionReference<"mutation">("ui/posts:setPostStatus"),
  deletePost: makeFunctionReference<"mutation">("ui/posts:deletePost"),
  moveCvs: makeFunctionReference<"mutation">("ui/posts:moveCvs"),
  moveToOpening: makeFunctionReference<"mutation">("ui/posts:moveToOpening"),
  addLinkedin: makeFunctionReference<"mutation">("ui/manage:addLinkedin"),
  postsList: makeFunctionReference<"query">("ui/posts:list"),
  postSubject: makeFunctionReference<"query">("ui/posts:testSubject"),
  postUnmatched: makeFunctionReference<"query">("ui/posts:unmatched"),
  today: makeFunctionReference<"query">("ui/day:today"),
  compose: makeFunctionReference<"query">("ui/email:compose"),
  settle: makeFunctionReference<"mutation">("ui/email:settle"),
  emails: makeFunctionReference<"query">("ui/email:emails"),
  sendMidday: makeFunctionReference<"action">("ui/emailSend:sendMidday"),
  openMidday: makeFunctionReference<"mutation">("ui/emailSend:openMidday"),
  // AURA on Today (E5 group 1): the TA's desk, and one question to Claude Haiku.
  desk: makeFunctionReference<"query">("ui/desk:desk"),
  things: makeFunctionReference<"query">("ui/desk:things"),
  askToday: makeFunctionReference<"action">("ui/aura:askToday"),
  // AURA reads a new opening's brief and applies corrections (D11 item 1, 20 Nov).
  briefRead: makeFunctionReference<"action">("ui/brief:read"),
  // AURA on a CV: the green box in the TA's words, and questions (D11 item 4).
  cvAsk: makeFunctionReference<"action">("ui/cvAgent:ask"),
  cvMarks: makeFunctionReference<"query">("ui/cvMarks:get"),
  cvMarksSave: makeFunctionReference<"mutation">("ui/cvMarks:save"),
  eodDraft: makeFunctionReference<"action">("ui/eodDraft:notes"),
  // The home chats and the Strategy plan chat, where their word rules stop (D11 item 5).
  homeAsk: makeFunctionReference<"action">("ui/homeAsk:home"),
  planAsk: makeFunctionReference<"action">("ui/homeAsk:plan"),
  // Voice typing: punctuation and grammar once the mic is stopped (30 Nov).
  tidyDictation: makeFunctionReference<"action">("ui/dictation:tidy"),
  // The lead's AURA home (19 Nov): every TA's day, decisions and open roles.
  leadDesk: makeFunctionReference<"query">("ui/lead:desk"),
  adminHome: makeFunctionReference<"query">("ui/adminHome:today"),
  // The Director's and Ops's AURA homes (19 Nov).
  directorDesk: makeFunctionReference<"query">("ui/homes:director"),
  opsDesk: makeFunctionReference<"query">("ui/homes:ops"),
  // AURA's day plan, phase 1 (19 Nov): draft, approve, tick, close.
  planToday: makeFunctionReference<"query">("ui/plan:today"),
  planSaveDraft: makeFunctionReference<"mutation">("ui/plan:saveDraft"),
  planApprove: makeFunctionReference<"mutation">("ui/plan:approve"),
  planReplan: makeFunctionReference<"mutation">("ui/plan:replan"),
  planSetTask: makeFunctionReference<"mutation">("ui/plan:setTask"),
  planClose: makeFunctionReference<"mutation">("ui/plan:close"),
  planTeam: makeFunctionReference<"query">("ui/plan:team"),
  myDay: makeFunctionReference<"query">("ui/myDay:today"),
  searchRecord: makeFunctionReference<"mutation">("ui/searches:record"),
  searchRecent: makeFunctionReference<"query">("ui/searches:recent"),
  searchRemove: makeFunctionReference<"mutation">("ui/searches:remove"),
  searchTurns: makeFunctionReference<"query">("ui/searches:turns"),
  searchProjects: makeFunctionReference<"query">("ui/searches:projects"),
  searchSaveProject: makeFunctionReference<"mutation">("ui/searches:saveProject"),
  searchRemoveProject: makeFunctionReference<"mutation">("ui/searches:removeProject"),
  searchMoveChat: makeFunctionReference<"mutation">("ui/searches:moveChat"),
  liStatus: makeFunctionReference<"query">("ui/linkedinSearch:status"),
  liStart: makeFunctionReference<"mutation">("ui/linkedinSearch:start"),
  liRun: makeFunctionReference<"query">("ui/linkedinSearch:run"),
  liCancel: makeFunctionReference<"mutation">("ui/linkedinSearch:cancel"),
  planSnooze: makeFunctionReference<"mutation">("ui/plan:snooze"),
  planChange: makeFunctionReference<"action">("ui/planTalk:change"),
  scoopUploadUrl: makeFunctionReference<"mutation">("ui/opening:scoopUploadUrl"),
  queueScoop: makeFunctionReference<"mutation">("ui/opening:queueScoop"),
  scoopStatus: makeFunctionReference<"query">("ui/opening:scoopStatus"),
  retryScoop: makeFunctionReference<"mutation">("ui/opening:retryScoop"),
  refreshChecks: makeFunctionReference<"mutation">("ui/day:refreshChecks"),
  startDay: makeFunctionReference<"mutation">("ui/day:start"),
  addPosition: makeFunctionReference<"mutation">("ui/day:addPosition"),
  removePosition: makeFunctionReference<"mutation">("ui/day:removePosition"),
  planApproveChanges: makeFunctionReference<"mutation">("ui/plan:approveChanges"),
  planKeep: makeFunctionReference<"mutation">("ui/plan:keepPlan"),
  planUndo: makeFunctionReference<"mutation">("ui/plan:undo"),
  setWorkType: makeFunctionReference<"mutation">("ui/day:setWorkType"),
  excuseCheck: makeFunctionReference<"mutation">("ui/day:excuseCheck"),
  saveCheck: makeFunctionReference<"mutation">("ui/day:saveCheck"),
  setWorkingStage: makeFunctionReference<"mutation">("ui/day:setWorkingStage"),
  bell: makeFunctionReference<"query">("ui/day:bell"),
  markRead: makeFunctionReference<"mutation">("ui/day:markRead"),
  markAllRead: makeFunctionReference<"mutation">("ui/day:markAllRead"),
};

// Hovering an opening card starts the reads its page asks for first, so the page opens on
// answers already here instead of waiting a round trip to the server (25 Nov 2026). Reads
// only, nothing that writes or spends; the same args the page sends (incl. "view as"), or
// Convex would treat them as different reads. Kept 10 s, then dropped if nobody opened it.
export function prewarmOpening(openingId: string) {
  if (!client) return;
  const as = getViewed()?.id;
  const warm = (query: FunctionReference<"query">, args: Record<string, unknown>) =>
    client.prewarmQuery({ query, args: as && READS_AS.has(getFunctionName(query)) ? { ...args, as } : args, extendSubscriptionFor: 10_000 });
  for (const q of [door.summary, door.openingTargets, door.team, door.placements]) warm(q, { openingId });
  warm(door.board, { openingId, limit: 50 });
}

/** The same for a top-bar page: hovering "Openings" starts its list read (25 Nov: the first visit waited ~0.8 s for it). */
export function prewarmPage(href: string) {
  if (!client) return;
  const as = getViewed()?.id;
  if (href === "/openings")
    client.prewarmQuery({ query: door.openings, args: as && READS_AS.has(getFunctionName(door.openings)) ? { as } : {}, extendSubscriptionFor: 10_000 });
}

/** The board's columns in the backend's words, in the same order as the UI's STAGES. */
export const STAGE_KEYS = [
  "ta_follow_up", "ai_follow_up", "director_review", "director_shortlist", "client_shortlist",
  "interview", "offer", "placed", "rejected", "dropped_out",
] as const;

/** One card as the door sends it (convex/ui/rules.ts toCard). */
export type DoorCard = {
  id: string; stage: string; name: string; title: string | null; company: string | null;
  location: string | null; years: number | null; noticeDays: number | null; phone: string | null;
  email: string | null; channel: string | null; replied: boolean; setNumber: number | null; addOn: boolean;
  backup: boolean; linkedinUrl?: string | null; candidateId?: string | null; stopped?: boolean; fromLinkedInJobs?: boolean; owned: boolean; mine: boolean; lockedBy: string | null; missing: string[];
  gender?: string | null; qualification?: string | null; education?: string | null; certifications?: string[];
  rejectReason?: string | null; droppedOutReason?: string | null;
};
export type DoorBoard = Answer<{
  opening: { id: string; title: string };
  columns: { stage: string; label: string; count: number; capped: boolean; replied: number; noReply: number; cards: DoorCard[] }[];
  stats: { replied: number; noReply: number; byTa?: { name: string; replied: number; noReply: number }[] };
}>;
/** One card on the Openings page, as ui/openings:list sends it. */
export type DoorOpening = { id: string; client: string; title: string; status: "active" | "hold" | "placed" | "lost"; priority: 1 | 2 | 3 | 4 | 5; days: number; team: string[]; made: number; website: boolean; confidential?: boolean };
export type DoorOpenings = Answer<{ openings: DoorOpening[]; capped: string[] }>;
export type DoorDone = Answer<{ message: string }>;

/** The real opening this page shows: ?job=<id> in the address (the id in AURA's own address). */
export function jobFromAddress(): string | null {
  if (typeof window === "undefined") return null;
  return new URLSearchParams(window.location.search).get("job");
}

/** Every door answer: the data, or a sentence saying why not. */
/** One position on the TA's desk (ui/desk:desk). */
export type DoorDeskPosition = {
  id: string; title: string; client: string; priority: string | null; day: number; target: number | null;
  skills: string[]; years: [number, number | null]; salary: string | null; where: string; hiring: string | null;
  pipeline: number; cvsToday: number; director: number; jdApproved: boolean; linkedinLive: boolean;
  /** due = the day the lead set (ms) or null; how = the strategy list's description. */
  strategies: { name: string; waiting: boolean; due?: number | null; done?: boolean; how?: string | null }[];
};
/** AURA's reply on Today (ui/aura:askToday). `where` is a position id on the desk. */
export type AuraReply =
  // start = minutes after midnight, minutes = length (ta-system #44; absent before it).
  // replace: a fresh plan over today's approved one (16 Dec 2026) - "Use this plan" applies it.
  | { kind: "plan"; headline: string; replace?: boolean; steps: { at: string; start?: number; minutes?: number; what: string; where?: string; tone: "brand" | "warn" | "info" | "none" }[] }
  | { kind: "answer"; say: string; rows: { main: string; meta?: string; where?: string }[]; chips: string[]; warn: string[] };

export type Answer<T> = ({ ok: true } & T) | { ok: false; message: string };

export type Me = Answer<{ id: string; name: string; initials: string; email: string; role: string; timeZone?: string | null }>;

/** The signed-in person; undefined while loading, null in sample mode. */
export function useSignedIn(): Me | undefined | null {
  const live = useLive();
  const me = useDoorQuery(door.whoAmI, live ? {} : "skip") as Me | undefined;
  return live ? me : null;
}

/** The backend's role words in the UI's roles. Admin works as a lead does (desk-wide). */
export const ROLE_OF: Record<string, Role> = { ta: "TA", ta_support: "TA Support", ta_lead: "Lead", admin: "Admin", director: "Director", ops: "Ops" };
const TITLE_OF: Record<Role, string> = { TA: "Talent Acquisition", "TA Support": "TA Support", Lead: "TA Lead", Admin: "Admin", Director: "Director", Ops: "Ops" };

/** "Keep me signed in" off: Clerk keeps a session for days, so when the box was left unticked
 *  the session ends with the browser - a new browser session (no mark in sessionStorage) signs out. */
function KeepSignedIn() {
  const { signOut } = useClerk();
  useEffect(() => {
    try {
      if (localStorage.getItem("ta-ui:keep") === "0" && !sessionStorage.getItem("ta-ui:here")) void signOut();
      sessionStorage.setItem("ta-ui:here", "1");
    } catch {}
  }, [signOut]);
  return null;
}

/** Tells every screen who is signed in: their real name and role from the backend. */
function WhoIsLooking() {
  const me = useQuery(door.whoAmI, {}) as Me | undefined;
  useEffect(() => {
    if (!me?.ok) return;
    const role = ROLE_OF[me.role] ?? "TA";
    setSignedIn({ role, name: me.name, email: me.email, title: me.role === "admin" ? "Admin" : TITLE_OF[role] });
  }, [me]);
  // The person's own time zone, from this browser (3 Dec 2026, owner): Colombo, Karachi,
  // Kolkata... Saved once when it differs, so the plan's times and reminders follow it.
  const saveZone = useMutation(door.setTimeZone);
  useEffect(() => {
    if (!me?.ok) return;
    let tz = "";
    try {
      tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {}
    if (tz && tz !== me.timeZone) void saveZone({ timeZone: tz }).catch(() => {});
  }, [me, saveZone]);
  return null;
}

/** One position on today's workday, as ta/workdays:dashboard sends it. */
export type DayCheck = { key: string; label: string; status?: string; progress?: string; exception?: { reason: string } };
export type DayJob = { jobId: string; title: string; workType: "100%" | "Follow-up" | "Add-on"; eodSentAt?: number; checks: DayCheck[]; eodChecks?: DayCheck[] };
export type DayView = { id: string; date: string; startedAt: number; finishedAt: number | null; jobs: DayJob[]; staleChecklists?: string[] };
export type DayPayload = {
  canWork: boolean; active: DayView | null; history: DayView[]; lastFinishedAt: number | null; lastFinishedDate: string | null;
  options: { id: string; title: string; workType?: "100%" | "Follow-up" | "Add-on" }[];
};
export type DoorDay = Answer<{ view: DayPayload }>;

// The work day starts at 5 AM Colombo, not midnight - the backend's workdayDate (src/lib/workday.ts,
// owner 11 Dec 2026: a day lasts until the End of Day email, past midnight too).
const colomboToday = () => new Date(Date.now() - 5 * 3_600_000).toLocaleDateString("en-CA", { timeZone: "Asia/Colombo" });

/** Today's real workday into src/lib/workday.ts, so every screen's gate and Today follow it. */
function LiveWorkday() {
  goLive();
  const viewed = useViewed();
  const got = useQuery(door.today, viewed ? { as: viewed.id } : {}) as DoorDay | undefined;
  const refresh = useMutation(door.refreshChecks);
  useEffect(() => {
    if (!got?.ok) return void (got && setLiveDay("none", null));
    const v = got.view;
    // A day closed by today's EOD is no longer "active": it is the newest in history.
    const day = v.active ?? v.history.find((d) => d.date === colomboToday()) ?? null;
    setLiveDay(day ? { id: day.id, startedAt: day.startedAt, finishedAt: day.finishedAt } : "none", v);
    // Positions computed live: ask for one stored recompute (the old route's step).
    if (v.active?.staleChecklists?.length && !getViewed()) void refresh({ workdayId: v.active.id, jobIds: v.active.staleChecklists }).catch(() => {});
  }, [got, refresh]);
  return null;
}

type DoorNote = { id: string; type: string; title: string; body: string; jobId: string | null };
/** `team` is everyone else's, sent to an admin only. */
type DoorBell = Answer<{ rows: { unreadCount: number; notifications: (DoorNote & { read: boolean })[]; team?: (DoorNote & { owner: string })[] } }>;
// Notifications that ask for something to be done sit under "Needs you"; the rest are updates.
const NEEDS = new Set(["strategy_assigned", "workday_exception", "opening_access_requested", "eod_stuck", "eod_reminder", "workday_expired", "eod_lead_digest"]);
const ICON: Record<string, Alert["icon"]> = { strategy_assigned: "task", workday_exception: "task", eod_reminder: "task", opening_changed: "person", candidate_placed: "person" };

/** Where a notification goes when pressed (25 Nov: every one without an opening went to Today, so an admin's alerts seemed to do nothing). */
function bellHref(type: string, jobId: string | null, title = ""): string | null {
  // A system problem (a mailbox not read, no WhatsApp arriving, a deep CV queue) has no screen of its own:
  // sending the admin to Today looked like the alert did nothing (25 Nov). It is read in place instead.
  if (/^problem:/i.test(title) || type === "mailbox_stalled") return null;
  if (type === "opening_access_requested") return "/openings";
  if (type === "strategy_assigned") return jobId ? `/openings/demo?job=${jobId}&view=strategies` : "/strategy";
  if (type === "scoop_received") return jobId ? `/openings/demo?job=${jobId}&view=scoops` : "/today";
  if (jobId) return `/openings/demo?job=${jobId}`;
  return "/today";
}

/** The person's real notifications into the bell (src/app/alerts/data.ts). */
function LiveBell() {
  const viewed = useViewed();
  const got = useQuery(door.bell, viewed ? { limit: 30, as: viewed.id } : { limit: 30 }) as DoorBell | undefined;
  const one = useMutation(door.markRead);
  const all = useMutation(door.markAllRead);
  useEffect(() => {
    if (!got?.ok) return;
    // A plan reminder's bell row is titled just "AURA" (ui/planRemind): show its words instead (3 Dec 2026).
    const alert = (n: DoorNote) => ({ id: n.id, title: n.type === "aura_reminder" && n.title === "AURA" ? n.body : n.title, body: n.type === "aura_reminder" && n.title === "AURA" ? "Day plan" : n.body, icon: ICON[n.type] ?? "bell", href: bellHref(n.type, n.jobId, n.title) });
    setLiveAlerts(
      [
        ...got.rows.notifications.map((n) => ({ ...alert(n), unread: !n.read, needs: NEEDS.has(n.type), scoop: n.type === "scoop_received" })),
        // Someone else's: to look at, never unread or asking anything of the admin.
        ...(got.rows.team ?? []).map((n) => ({ ...alert(n), body: `${n.owner} · ${n.body}`, unread: false, needs: false, team: true })),
      ],
      (id) => void (id ? one({ notificationId: id }) : all({})).catch(() => {}),
    );
  }, [got, one, all]);
  return null;
}
