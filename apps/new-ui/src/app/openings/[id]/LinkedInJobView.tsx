"use client";

import { ViewSkeleton } from "@/app/Skeleton";
import { door, jobFromAddress, useDoorMutation, useDoorQuery, useLive, type Answer, type DoorDone, cvUrl, candidateCall } from "@/lib/backend";
import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import { DUR, EASE, gsap, useExit, useGSAP, useSwap } from "@/lib/gsap";
import { useMe } from "@/lib/role";
import { matchesAll, useFilters } from "@/lib/filters";
import { useWorkdayGate } from "@/lib/workday";
import { BackButton, LinkedInIcon } from "./PipelineBoard";
import { CareerColumns, FilterChips, FiltersPanel, NEWEST, ROW_ACT, ROW_CHECK, ROW_PAD, ROW_WHO, Ring, bySort, chipsOf, countOf, factTicks, keep, periodOf, rowGrid, useChipFacts, usePanelFilters } from "./DatabaseCvsView";
import type { Person } from "../../database/aura";
import { usePlaces } from "@/lib/places";
import MoveForm from "./MoveForm";
import { warmPdf } from "./CvPages";
import MoveDialog from "./MoveDialog";
import { profileUrl } from "./filters";
import { HOME } from "../createRules";
import { STAGES } from "./pipelineRules";
import Toast from "./Toast";
import { sendToPipeline } from "./pipelineInbox";
import { useJdApproved } from "./jdState";
import { nearTitle } from "./postTitle";
import { FIELD_PILL, educationText, useAllPlaces } from "./filters";
import WorkdayBlocked from "./WorkdayBlocked";
import { useLiftMenu } from "./liftMenu";

const CvPreview = dynamic(() => import("./CvPreview"), { ssr: false });

// The LinkedIn Job view (Figma 713:1385, built by a teammate) with the TA System's
// own rules for posts and applicants added on the owner's go (13 Nov 2026; the old
// page is openings/[id]/linkedin-job + components/PostManager.tsx):
//   - a post is Draft, Live, Paused or Closed; it goes live only once the opening's
//     job description is approved;
//   - each post has a Recruiter link (files applications to it) and a Public link
//     (sent to candidates), and says so when one is missing;
//   - LinkedIn, Meta campaign or Email campaign posts; a campaign has a short code;
//   - "All posts" is the one pool of applicants across every post;
//   - Not a fit needs a reason; another TA's applicant is locked;
//   - Move to another post: the ticked CVs, from a paused post into a live one;
//   - Copy to another opening: ticked CVs nobody has started on, into one of its
//     live posts, where they arrive as New and say where they came from. They
//     stay on this post too (30 Nov 2026).
// Placeholder data; with the backend each post reads its own first page of
// applicants for the open tab, and `more` is the stored count not on that page.

type Tab = "new" | "shortlisted" | "notfit";
type Status = "draft" | "live" | "paused" | "closed";
type Channel = "linkedin" | "facebook" | "email_campaign";
type Applicant = {
  id: string;
  candidateId?: string;
  name: string;
  title: string;
  location: string;
  company: string;
  applied: string;
  fit: number;
  years: number;
  age?: number | null;
  level?: number | null;
  languages?: string[];
  gender?: string | null;
  industry?: string | null;
  qualification?: string | null;
  education?: string | null;
  certifications?: string[];
  /** Filter tags from the record, as on Database CVs. */
  industries?: string[];
  school?: string;
  nationality?: string;
  country?: string;
  /** The career shown in the result row, newest first (the sample has more than the CV read). */
  career?: { period: string; title: string; company: string }[];
  /** A few skills for the row (placeholder until the CV is read). */
  skills?: string[];
  /** Notice period in days; 0 = can start now. */
  notice: number;
  /** False when the record holds no notice period / no years (the 0 above is then not a fact). */
  noticeOnFile?: boolean;
  yearsOnFile?: boolean;
  /** The CV file (a demo PDF; made-up people). */
  cv?: string;
  lockedBy?: string;
  /** Where a TA moved this CV from (another opening's post). */
  movedFrom?: { opening: string; post: string; copied?: boolean } | null;
  /** Where their application came in (linkedin, email, email_campaign, facebook, etc.). */
  sourceChannel?: string;
  /** Their LinkedIn profile as the record holds it. */
  linkedin?: string;
};
type Post = {
  id: string;
  title: string;
  aliases: string[];
  city: string;
  country: string;
  owner: string;
  /** Signed in: the owner's user id (null = nobody), which decides who sees the post. */
  ownerId?: string | null;
  channel: Channel;
  code?: string;
  recruiterLink: string;
  publicLink: string;
  status: Status;
  /** Hire from the referee table (the referees / people who applied) for this role. */
  referee?: boolean;
  /** CVs that reached this post today. */
  today: number;
  more: Record<Tab, number>;
  applicants: Record<Tab, Applicant[]>;
};

// Placeholders: whether the opening's job description is approved (a post goes live
// only after), the TAs a post can be given to, and the open set a shortlist joins.
const TEAM = ["Chathura", "Dinuka", "Hasini", "Nimal"];
const OPEN_SET = 3;

const NEW: Applicant[] = [
  // Names match the demo CV files in public/cvs, so a row opens its own CV.
  { id: "a1", name: "Kasun Perera", title: "SAP S/4HANA Lead", location: "Colombo", company: "Virtusa", applied: "Applied 2 h ago", fit: 92, years: 9, age: 34, gender: "Male", industry: "IT & Software", qualification: "BSc Computer Science", education: "University of Moratuwa", career: [{ period: "2023 – Now", title: "SAP S/4HANA Lead", company: "Virtusa" }, { period: "2019 – 2023", title: "SAP FICO Consultant", company: "Hemas" }], skills: ["SAP S/4HANA","Finance","Leadership"], notice: 30, cv: "/cvs/s2.pdf" },
  { id: "a2", name: "Ishara Fernando", title: "SAP Solution Architect", location: "Colombo", company: "Virtusa", applied: "Applied 5 h ago", fit: 88, years: 11, age: 38, gender: "Female", industry: "IT & Software", qualification: "MSc Information Systems", education: "University of Colombo", career: [{ period: "2021 – Now", title: "SAP Solution Architect", company: "Virtusa" }, { period: "2016 – 2021", title: "SAP Basis Lead", company: "Softlogic" }], skills: ["SAP","Architecture","Integration"], notice: 60, cv: "/cvs/s3.pdf" },
  { id: "a3", name: "Tharindu Silva", title: "SAP FICO Manager", location: "Katunayake", company: "Brandix", applied: "Applied yesterday", fit: 77, years: 4, age: 29, gender: "Male", industry: "Manufacturing", qualification: "BSc Accounting", education: "University of Kelaniya", career: [{ period: "2024 – Now", title: "SAP FICO Manager", company: "Brandix" }, { period: "2022 – 2024", title: "Financial Accountant", company: "MAS Bodyline" }], skills: ["SAP FICO","Finance","Reporting"], notice: 0, cv: "/cvs/s4.pdf", lockedBy: "Hasini" },
  { id: "a4", name: "Ruwan Bandara", title: "SAP Project Manager", location: "Colombo", company: "Hemas", applied: "Applied yesterday", fit: 74, years: 6, age: 42, gender: "Male", industry: "Finance", qualification: "MBA", education: "University of Sri Jayewardenepura", career: [{ period: "2022 – Now", title: "SAP Project Manager", company: "Hemas" }, { period: "2019 – 2022", title: "ERP Support Lead", company: "Lanka Tiles" }], skills: ["SAP","Project management","Rollouts"], notice: 90, cv: "/cvs/s6.pdf" },
];
const NONE = (): Record<Tab, Applicant[]> => ({ new: [], shortlisted: [], notfit: [] });
const ZERO = (): Record<Tab, number> => ({ new: 0, shortlisted: 0, notfit: 0 });

/** An applicant as the shared Database CVs filters and ticks read a person. */
const toPerson = (a: Applicant): Person => ({
  id: a.id, candidateId: a.candidateId, name: a.name, title: a.title, company: a.company, city: a.location, cv: a.cv,
  years: a.yearsOnFile === false ? 0 : a.years,
  notice: a.noticeOnFile === false ? Number.NaN : Math.round(a.notice / 30),
  noticeDays: a.noticeOnFile === false ? Number.NaN : a.notice,
  gender: a.gender ?? undefined,
  age: a.age ?? undefined,
  level: a.level ?? undefined,
  languages: a.languages,
  education: educationText(a) || undefined,
  quals: [a.qualification, ...(a.certifications ?? [])].filter((v): v is string => !!v),
  industries: a.industries ?? (a.industry ? [a.industry] : []),
  school: a.school ?? a.education ?? undefined,
  nationality: a.nationality,
  country: a.country,
  tags: a.skills ?? [],
  score: a.fit,
  career: a.career,
});

const POSTS: Post[] = [
  {
    id: "p1", title: "SAP Transformation Lead", aliases: ["SAP Lead", "S/4 Lead"], city: "Colombo", country: "Sri Lanka", owner: "Chathura",
    channel: "linkedin", recruiterLink: "linkedin.com/talent/hire/1528413625", publicLink: "linkedin.com/jobs/view/3812345678",
    status: "live", today: 14, more: { new: 10, shortlisted: 6, notfit: 21 }, applicants: { ...NONE(), new: NEW },
  },
  {
    id: "p2", title: "Senior Manager — SAP (hybrid)", aliases: ["SAP Senior Manager"], city: "Colombo", country: "Sri Lanka", owner: "Dinuka",
    channel: "linkedin", recruiterLink: "linkedin.com/talent/hire/1529917402", publicLink: "",
    status: "live", today: 4, more: ZERO(), applicants: { ...NONE(), new: NEW.slice(0, 2).map((a) => ({ ...a, id: "b" + a.id, lockedBy: undefined })) },
  },
  {
    id: "p3", title: "ERP Programme Manager", aliases: ["ERP PM"], city: "Kandy", country: "Sri Lanka", owner: "Chathura",
    channel: "linkedin", recruiterLink: "", publicLink: "linkedin.com/jobs/view/2912345678",
    status: "paused", today: 0, more: { new: 3, shortlisted: 0, notfit: 2 }, applicants: NONE(),
  },
];

const TABS: [Tab, string][] = [
  ["new", "New"],
  ["shortlisted", "Shortlisted"],
  ["notfit", "Not a fit"],
];
const STATUS_LABEL: Record<Status, string> = { draft: "Draft", live: "Live", paused: "Paused", closed: "Closed" };
const ALL = "all";
const WEB_AUTO = "__web_campaign__";

const initials = (name: string) =>
  name
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

// Sizes, colours, corners and shadows from DESIGN.md.
const BTN =
  "flex items-center gap-2 whitespace-nowrap rounded-full py-[max(0.625rem,7px)] pl-[max(1.25rem,14px)] pr-[max(1.375rem,15px)] text-small font-medium transition-colors";
const GHOST = BTN + " border border-border-strong bg-surface text-ink hover:bg-surface-2 disabled:opacity-40 disabled:hover:bg-surface";
const CAPTION = "text-caption font-medium";
const CHIP = CAPTION + " rounded-full px-[max(0.75rem,9px)] py-[max(0.25rem,3px)]";
const FIELD =
  "h-[max(2.375rem,40px)] w-full rounded-full border border-brand/50 bg-surface px-[max(1.375rem,14px)] text-body text-ink outline-none placeholder:text-ink-3 focus:border-brand focus:ring-2 focus:ring-brand/15";

const DOT: Record<Status, string> = { live: "bg-brand-leaf", paused: "bg-warn", draft: "bg-ink-3", closed: "bg-border-strong" };
const STATUS_CHIP: Record<Status, string> = {
  live: "bg-success-soft text-success",
  paused: "bg-warn-soft text-warn",
  draft: "bg-surface-2 text-ink-2",
  closed: "bg-surface-2 text-ink-3",
};
// The same violet as the opening's own RefereeBadge.
const REFEREE_CHIP = CHIP + " bg-violet-soft text-violet";
const FADE_OUT = { opacity: 0 };

// Signed in, New is the backend's count for every post, opened or not.
const count = (p: Post & { waiting?: number }, t: Tab) => (t === "new" && p.waiting !== undefined ? p.waiting : p.applicants[t].length + p.more[t]);

/** The LinkedIn Job view: the opening's posts on the left, the chosen post's (or all
 *  posts') applicants on the right, each to be shortlisted or marked not a fit. */
type DoorPosts = Answer<{
  me: string;
  webCampaign?: { waiting: number; today: number };
  posts: { id: string; title: string; status: Status; channel: string; aliases: string[]; city: string; country: string; code: string | null; link: string; publicLink: string; referee?: boolean; owner: string; ownerId?: string | null; today: number; waiting?: number }[];
}>;
type DoorApps = Answer<{
  me: string;
  names: Record<string, string>;
  people: { id: string; candidateId?: string; name: string; title: string | null; company: string | null; location: string | null; years: number | null; noticeDays: number | null; gender: string | null; age: number | null; level?: number | null; languages?: string[]; qualification: string | null; education: string | null; certifications: string[]; industries?: string[]; school?: string | null; nationality?: string | null; country?: string | null; ownerId: string | null; addedAt: number; stage: string; movedFrom: { opening: string; post: string; copied?: boolean } | null; score?: number | null; linkedinUrl?: string | null; postId?: string | null; sourceChannel?: string | null; jobs?: { title: string | null; company: string | null; startDate: string | null; endDate: string | null }[] }[];
}>;
type DoorPerson = Extract<DoorApps, { ok: true }>["people"][number];
// A post's applicant by its stage: still to look at, shortlisted (any stage after), or turned down.
const tabOf = (stage: string): Tab => (stage === "new_cvs" || stage === "matched_candidates" ? "new" : stage === "rejected" ? "notfit" : "shortlisted");
const firstName = (n?: string) => n?.split(" ")[0];
const ago = (t: number) => {
  const h = Math.floor((Date.now() - t) / 3_600_000);
  return h < 1 ? "Applied just now" : h < 24 ? `Applied ${h} h ago` : h < 48 ? "Applied yesterday" : `Applied ${Math.floor(h / 24)} days ago`;
};

const WEBSITE_EMAIL = "job@career141.com";
const sourceKind = (sourceChannel?: string | null, postChannel?: Channel): "linkedin" | "email" | "meta" | "other" => {
  const s = (sourceChannel ?? "").toLowerCase();
  if (s === "email" || s === "email_campaign") return "email";
  if (s === "meta_campaign" || s === "facebook") return "meta";
  if (s === "linkedin") return "linkedin";
  if (postChannel === "email_campaign") return "email";
  if (postChannel === "facebook") return "meta";
  if (postChannel === "linkedin") return "linkedin";
  return "other";
};
const SOURCE_BADGE: Record<"linkedin" | "email" | "meta" | "other", { label: string; cls: string }> = {
  linkedin: { label: "LinkedIn", cls: "bg-info-soft text-info" },
  email: { label: "Email / Web", cls: "bg-violet-soft text-violet" },
  meta: { label: "Meta", cls: "bg-warn-soft text-warn" },
  other: { label: "Other", cls: "bg-surface-2 text-ink-2" },
};
const campaignSubject = (p: { title: string; code?: string }) =>
  p.code ? `Application: ${p.title} [${p.code}]` : `Application: ${p.title}`;

export default function LinkedInJobView() {
  // Live: the opening's posts (ui/posts:list) and the chosen post's applicants
  // (ui/opening:postApplicants); every button saves through the backend's rules.
  const isLive = useLive();
  const job = isLive ? jobFromAddress() : null;
  const summary = useDoorQuery(door.summary, job ? { openingId: job } : "skip") as Answer<{ opening: { title: string | null } }> | undefined;
  const openingTitle = summary?.ok ? (summary.opening.title?.trim() ?? "") : "";
  const doAdd = useDoorMutation(door.addPost);
  const doUpdate = useDoorMutation(door.updatePost);
  const doStatus = useDoorMutation(door.setPostStatus);
  const doDelete = useDoorMutation(door.deletePost);
  const doMove = useDoorMutation(door.moveCvs);
  const doLinkedin = useDoorMutation(door.addLinkedin);
  const doMoveOut = useDoorMutation(door.moveToOpening);
  const doShortlist = useDoorMutation(door.shortlist);
  const doReject = useDoorMutation(door.move);
  // A post goes live only with the JD approved: the opening's one flag (jdState).
  const JD_APPROVED = useJdApproved();
  const me = useMe();
  const [allPosts, setPosts] = useState(isLive ? [] : POSTS);
  const realPosts = useDoorQuery(door.postsList, job ? { openingId: job } : "skip") as DoorPosts | undefined;
  const [seenPosts, setSeenPosts] = useState<DoorPosts | undefined>(undefined);
  if (realPosts !== seenPosts) {
    setSeenPosts(realPosts);
    if (realPosts?.ok)
      setPosts((old) =>
        realPosts.posts.map((p) => ({
          id: p.id, title: p.title, aliases: p.aliases, city: p.city, country: p.country, owner: p.owner, ownerId: p.ownerId ?? null,
          channel: (["linkedin", "facebook", "email_campaign"].includes(p.channel) ? p.channel : "linkedin") as Channel,
          code: p.code ?? undefined, recruiterLink: p.link, publicLink: p.publicLink, referee: p.referee, status: p.status, today: p.today, waiting: p.waiting,
          more: ZERO(), applicants: old.find((o) => o.id === p.id)?.applicants ?? NONE(),
        })),
      );
  }
  // The TA System's visibility: a lead sees every post, a TA only the posts they own
  // (plus the All posts pool of those). Other TAs' claimed people still show, locked.
  // Signed in it is by the owner's id, not the first name (two people can share one), and a
  // post nobody owns shows to the team (QA 9 Dec: TAs could not find their Recruiter applicants).
  const meId = realPosts?.ok ? realPosts.me : null;
  const ownsPost = (p: Post) => (meId ? !p.ownerId || p.ownerId === meId : p.owner === me.first);
  const posts = allPosts.filter((p) => me.lead || ownsPost(p));
  const canEdit = (p: Post) => me.lead || ownsPost(p);
  const [chosen, setChosen] = useState<string>(isLive ? ALL : POSTS[0].id);
  // Eight rows a tab; "Show N more" opens the rest, until the post or tab changes.
  const [fullKey, setFullKey] = useState("");
  const [tab, setTab] = useState<Tab>("new");
  const [editing, setEditing] = useState<Post | "new" | null>(null);
  const [dialogChannel, setDialogChannel] = useState<Channel>("linkedin");
  const [poolChannel, setPoolChannel] = useState<"all" | "linkedin" | "email" | "meta">("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const dialogShown = useExit(dialogOpen, dialog, FADE_OUT);
  // Not a fit asks for a reason first, in the Pipeline's own reason window.
  const [ask, setAsk] = useState<{ a: Applicant; postId: string } | null>(null);
  const [askOpen, setAskOpen] = useState(false);
  const askBox = useRef<HTMLDivElement>(null);
  const askShown = useExit(askOpen, askBox, FADE_OUT);
  const gate = useWorkdayGate();
  const [notice, setNotice] = useState<{ bold: string; rest: string; n: number; warn?: boolean } | null>(null);
  const say = (bold: string, rest: string, warn?: boolean) => setNotice((n) => ({ bold, rest, warn, n: (n?.n ?? 0) + 1 }));
  const side = useRef<HTMLElement>(null);
  useSwap(side, `${chosen}-${tab}`);
  // The TA System's list tools, as in Scoops: search and filters on Apply (or Enter),
  // tick several by their initials and Shortlist selected, a click reads the CV.
  // The applicant filters are kept per opening for the visit (src/lib/filters.ts).
  const scope = typeof window === "undefined" ? "" : (jobFromAddress() ?? "demo");
  const { f: draft, set: setFilters } = useFilters("linkedin:" + scope, { q: "" });
  // The same Filters panel as Database CVs, a second page beside the list.
  const [pf, setPf] = usePanelFilters("linkedin-panel:" + scope);
  const places = usePlaces();
  useAllPlaces(places?.all);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const fBtn = useRef<HTMLButtonElement>(null);
  const closeFilters = () => {
    setFiltersOpen(false);
    requestAnimationFrame(() => fBtn.current?.focus());
  };
  // "Shortlist selected" turns the tickboxes on; the button then shows the count and
  // runs the shortlist, with a drawn tick (as in Scoops).
  const [selecting, setSelecting] = useState(false);
  const [done, setDone] = useState(false);
  const tickPath = useRef<SVGPathElement>(null);
  useEffect(() => {
    const p = tickPath.current;
    if (!done || !p) return;
    const len = p.getTotalLength();
    gsap.fromTo(p, { strokeDasharray: len, strokeDashoffset: len }, { strokeDashoffset: 0, duration: DUR.base, ease: EASE.out });
    const t = setTimeout(() => {
      setDone(false);
      setSelecting(false);
    }, 1200);
    return () => clearTimeout(t);
  }, [done]);
  const [picked, setPicked] = useState<string[]>([]);
  // "Move to" turns the tickboxes on too; the window then asks where.
  const [moving, setMoving] = useState<"post" | "opening" | null>(null);
  const [moveOpen, setMoveOpen] = useState(false);
  const moveBox = useRef<HTMLDivElement>(null);
  const moveShown = useExit(moveOpen, moveBox, FADE_OUT);
  const [reading, setReading] = useState<Applicant | null>(null);
  const [readingOpen, setReadingOpen] = useState(false);
  const cvBox = useRef<HTMLDivElement>(null);
  const readingShown = useExit(readingOpen, cvBox, FADE_OUT);
  // The CV grows out of the applicant's row it was opened from (CvPreview `from`).
  const [cvFrom, setCvFrom] = useState<HTMLElement | null>(null);
  const [cvN, setCvN] = useState(0);

  const all = chosen === ALL;
  const webAuto = chosen === WEB_AUTO;
  const post = all || webAuto ? undefined : (posts.find((p) => p.id === chosen) ?? posts[0]);
  const webCampaign = realPosts?.ok && realPosts.webCampaign ? realPosts.webCampaign : { waiting: 0, today: 0 };
  const listKey = `${chosen}-${tab}`;
  const realApps = useDoorQuery(door.postApplicants, job && post ? { openingId: job, postId: post.id, limit: 200 } : "skip") as DoorApps | undefined;
  // All posts & built-in Website/Email bucket, signed in: one read of the whole opening pool (as old AURA).
  const realPool = useDoorQuery(door.postApplicants, job && (all || webAuto) ? { openingId: job, limit: 400 } : "skip") as DoorApps | undefined;
  const [seenApps, setSeenApps] = useState<DoorApps | undefined>(undefined);
  const [pool, setPool] = useState<{ a: Applicant; postId: string; postTitle: string; tab: Tab }[]>([]);
  const [seenPool, setSeenPool] = useState<DoorApps | undefined>(undefined);
  if (realPool !== seenPool) {
    setSeenPool(realPool);
    if (realPool?.ok)
      setPool(
        realPool.people.map((x) => ({
          a: toApplicant(x, realPool),
          postId: x.postId ?? "",
          postTitle: allPosts.find((p) => p.id === x.postId)?.title ?? "No post",
          tab: tabOf(x.stage),
        })),
      );
  }
  if (realApps !== seenApps) {
    setSeenApps(realApps);
    if (realApps?.ok && post) {
      const by = NONE();
      for (const x of realApps.people) by[tabOf(x.stage)].push(toApplicant(x, realApps));
      const pid = post.id;
      setPosts((l) => l.map((p) => (p.id === pid ? { ...p, applicants: by } : p)));
    }
  }
  function toApplicant(x: DoorPerson, d: { me: string; names: Record<string, string> }): Applicant {
    return {
          id: x.id, candidateId: x.candidateId, cv: cvUrl({ app: x.id }), name: x.name, title: x.title ?? "", location: x.location ?? "", company: x.company ?? "", applied: ago(x.addedAt),
          // fit 0 = not scored yet; the row and filters treat it so.
          linkedin: x.linkedinUrl ?? undefined,
          fit: Math.round(x.score ?? 0), years: x.years ?? 0, notice: x.noticeDays ?? 0, yearsOnFile: x.years != null, noticeOnFile: x.noticeDays != null,
          age: x.age, level: x.level, languages: x.languages, gender: x.gender, qualification: x.qualification, education: x.education, certifications: x.certifications,
          industries: x.industries, school: x.school ?? undefined, nationality: x.nationality ?? undefined, country: x.country ?? undefined,
          career: x.jobs?.length ? x.jobs.map((j) => ({ period: periodOf(j.startDate, j.endDate), title: j.title ?? "", company: j.company ?? "" })) : undefined,
          lockedBy: x.ownerId && x.ownerId !== d.me ? firstName(d.names[x.ownerId]) ?? "another TA" : undefined,
          movedFrom: x.movedFrom,
          sourceChannel: x.sourceChannel ?? undefined,
    };
  }
  // One backend answer: a refusal in words, or nothing (the lists re-read themselves).
  const saved = async (call: Promise<unknown>, bold: string, rest: string): Promise<boolean> => {
    try {
      const d = (await call) as DoorDone | undefined;
      if (d && !d.ok) {
        say("Not saved", ` - ${d.message}`, true);
        return false;
      }
      say(bold, rest);
      return true;
    } catch {
      say("Not saved", " - the server could not complete this. Try again.", true);
      return false;
    }
  };
  // A LinkedIn link typed in by hand; false = not saved, so the box stays open.
  const saveLink = async (a: Applicant, postId: string, link: string) => {
    if (!/linkedin\.com\/in\/[^/?#\s]+/i.test(link)) {
      say("Not saved", " - paste a LinkedIn profile link, like linkedin.com/in/name.", true);
      return false;
    }
    if (job) {
      const d = (await (doLinkedin({ applicationId: a.id, url: link }) as Promise<DoorDone | undefined>).catch(() => undefined)) ?? { ok: false, message: "The link could not be saved. Try again." };
      if (!d.ok) {
        say("Not saved", ` - ${d.message}`, true);
        return false;
      }
    } else patch(postId, (p) => ({ ...p, applicants: { ...p.applicants, [tab]: p.applicants[tab].map((x) => (x.id === a.id ? { ...x, linkedin: link } : x)) } }));
    say(a.name, " - LinkedIn link saved");
    return true;
  };
  const live = posts.filter((p) => p.status === "live");
  const emailPostIds = new Set(posts.filter((p) => p.channel === "email_campaign").map((p) => p.id));
  // The applicants on show: one post's, built-in Website/Email bucket, or every post's together (one pool).
  const channelOfRow = (r: { a: Applicant; postId: string }) =>
    sourceKind(r.a.sourceChannel, allPosts.find((p) => p.id === r.postId)?.channel);
  const isWebAutoRow = (r: { a: Applicant; postId: string }) =>
    sourceKind(r.a.sourceChannel) === "email" && !emailPostIds.has(r.postId);
  const rawRows: { a: Applicant; postId: string; postTitle: string }[] =
    webAuto
      ? (job
          ? pool.filter((r) => r.tab === tab && isWebAutoRow(r))
          : posts.flatMap((p) => p.applicants[tab].map((a) => ({ a, postId: p.id, postTitle: p.title }))).filter(isWebAutoRow))
      : all && job
        ? pool.filter((r) => r.tab === tab)
        : (all ? posts : post ? [post] : []).flatMap((p) => p.applicants[tab].map((a) => ({ a, postId: p.id, postTitle: p.title })));
  const rows = all && poolChannel !== "all" ? rawRows.filter((r) => channelOfRow(r) === poolChannel) : rawRows;
  const people = rows.map(({ a }) => toPerson(a));
  const facts = useChipFacts(job, people.map((p) => p.candidateId ?? p.id));
  // "Local" for this list means the post's country (Sri Lanka until the post says otherwise).
  const home = post?.country || posts[0]?.country || HOME;
  const byChosen = bySort(pf.sort, facts);
  const shown = rows
    .filter(({ a }) => {
      const chip = facts.get(a.candidateId ?? a.id);
      return (
        keep(pf, home, facts)(toPerson(a)) &&
        matchesAll(
          draft.q,
          a.name,
          a.title,
          a.company,
          a.location,
          ...(chip?.skills ?? []),
          ...(chip?.quals ?? []),
          ...(a.career ?? []).flatMap((c) => [c.title, c.company]),
        )
      );
    })
    .sort((x, y) => byChosen(toPerson(x.a), toPerson(y.a)));
  const chips = chipsOf(pf, setPf);
  const clearAll = () => {
    setPf(NEWEST);
    setFilters({ q: "" });
  };
  const keyOf = (postId: string, a: Applicant) => postId + ":" + a.id;
  const free = (a: Applicant) => tab === "new" && !a.lockedBy && !gate;
  const pickable = shown.filter(({ a, postId }) => free(a) && picked.includes(keyOf(postId, a)));
  const tabCount = (t: Tab) => {
    if (webAuto) {
      if (job && realPool?.ok) return pool.filter((r) => r.tab === t && isWebAutoRow(r)).length;
      return t === "new" ? webCampaign.waiting : 0;
    }
    if (all) {
      if (job && realPool?.ok) return pool.filter((r) => r.tab === t && (poolChannel === "all" || channelOfRow(r) === poolChannel)).length;
      return posts.reduce((n, p) => n + count(p, t), 0) + (t === "new" ? webCampaign.waiting : 0);
    }
    return post ? count(post, t) : 0;
  };

  // What may be ticked for a move: anyone within the opening; across openings only
  // people nobody has started on (the backend checks again).
  const movable = (a: Applicant, t: Tab) => moving === "post" || (moving === "opening" && t !== "shortlisted" && !a.lockedBy);
  // Ticks hold across the tabs of the post.
  const toMove = post ? TABS.flatMap(([t]) => post.applicants[t].filter((a) => movable(a, t) && picked.includes(keyOf(post.id, a)))) : [];
  const stopMoving = () => {
    setMoving(null);
    setPicked([]);
  };
  // Escape leaves tick mode, as Cancel does (the Move window handles its own Escape).
  useEffect(() => {
    if (!moving || moveOpen) return;
    const key = (e: KeyboardEvent) => e.key === "Escape" && (setMoving(null), setPicked([]));
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [moving, moveOpen]);

  const patch = (id: string, fn: (p: Post) => Post) => setPosts((list) => list.map((p) => (p.id === id ? fn(p) : p)));
  const choose = (id: string) => {
    setChosen(id);
    setTab("new");
    stopMoving();
    setSelecting(false);
  };

  // An applicant leaves New for the tab it was sent to. A shortlist claims the
  // person for this TA, gives the set number and moves them to TA Follow-Up.
  // A shortlisted applicant shows on the Pipeline board, in TA Follow-Up.
  const toBoard = (a: Applicant) =>
    sendToPipeline({ name: a.name, title: a.title, company: a.company, location: a.location, years: a.years, notice: a.notice, cv: a.cv, channel: "L" });
  const send = (a: Applicant, postId: string, to: Tab, reason?: string) => {
    if (gate) return;
    if (job) {
      setPicked((p) => p.filter((k) => k !== keyOf(postId, a)));
      if (to === "shortlisted") void saved(doShortlist({ applicationId: a.id }), a.name, " shortlisted - moved to TA Follow-Up");
      else void saved(doReject({ applicationId: a.id, stage: "rejected", reason: reason ?? "" }), a.name, ` marked not a fit: ${reason}`);
      return;
    }
    patch(postId, (p) => ({
      ...p,
      applicants: { ...p.applicants, new: p.applicants.new.filter((x) => x.id !== a.id), [to]: [a, ...p.applicants[to]] },
    }));
    setPicked((p) => p.filter((k) => k !== keyOf(postId, a)));
    if (to === "shortlisted") {
      toBoard(a);
      say(a.name, ` shortlisted as set ${OPEN_SET} - moved to TA Follow-Up`);
    } else say(a.name, ` marked not a fit: ${reason}`);
  };

  const shortlistPicked = () => {
    if (gate || !pickable.length) return;
    if (job) {
      const n = pickable.length;
      void Promise.all(pickable.map(({ a }) => doShortlist({ applicationId: a.id }) as Promise<DoorDone | undefined>)).then((all) => {
        const no = all.find((d) => d && !d.ok);
        if (no && !no.ok) say("Not all saved", ` - ${no.message}`, true);
        else say(`${n} candidate${n === 1 ? "" : "s"}`, " shortlisted - moved to TA Follow-Up");
      });
      setPicked([]);
      setDone(true);
      return;
    }
    for (const { a, postId } of pickable) {
      toBoard(a);
      patch(postId, (p) => ({
        ...p,
        applicants: { ...p.applicants, new: p.applicants.new.filter((x) => x.id !== a.id), shortlisted: [a, ...p.applicants.shortlisted] },
      }));
    }
    setPicked([]);
    setDone(true);
    say(`${pickable.length} candidate${pickable.length === 1 ? "" : "s"}`, ` shortlisted as set ${OPEN_SET} - moved to TA Follow-Up`);
  };

  const setStatus = (p: Post, status: Status) => {
    if (status === "live" && !JD_APPROVED) return;
    if (job) return void saved(doStatus({ postId: p.id, status }), p.title, ` is ${STATUS_LABEL[status].toLowerCase()} now`);
    patch(p.id, (x) => ({ ...x, status }));
    say(p.title, ` is ${STATUS_LABEL[status].toLowerCase()} now`);
  };
  const remove = (p: Post) => {
    if (job) {
      void saved(doDelete({ postId: p.id }), p.title, " deleted").then((ok) => {
        if (ok) setChosen(ALL);
      });
      return;
    }
    setPosts((list) => list.filter((x) => x.id !== p.id));
    setChosen(ALL);
    say(p.title, " deleted");
  };
  // The ticked CVs move to another post of this opening, or are copied to another
  // opening and stay here.
  const moveTicked = (toPostId: string, label: string) => {
    if (!post || !moving || !toMove.length) return;
    const from = post.id;
    const ids = toMove.map((a) => a.id);
    const n = ids.length;
    const args = { fromPostId: from, toPostId, applicationIds: ids };
    const refused = moving === "post" ? "Not moved" : "Not copied";
    setMoveOpen(false);
    stopMoving();
    if (job)
      // The lists re-read themselves; the backend's sentence says who stayed.
      return void (moving === "post" ? doMove(args) : doMoveOut(args)).then((answer) => {
        const d = answer as DoorDone | undefined;
        if (d && !d.ok) say(refused, ` - ${d.message}`, true);
        else say(d?.message ?? "Done", "");
      }, () => {
        say(refused, " - the server could not do this. Nothing changed.", true);
      });
    if (moving === "opening") return say(`${n} CV${n === 1 ? "" : "s"}`, ` copied to ${label}`);
    const gone = (l: Applicant[]) => l.filter((a) => !ids.includes(a.id));
    setPosts((list) =>
      list.map((p) => {
        if (p.id === from) return { ...p, applicants: { new: gone(p.applicants.new), shortlisted: gone(p.applicants.shortlisted), notfit: gone(p.applicants.notfit) } };
        if (p.id !== toPostId) return p;
        const here = list.find((x) => x.id === from)!.applicants;
        const joins = (t: Tab) => [...p.applicants[t], ...here[t].filter((a) => ids.includes(a.id))];
        return { ...p, applicants: { new: joins("new"), shortlisted: joins("shortlisted"), notfit: joins("notfit") } };
      }),
    );
    say(`${n} CV${n === 1 ? "" : "s"}`, ` moved to ${label}`);
  };

  const savePost = (p: Post, isNew: boolean) => {
    if (job) {
      setDialogOpen(false);
      // ponytail: the dialog picks the owner by name and the backend wants a person's id,
      // so changing who owns a post stays in AURA until the dialog lists real people.
      const call = isNew
        ? doAdd({ openingId: job, title: p.title, channel: p.channel, live: p.status === "live", link: p.recruiterLink, publicLink: p.publicLink, referee: p.referee })
        : doUpdate({ postId: p.id, title: p.title, city: p.city, country: p.country, aliases: p.aliases, link: p.recruiterLink, publicLink: p.publicLink, referee: p.referee });
      return void saved(call, p.title, isNew ? " added" : " saved");
    }
    if (isNew) {
      setPosts((list) => [p, ...list]);
      choose(p.id);
    } else patch(p.id, () => p);
    setDialogOpen(false);
    say(p.title, isNew ? " added" : " saved");
  };
  const openDialog = (p: Post | "new", startChannel: Channel = "linkedin") => {
    setDialogChannel(p === "new" ? startChannel : p.channel);
    setEditing(p);
    setDialogOpen(true);
  };

  const waiting = posts.reduce((n, p) => n + count(p, "new"), 0) + webCampaign.waiting;
  const todayAll = live.reduce((n, p) => n + p.today, 0) + webCampaign.today;
  const linkedinPosts = posts.filter((p) => p.channel === "linkedin");
  const emailPosts = posts.filter((p) => p.channel === "email_campaign");
  const metaPosts = posts.filter((p) => p.channel === "facebook");
  const showAutoWeb = emailPosts.length === 0 || webCampaign.waiting > 0 || webCampaign.today > 0 || pool.some(isWebAutoRow);
  const rejected = STAGES.find((s) => s.name === "Rejected")!;

  const renderPostItem = (p: Post) => (
    <li key={p.id}>
      <PostCard
        on={!all && p.id === post?.id}
        onClick={() => choose(p.id)}
        dot={DOT[p.status]}
        title={p.title}
        referee={p.referee}
        sub={
          p.channel === "email_campaign"
            ? `${p.code ? `${p.code} · ` : ""}${WEBSITE_EMAIL}`
            : `${p.city ? `${p.city} · ` : ""}posted by ${p.owner}`
        }
        chip={p.status === "live" ? `${count(p, "new")} new applicants` : STATUS_LABEL[p.status]}
        chipClass={p.status === "live" ? "bg-info-soft text-info" : STATUS_CHIP[p.status]}
        extra={
          p.status === "live" ? (
            // Under ten CVs today on a live post is worth a look (the TA System's red).
            <span className={CAPTION + (p.today < 10 ? " text-danger" : " text-ink-3")}>{p.today} today</span>
          ) : p.channel === "email_campaign" ? (
            <span className={CAPTION + " text-warn"}>Set Live to track code</span>
          ) : undefined
        }
      />
    </li>
  );

  // Still reading this opening: a skeleton of the view, never an empty list that looks final (19 Nov).
  if (job && realPosts === undefined) return <ViewSkeleton />;
  return (
    <div className="flex min-h-0 flex-1 max-md:flex-col">
      {/* Two pages in one white board, as Database CVs: with Filters open the posts step aside and the filters are the second page. */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col px-[max(1.5rem,14px)] pb-[max(2.5rem,12px)] pt-[max(1.4rem,14px)] max-md:overflow-y-auto max-md:pt-11">
      <div className={"grid min-h-0 flex-1 gap-x-[max(1.75rem,14px)] max-md:grid-cols-1 max-md:gap-y-6 " + (filtersOpen ? "grid-cols-1" : "grid-cols-[minmax(0,27.5rem)_minmax(0,1fr)]")}>
        {/* Posts */}
        <aside className={"min-h-0 flex-col " + (filtersOpen ? "hidden" : "flex")}>
          <BackButton />
          <div className="mt-[max(1.3rem,12px)] flex items-center justify-between">
            <h3 className="text-h3 font-medium text-ink">Posts</h3>
            <span className="flex items-center gap-1">
              <button type="button" onClick={() => openDialog("new")} className="flex items-center gap-1.5 text-small font-medium text-brand hover:opacity-70">
                <PlusIcon /> Add a post
              </button>
            </span>
          </div>
          {/* The opening's numbers in one quiet line. */}
          {posts.length > 0 && (
            <p className="mt-1 text-caption text-ink-3">
              {live.length} live · {todayAll} CVs today · {waiting} waiting
            </p>
          )}
          <ul className="mt-3 min-h-0 flex-1 space-y-3 overflow-y-auto [scrollbar-width:none]">
            {posts.length === 0 && (
              <li className="rounded-md border border-warn/30 bg-warn-soft px-[max(1.25rem,12px)] py-4">
                <p className="text-small font-medium text-warn">No post yet</p>
                <p className="mt-1 text-small text-ink-2">LinkedIn applications cannot reach this opening until it has a post with the title exactly as it reads on LinkedIn.</p>
                <button type="button" onClick={() => openDialog("new")} className={BTN + " mt-3 bg-brand text-white hover:bg-brand-strong"}>
                  <PlusIcon /> Add a post
                </button>
              </li>
            )}
            {/* Signed in, All posts also holds new CVs with no post, so it is there with one post too. */}
            {(posts.length > 1 || (!!job && posts.length > 0)) && (
              <li>
                <PostCard on={all} onClick={() => choose(ALL)} dot="bg-ink" title="All posts" sub="Every applicant, one pool" chip={`${waiting} new applicants`} chipClass="bg-info-soft text-info" />
              </li>
            )}
            {linkedinPosts.length > 0 && (
              <>
                <li className="px-1 pt-2 text-[11px] font-semibold uppercase tracking-wide text-ink-3">LinkedIn</li>
                {linkedinPosts.map(renderPostItem)}
              </>
            )}
            <li className="flex items-center justify-between px-1 pt-3">
              <span className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">Email &amp; Website Campaign</span>
              <button type="button" onClick={() => openDialog("new", "email_campaign")} className="text-caption font-medium text-brand hover:underline">
                + Add
              </button>
            </li>
            {showAutoWeb && (
              <li>
                <PostCard
                  on={webAuto}
                  onClick={() => choose(WEB_AUTO)}
                  dot="bg-brand-leaf"
                  title="Website & Email (career141.com)"
                  sub={`${WEBSITE_EMAIL} · Auto-tracked`}
                  chip={`${webCampaign.waiting} new applicants`}
                  chipClass="bg-info-soft text-info"
                  extra={
                    <span className={CAPTION + (webCampaign.today > 0 && webCampaign.today < 10 ? " text-danger" : " text-ink-3")}>
                      {webCampaign.today} today
                    </span>
                  }
                />
              </li>
            )}
            {emailPosts.map(renderPostItem)}
            {metaPosts.length > 0 && (
              <>
                <li className="px-1 pt-3 text-[11px] font-semibold uppercase tracking-wide text-ink-3">Meta Campaign</li>
                {metaPosts.map(renderPostItem)}
              </>
            )}
          </ul>
          {job && <SubjectTest openingId={job} />}
          {job && <Unmatched openingId={job} posts={allPosts.map((p) => ({ id: p.id, title: p.title }))} />}
        </aside>

        {/* The chosen post (or all posts). Its left border is the design's divider. */}
        <section ref={side} className={"mt-[max(0.7rem,0px)] md:mt-[3.1rem] flex min-h-0 flex-col gap-[max(1.25rem,12px)] short:overflow-y-auto short:[scrollbar-width:thin] max-md:mt-0 " + (filtersOpen ? "" : "border-l border-border pl-[max(1.875rem,14px)] max-md:border-l-0 max-md:pl-0")}>
          {gate && <WorkdayBlocked what="shortlist applicants" />}
          {post ? (
            <PostHeader
              post={post}
              live={live}
              canEdit={canEdit(post)}
              onStatus={(s) => setStatus(post, s)}
              onEdit={() => openDialog(post)}
              onDelete={() => remove(post)}
              onMove={(kind) => {
                setSelecting(false);
                setPicked([]);
                setMoving(kind);
              }}
            />
          ) : webAuto ? (
            <>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <span className={CHIP + " bg-violet-soft text-violet"}>Email / Web</span>
                <h3 className="text-h2 text-ink">Website &amp; Email Campaign</h3>
                <span className={CHIP + " bg-success-soft text-success"}>Auto-tracked</span>
              </div>
              <dl className="flex flex-wrap gap-3.5">
                <CopyDetail label="Apply mailbox" value={WEBSITE_EMAIL} />
                <CopyDetail label="Matched title" value={openingTitle || posts[0]?.title || "Opening title"} wide />
                <Detail label="Source" value="career141.com & Email Campaigns" />
              </dl>
            </>
          ) : (
            <div className="flex flex-wrap items-center gap-3">
              <h3 className="text-h2 text-ink">All posts</h3>
              <span className={CHIP + " bg-surface-2 text-ink-2"}>
                {live.length} live of {posts.length}
              </span>
            </div>
          )}

          <div role="tablist" className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <span className="text-h3 font-medium text-ink">Applicants</span>
            {TABS.map(([key, label]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                onClick={() => setTab(key)}
                className={"rounded-full px-[max(0.875rem,11px)] py-[max(0.375rem,5px)] text-small transition-colors " + (tab === key ? "bg-ink text-white" : "text-ink-2 hover:text-ink")}
              >
                {label} · {tabCount(key)}
              </button>
            ))}
          </div>

          {all && (
            <div className="flex flex-wrap items-center gap-2">
              {([["all", "All sources"], ["linkedin", "LinkedIn"], ["email", "Email / Web"], ["meta", "Meta"]] as const).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setPoolChannel(key)}
                  aria-pressed={poolChannel === key}
                  className={
                    "rounded-full border px-3 py-1 text-caption font-medium transition-colors " +
                    (poolChannel === key ? "border-ink bg-ink text-white" : "border-border bg-surface text-ink-2 hover:border-border-strong hover:text-ink")
                  }
                >
                  {label}
                </button>
              ))}
            </div>
          )}

          <div className="relative z-20 flex flex-wrap items-center gap-x-[max(0.9rem,8px)] gap-y-2">
            <label className={FIELD_PILL + " w-[max(16rem,160px)] text-ink-3 max-md:w-full has-[input:focus-visible]:ring-2 has-[input:focus-visible]:ring-brand/30"}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-[1.1em] shrink-0" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
              <input
                value={draft.q}
                onChange={(e) => setFilters({ q: e.target.value })}
                placeholder="Search by name, title or company"
                aria-label="Search the applicants"
                className="min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-3"
              />
            </label>
            <button
              ref={fBtn}
              type="button"
              onClick={() => setFiltersOpen(true)}
              aria-expanded={filtersOpen}
              className={(filtersOpen ? "hidden " : "") + FIELD_PILL + " flex items-center gap-2 text-ink-2 hover:border-border-strong hover:text-ink"}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-[1.1em]" aria-hidden="true">
                <path d="M4 6h16M7 12h10M10 18h4" />
              </svg>
              Filters
              {countOf(pf) > 0 && <span className="rounded-full bg-ink px-2 py-0.5 text-caption font-medium leading-none text-white">{countOf(pf)}</span>}
            </button>
            <span className="text-small text-ink-3">{shown.length} shown</span>
            {moving ? (
              <span className="ml-auto flex flex-wrap items-center gap-2">
                <span className="text-small text-ink-3">
                  {moving === "post" ? "Tick the CVs to move" : tab === "shortlisted" ? "Shortlisted people cannot be copied" : "Tick the CVs to copy"}
                </span>
                <button type="button" onClick={stopMoving} className="h-[max(2.6rem,34px)] rounded-full px-[max(1rem,12px)] text-small text-ink-2 hover:bg-surface-2 hover:text-ink">
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!toMove.length || !!gate}
                  title={gate || undefined}
                  onClick={() => setMoveOpen(true)}
                  className="h-[max(2.6rem,34px)] rounded-full bg-brand px-[max(1.2rem,13px)] text-small font-medium text-white hover:bg-brand-strong disabled:pointer-events-none disabled:opacity-50"
                >
                  {moving === "post" ? "Move" : "Copy"} · {toMove.length} selected
                </button>
              </span>
            ) : tab === "new" &&
              (selecting ? (
                <span className="ml-auto flex items-center gap-2">
                  {!done && (
                    <button
                      type="button"
                      onClick={() => {
                        setSelecting(false);
                        setPicked([]);
                      }}
                      className="h-[max(2.6rem,34px)] rounded-full px-[max(1rem,12px)] text-small text-ink-2 hover:bg-surface-2 hover:text-ink"
                    >
                      Cancel
                    </button>
                  )}
                  <button
                    type="button"
                    disabled={!pickable.length && !done}
                    onClick={() => !done && shortlistPicked()}
                    className={
                      "flex h-[max(2.6rem,34px)] items-center gap-2 rounded-full px-[max(1.2rem,13px)] text-small font-medium text-white transition-colors disabled:pointer-events-none disabled:opacity-50 " +
                      (done ? "bg-success" : "bg-brand hover:bg-brand-strong")
                    }
                  >
                    {done ? (
                      <>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.8" strokeLinecap="round" strokeLinejoin="round" className="size-[1.2em]" aria-hidden="true">
                          <path ref={tickPath} d="m5 12.5 4.5 4.5L19 7.5" />
                        </svg>
                        Shortlisted
                      </>
                    ) : (
                      `Shortlist · ${pickable.length} selected`
                    )}
                  </button>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setSelecting(true)}
                  className="ml-auto h-[max(2.6rem,34px)] rounded-full border border-border-strong bg-surface px-[max(1.2rem,13px)] text-small font-medium text-ink transition-colors hover:border-brand hover:bg-brand hover:text-white"
                >
                  Shortlist selected
                </button>
              ))}
          </div>

          <FilterChips chips={chips} />

          <div className="flex min-h-0 flex-1 gap-[max(1.25rem,12px)] short:flex-none max-md:flex-col">
          <ul className="min-h-0 min-w-0 flex-1 overflow-y-auto pb-2 [scrollbar-width:none] short:flex-none short:overflow-visible">
            {(fullKey === listKey ? shown : shown.slice(0, 8)).map(({ a, postId, postTitle }) => {
              // The same row as Database CVs: score, who, career, why (owner's Figma 1515:7533).
              // No dated history on the CV: the current job reads "Now", as on Database CVs.
              const career = a.career ?? [{ period: "Now", title: a.title, company: a.company }];
              const tickable = selecting || !!moving;
              const openCv = (from: HTMLElement) => {
                setCvFrom(from.closest<HTMLElement>("li, article") ?? from);
                setReading(a);
                setReadingOpen(true);
                setCvN((n) => n + 1);
              };
              return (
                <li key={postId + a.id} className="group relative border-b border-border last:border-0">
                  {tickable && (
                    <input
                      type="checkbox"
                      disabled={moving ? !movable(a, tab) : !free(a)}
                      checked={picked.includes(keyOf(postId, a))}
                      aria-label={`Select ${a.name}`}
                      onChange={() => setPicked((p) => (p.includes(keyOf(postId, a)) ? p.filter((k) => k !== keyOf(postId, a)) : [...p, keyOf(postId, a)]))}
                      className={"absolute left-1.5 " + ROW_CHECK + " z-10 size-[max(1.15rem,15px)] -translate-y-1/2 cursor-pointer accent-brand disabled:cursor-default disabled:opacity-30"}
                    />
                  )}
                  {/* The whole row opens the CV, as on Database CVs. The name button is the keyboard's way in;
                      the row's own links and buttons keep their jobs. */}
                  <div
                    data-press
                    onClick={(e) => !(e.target as HTMLElement).closest("a, button, input, [data-own]") && openCv(e.currentTarget)}
                    onPointerEnter={() => a.cv && warmPdf(a.cv)}
                    className={rowGrid(filtersOpen) + "w-full cursor-default rounded-lg " + ROW_PAD + " pl-11 pr-[max(16.5rem,170px)] text-left transition-colors group-hover:bg-canvas/60 max-md:pr-[max(11rem,120px)] " + (picked.includes(keyOf(postId, a)) ? "bg-canvas" : "")}
                  >
                    <span className={ROW_WHO}>
                      {a.fit > 0 ? (
                        <Ring score={a.fit} />
                      ) : (
                        <span title="Not scored yet" className="flex size-[max(3.25rem,40px)] shrink-0 items-center justify-center rounded-full bg-info-soft text-body font-medium text-info">{initials(a.name)}</span>
                      )}
                      <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="flex min-w-0 items-center gap-2">
                          {/* The name opens the CV, with Download in its corner. */}
                          <button
                            type="button"
                            onClick={(e) => openCv(e.currentTarget)}
                            title="Read the CV"
                            className="min-w-0 cursor-default truncate text-left text-h3 font-medium text-ink hover:text-brand"
                          >
                            {a.name}
                          </button>
                          {profileUrl(a.linkedin) ? (
                            <a href={profileUrl(a.linkedin)} target="_blank" rel="noreferrer" aria-label={`Open ${a.name}'s LinkedIn profile`} title="LinkedIn profile" className="shrink-0 rounded-xs transition-opacity hover:opacity-80">
                              <LinkedInIcon className="size-[max(1.35rem,18px)]" />
                            </a>
                          ) : (
                            // Another recruiter's claim refuses the link (ui/manage), so no pencil then.
                            !a.lockedBy && <AddLinkedIn name={a.name} onSave={(link) => saveLink(a, postId, link)} />
                          )}
                        </span>
                        <span className="truncate text-small text-ink-3">{a.yearsOnFile === false ? "" : `${a.years} years · `}{a.location}</span>
                        {all && (() => {
                          const badge = SOURCE_BADGE[channelOfRow({ a, postId })];
                          return <span className={"mt-1 self-start rounded-full px-2 py-0.5 text-caption font-medium " + badge.cls}>{badge.label}</span>;
                        })()}
                        {a.lockedBy && <span className="mt-1 self-start rounded-full bg-warn-soft px-2 py-0.5 text-caption font-medium text-warn">Shortlisted by {a.lockedBy}</span>}
                        {a.movedFrom && (
                          <span className="mt-1 self-start rounded-full bg-violet-soft px-2 py-0.5 text-caption text-violet">
                            {a.movedFrom.copied ? "Copied" : "Moved"} from {a.movedFrom.opening} · {a.movedFrom.post}
                          </span>
                        )}
                      </span>
                    </span>
                    <CareerColumns career={career} fit={factTicks(toPerson(a))} note={a.applied + (all ? ` · ${postTitle}` : "")} />
                  </div>
                  {/* Shown on hover, as on Database CVs; a touch screen keeps them in sight. */}
                  {tab === "new" && !a.lockedBy && !moving && (
                    <div className={ROW_ACT + " pointer-events-none absolute right-14 flex -translate-y-1/2 items-center gap-2 opacity-0 transition-opacity focus-within:pointer-events-auto focus-within:opacity-100 group-hover:pointer-events-auto group-hover:opacity-100 max-md:pointer-events-auto max-md:right-4 max-md:opacity-100 [@media(hover:none)]:pointer-events-auto [@media(hover:none)]:opacity-100"}>
                      <button
                        type="button"
                        disabled={!!gate}
                        onClick={() => {
                          setAsk({ a, postId });
                          setAskOpen(true);
                        }}
                        aria-label="Not a fit"
                        title="Not a fit"
                        className="flex size-[max(2.6rem,34px)] items-center justify-center rounded-full border border-border-strong bg-surface text-ink-2 hover:bg-surface-2 disabled:opacity-40"
                      >
                        <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.33" strokeLinecap="round" aria-hidden="true">
                          <path d="M12 4 4 12M4 4l8 8" />
                        </svg>
                      </button>
                      <button type="button" disabled={!!gate} onClick={() => send(a, postId, "shortlisted")} className="flex h-[max(2.6rem,34px)] items-center rounded-full bg-brand px-5 text-small font-medium text-white hover:bg-brand-strong disabled:opacity-40">
                        Shortlist
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
            {fullKey !== listKey && shown.length > 8 && (
              <li className="flex justify-center py-3">
                <button type="button" onClick={() => setFullKey(listKey)} className={GHOST}>
                  Show {shown.length - 8} more
                </button>
              </li>
            )}
            {shown.length === 0 && (
              <li className="pt-8 text-center text-small text-ink-3">
                {rows.length ? "No applicant matches these filters. " : "No applicants here."}
                {rows.length > 0 && (
                  <button type="button" onClick={clearAll} className="font-medium text-brand hover:underline">
                    Clear the filters
                  </button>
                )}
              </li>
            )}
          </ul>
          </div>
        </section>
      </div>
      </div>

      {filtersOpen && (
        <FiltersPanel
          applied={pf}
          base={NEWEST}
          rows={people}
          facts={facts}
          places={places}
          homeCountry={home}
          onLive={setPf}
          onAsk={(q) => setFilters({ q })}
          onClear={clearAll}
          onClose={closeFilters}
          onApply={(d) => {
            setPf(d);
            closeFilters();
          }}
        />
      )}

      {notice && <Toast key={notice.n} bold={notice.bold} rest={notice.rest} warn={notice.warn} />}
      {readingShown && reading && <CvPreview key={cvN} ref={cvBox} from={cvFrom} name={reading.name} title={reading.title} src={reading.cv} appId={job ? reading.id : undefined} openingId={job ?? undefined} onClose={() => setReadingOpen(false)} />}
      {dialogShown && editing && <PostDialog ref={dialog} post={editing === "new" ? null : editing} startChannel={dialogChannel} defaultTitle={openingTitle || posts[0]?.title || ""} others={allPosts.filter((p) => editing === "new" || p.id !== editing.id)} onClose={() => setDialogOpen(false)} onSave={savePost} onOpen={(id) => (setDialogOpen(false), choose(id))} />}
      {moveShown && moving && post && (
        <MoveDialog
          ref={moveBox}
          count={toMove.length}
          openingId={job}
          posts={moving === "post" ? live.filter((p) => p.id !== post.id) : undefined}
          onClose={() => setMoveOpen(false)}
          onMove={moveTicked}
        />
      )}
      {askShown && ask && (
        <MoveForm
          ref={askBox}
          ask={{ needs: "reason", name: ask.a.name, from: "New", to: rejected }}
          onCancel={() => setAskOpen(false)}
          onSave={(reason) => {
            setAskOpen(false);
            send(ask.a, ask.postId, "notfit", reason);
          }}
        />
      )}
    </div>
  );
}

/** One card in the Posts list (the design's card, with a status dot). */
function PostCard({ on, onClick, dot, title, sub, chip, chipClass, extra, referee }: { on: boolean; onClick: () => void; dot: string; title: string; sub: string; chip: string; chipClass: string; extra?: ReactNode; referee?: boolean }) {
  return (
    <button
      type="button"
      aria-current={on ? "true" : undefined}
      onClick={onClick}
      className={"flex w-full flex-col items-start gap-2 rounded-md border-[1.5px] px-[max(1.25rem,12px)] py-4 text-left transition-colors " + (on ? "border-brand bg-surface" : "border-transparent bg-canvas hover:bg-surface-2")}
    >
      <span className="flex items-center gap-2.5 text-body font-medium text-ink">
        <span aria-hidden="true" className={"size-2.5 shrink-0 rounded-full " + dot} />
        {title}
      </span>
      <span className="text-small text-ink-3">{sub}</span>
      <span className="flex flex-wrap items-center gap-2">
        <span className={CHIP + " " + chipClass}>{chip}</span>
        {referee && <span className={REFEREE_CHIP}>Referee opening</span>}
        {extra}
      </span>
    </button>
  );
}

/** The chosen post's header: name and status, the status button, Move CVs (with its
 *  rule), the ⋯ menu (Edit, Close, Delete), and the post's details below. */
function PostHeader({
  post,
  live,
  canEdit,
  onStatus,
  onEdit,
  onDelete,
  onMove,
}: {
  post: Post;
  live: Post[];
  canEdit: boolean;
  onStatus: (s: Status) => void;
  onEdit: () => void;
  onDelete: () => void;
  onMove: (kind: "post" | "opening") => void;
}) {
  const applicants = (["new", "shortlisted", "notfit"] as Tab[]).reduce((n, t) => n + count(post, t), 0);
  const targets = live.filter((p) => p.id !== post.id);
  // Within an opening CVs move from a post that has them into a live post (no paused
  // post asked for since Pause was removed). Another opening needs only the CVs.
  const noRights = canEdit ? "" : `Only ${post.owner} or a TA Lead can change this post`;
  const emptyWhy = noRights || (!applicants ? "This post has no CVs to move" : "");
  const postWhy = emptyWhy || (!targets.length ? "There is no live post to move them to" : "");
  const toLive = post.status !== "live";
  const JD_APPROVED = useJdApproved();
  // A LinkedIn post goes live only with its Recruiter link (11 Dec 2026, ui/posts NO_LINK).
  const noLink = post.channel === "linkedin" && !post.recruiterLink;
  const liveWhy = !toLive ? "" : !JD_APPROVED ? "The job description is not approved yet" : noLink ? "Paste the Recruiter link first (⋯ › Edit post)" : "";
  const statusWhy = noRights || liveWhy;
  const [sure, setSure] = useState(false);
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-3">
        {post.channel === "linkedin" ? (
          <LinkedInIcon className="size-[max(1.5rem,20px)]" />
        ) : (
          <span className={CHIP + " bg-violet-soft text-violet"}>{post.channel === "facebook" ? "Meta" : "Email"}</span>
        )}
        <h3 className="text-h2 text-ink">{post.title}</h3>
        <span className={CHIP + " " + STATUS_CHIP[post.status]}>{STATUS_LABEL[post.status]}</span>
        {post.referee && <span className={REFEREE_CHIP}>Referee opening</span>}
        <div className="flex gap-3 sm:ml-auto">
          {/* No Pause (meeting, 1 Dec 2026): only the way back to live. */}
          {toLive && (
            <button type="button" disabled={!!statusWhy} title={statusWhy || undefined} onClick={() => onStatus("live")} className={GHOST}>
              {post.status === "closed" ? "Reopen" : post.status === "draft" ? "Go live" : "Resume"}
            </button>
          )}
          <MoveTo why={emptyWhy} postWhy={postWhy} onMove={onMove} />
          {canEdit && <PostMenu post={post} reopenWhy={liveWhy} onEdit={onEdit} onClose={() => onStatus("closed")} onReopen={() => onStatus("live")} onDelete={onDelete} />}
        </div>
      </div>
      {noRights ? (
        <p className="-mt-1 text-small text-ink-3">{noRights}.</p>
      ) : (
        liveWhy && <p className="-mt-1 text-small text-warn">{liveWhy}, so this post cannot go live.</p>
      )}
      {/* A draft left behind after the JD was approved still collects applicants
          (11 Dec 2026): say so, and offer both ways out. */}
      {canEdit && post.status === "draft" && JD_APPROVED && (
        <p role="status" className="-mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-sm bg-warn-soft px-3 py-2 text-small text-warn">
          JD approved — set this post live, or delete it if it is a copy{applicants ? " (move its CVs to the live post first)" : ""}.
          <button type="button" disabled={!!liveWhy} title={liveWhy || undefined} onClick={() => onStatus("live")} className="font-medium underline disabled:no-underline disabled:opacity-50">
            Go live
          </button>
          <button type="button" onClick={() => (sure ? onDelete() : setSure(true))} onBlur={() => setSure(false)} className="font-medium underline">
            {sure ? "Press again to delete" : "Delete"}
          </button>
        </p>
      )}

      <dl className="flex flex-wrap gap-3.5">
        {post.channel === "linkedin" && <Detail label="Recruiter link" value={post.recruiterLink} link wide missing="No recruiter link · CVs may go to the wrong job" />}
        {post.channel === "linkedin" && <Detail label="Public link" value={post.publicLink} link wide missing="No public link · candidates get no link on WhatsApp" />}
        {post.channel === "email_campaign" && (
          <>
            <CopyDetail label="Apply mailbox" value={WEBSITE_EMAIL} />
            <CopyDetail label="Campaign code" value={post.code ?? ""} />
            <CopyDetail label="Email subject" value={campaignSubject(post)} wide />
          </>
        )}
        {post.channel === "facebook" && post.code && <CopyDetail label="Meta campaign code" value={post.code} />}
        <Detail label="Also known as" value={post.aliases.join(", ")} />
        <Detail label="City" value={[post.city, post.country].filter(Boolean).join(", ")} />
        <Detail label="Owner" value={post.owner} />
      </dl>
      {post.channel === "email_campaign" && post.status !== "live" && (
        <p role="status" className="-mt-1 rounded-sm bg-warn-soft px-3 py-2 text-small text-warn">
          Set this campaign post to <b>Live</b> before sending emails — campaign code matching only activates on Live posts.
        </p>
      )}
    </>
  );
}

function CopyDetail({ label, value, wide }: { label: string; value: string; wide?: boolean }) {
  const [copied, setCopied] = useState(false);
  if (!value) return null;
  const copy = () => {
    void navigator.clipboard?.writeText(value).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1600);
  };
  return (
    <div className={"flex flex-col justify-between gap-1.5 rounded-md bg-canvas px-[max(1.25rem,14px)] py-[max(0.75rem,9px)] " + (wide ? "min-w-[max(22rem,300px)] flex-[2.5]" : "min-w-[max(12rem,170px)] flex-1")}>
      <div className="flex items-center justify-between gap-2">
        <dt className={CAPTION + " whitespace-nowrap text-ink-3"}>{label}</dt>
        <button type="button" onClick={copy} className="shrink-0 rounded-full border border-border-strong bg-surface px-2.5 py-0.5 text-caption font-medium text-ink-2 transition-colors hover:border-brand hover:text-brand">
          {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <dd className="break-words text-small font-medium text-ink" title={value}>{value}</dd>
    </div>
  );
}

/** One detail chip; a missing link that matters shows as an amber warning instead. */
function Detail({ label, value, wide, missing, link }: { label: string; value: string; wide?: boolean; missing?: string; link?: boolean }) {
  if (!value && !missing) return null;
  return (
    <div
      className={
        "flex flex-col gap-1 rounded-md px-[max(1.25rem,14px)] py-[max(0.75rem,9px)] " +
        (value ? "bg-canvas " : "bg-warn-soft ") +
        (wide ? "min-w-[max(13rem,180px)] flex-[2]" : "min-w-[max(7rem,90px)] flex-1")
      }
    >
      <dt className={CAPTION + (value ? " text-ink-3" : " text-warn")}>{label}</dt>
      <dd className={"truncate text-small font-medium " + (value ? "text-ink" : "text-warn")}>{value && link ? (
          <a href={/^https?:\/\//i.test(value) ? value : "https://" + value} target="_blank" rel="noreferrer" className="hover:text-brand hover:underline">
            {value}
          </a>
        ) : (
          value || missing
        )}
      </dd>
    </div>
  );
}

/** A small menu that lifts open under its button (the app's lift): outside press or
 *  Escape closes it. */

const MENU = "absolute right-0 top-full z-30 mt-2 min-w-[max(14rem,180px)] rounded-md border border-border bg-surface p-1.5 shadow-float";
const ITEM = "flex w-full items-center gap-2.5 rounded-sm px-3 py-2 text-left text-small text-ink hover:bg-surface-2";

/** No profile on record: the LinkedIn mark, greyed, with a pencil. Press it and type the
 *  link in (ui/manage:addLinkedin, the same rules as Scoops). */
function AddLinkedIn({ name, onSave }: { name: string; onSave: (link: string) => Promise<boolean> }) {
  const { open, setOpen, root, panel, shown } = useLiftMenu();
  const [link, setLink] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <div ref={root} data-own className="relative shrink-0">
      <button type="button" aria-expanded={open} aria-label={`Add ${name}'s LinkedIn link`} title="Add LinkedIn link" onClick={() => setOpen((o) => !o)} className="flex items-center gap-1 rounded-full p-1 text-ink-3 hover:bg-surface-2 hover:text-ink">
        <LinkedInIcon className="size-[max(1.35rem,18px)] opacity-40 grayscale" />
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-[max(0.95rem,13px)]" aria-hidden="true">
          <path d="M4 20h4L19 9l-4-4L4 16v4ZM14 6l4 4" />
        </svg>
      </button>
      {shown && (
        <div ref={panel} className="absolute left-0 top-full z-30 mt-2 w-[max(20rem,260px)] rounded-md border border-border bg-surface p-2.5 shadow-float">
          <form
            className="flex items-center gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy || !link.trim()) return;
              setBusy(true);
              const ok = await onSave(link.trim());
              setBusy(false);
              if (ok) setOpen(false);
            }}
          >
            <input autoFocus value={link} onChange={(e) => setLink(e.target.value)} placeholder="linkedin.com/in/name" aria-label={`${name}'s LinkedIn link`} className="min-w-0 flex-1 rounded-full bg-surface-2 px-3 py-1.5 text-small text-ink outline-none placeholder:text-ink-3 focus:ring-2 focus:ring-brand/30" />
            <button type="submit" disabled={busy || !link.trim()} className="shrink-0 rounded-full bg-brand px-3.5 py-1.5 text-small font-medium text-white hover:bg-brand-strong disabled:opacity-40">
              Save
            </button>
          </form>
        </div>
      )}
    </div>
  );
}

/** Move to another post of this opening, or copy to another opening. Either one turns the
 *  tickboxes on to choose who goes. */
function MoveTo({ why, postWhy, onMove }: { why: string; postWhy: string; onMove: (kind: "post" | "opening") => void }) {
  const { open, setOpen, root, panel, shown } = useLiftMenu();
  return (
    <div ref={root} className="relative">
      <button type="button" disabled={!!why} title={why || undefined} aria-expanded={open} onClick={() => setOpen((o) => !o)} className={GHOST}>
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-[max(1rem,14px)]" aria-hidden="true">
          <path d="M17 3l4 4-4 4M21 7H8M7 21l-4-4 4-4M3 17h13" />
        </svg>
        Move / copy
      </button>
      {shown && (
        <div ref={panel} role="menu" className={MENU}>
          {([["post", "Move to another post", postWhy], ["opening", "Copy to another opening", ""]] as const).map(([kind, label, blocked]) => (
            <button
              key={kind}
              type="button"
              role="menuitem"
              disabled={!!blocked}
              onClick={() => {
                setOpen(false);
                onMove(kind);
              }}
              className={ITEM + " disabled:cursor-default disabled:text-ink-3 disabled:hover:bg-transparent"}
            >
              <span>
                {label}
                {blocked && <span className="block text-caption">{blocked}</span>}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** The post's ⋯ menu: Edit, Close, Delete (Delete asks once more). */
function PostMenu({ post, reopenWhy, onEdit, onClose, onReopen, onDelete }: { post: Post; reopenWhy: string; onEdit: () => void; onClose: () => void; onReopen: () => void; onDelete: () => void }) {
  const { open, setOpen, root, panel, shown } = useLiftMenu();
  const [sure, setSure] = useState(false);
  const pick = (fn: () => void) => () => {
    setOpen(false);
    fn();
  };
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-label="More for this post"
        aria-expanded={open}
        onClick={() => {
          setSure(false);
          setOpen((o) => !o);
        }}
        className="flex size-[max(2.6rem,36px)] items-center justify-center rounded-full border border-border-strong bg-surface text-ink hover:bg-surface-2"
      >
        <svg viewBox="0 0 24 24" fill="currentColor" className="size-[1.1em]" aria-hidden="true">
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      {shown && (
        <div ref={panel} role="menu" className={MENU}>
          <button type="button" role="menuitem" onClick={pick(onEdit)} className={ITEM}>
            <MenuIcon d="M4 20h4L19 9l-4-4L4 16v4ZM13.5 6.5l4 4" />
            Edit post
          </button>
          {post.status !== "closed" ? (
            <button type="button" role="menuitem" onClick={pick(onClose)} className={ITEM}>
              <MenuIcon d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18ZM9 9l6 6M15 9l-6 6" />
              Close post
            </button>
          ) : (
            <button type="button" role="menuitem" disabled={!!reopenWhy} title={reopenWhy || undefined} onClick={pick(onReopen)} className={ITEM + " disabled:cursor-default disabled:text-ink-3"}>
              <MenuIcon d="M4 12a8 8 0 1 0 2.5-5.8M4 4v4.5h4.5" />
              Reopen post
            </button>
          )}
          <button type="button" role="menuitem" onClick={sure ? pick(onDelete) : () => setSure(true)} className={ITEM.replace("text-ink hover:bg-surface-2", "text-danger hover:bg-danger-soft")}>
            <MenuIcon d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3" />
            {sure ? "Click again to delete · candidates stay on the opening" : "Delete post"}
          </button>
        </div>
      )}
    </div>
  );
}

/** "Test an application subject" (the old post manager's check, 11 Dec 2026): where an
 *  application email with this subject would be filed - the mail reader's own rule. */
function SubjectTest({ openingId }: { openingId: string }) {
  const [open, setOpen] = useState(false);
  const [mailbox, setMailbox] = useState<"linkedin" | "cv">("cv");
  const [text, setText] = useState("");
  const [asked, setAsked] = useState<{ subject: string; mailbox: "linkedin" | "cv" } | null>(null);
  const got = useDoorQuery(door.postSubject, asked ? { openingId, subject: asked.subject, mailbox: asked.mailbox } : "skip") as Answer<{ message: string; here: boolean }> | undefined;
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-3 text-caption font-medium text-brand hover:underline">
        Test an application subject
      </button>
    );
  return (
    <form
      className="mt-3 flex flex-col gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        setAsked({ subject: text.trim(), mailbox });
      }}
    >
      <div className="flex gap-1.5">
        {([["cv", `Website / Email (${WEBSITE_EMAIL} · cv@)`], ["linkedin", "LinkedIn"]] as const).map(([m, label]) => (
          <button
            key={m}
            type="button"
            onClick={() => {
              setMailbox(m);
              if (asked) setAsked({ ...asked, mailbox: m });
            }}
            className={"rounded-full border px-2.5 py-1 text-caption font-medium transition-colors " + (mailbox === m ? "border-ink bg-ink text-white" : "border-border bg-surface text-ink-2 hover:text-ink")}
          >
            {label}
          </button>
        ))}
      </div>
      <input value={text} onChange={(e) => setText(e.target.value)} placeholder={mailbox === "cv" ? "e.g. Application: Role [C141-XXXX]" : "Paste a LinkedIn email subject"} aria-label="Application email subject" className={FIELD} autoFocus />
      <div className="flex gap-2">
        <button type="submit" disabled={!text.trim()} className={BTN + " bg-ink text-white hover:bg-marker disabled:opacity-40"}>Test</button>
        <button type="button" onClick={() => { setOpen(false); setAsked(null); setText(""); }} className={GHOST}>Close</button>
      </div>
      {asked && (
        <p role="status" className={"text-caption " + (!got ? "text-ink-3" : got.ok ? (got.here ? "text-success" : "text-ink-2") : "text-danger")}>
          {!got ? "Checking…" : got.message}
        </p>
      )}
    </form>
  );
}

type UnmatchedRow = { candidateId: string; name: string | null; subject: string | null; source?: string; receivedAt: number; hasCv: boolean; postId: string | null };

/** Applicants of the last 14 days whose email matched no post but whose subject names
 *  this job (ui/posts:unmatched; 11 Dec 2026). Add = the old /intake "Place": into New
 *  CVs on the post, exactly as if the email had routed. */
function Unmatched({ openingId, posts }: { openingId: string; posts: { id: string; title: string }[] }) {
  const [open, setOpen] = useState(false);
  const [done, setDone] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState("");
  const got = useDoorQuery(door.postUnmatched, { openingId }) as Answer<{ rows: UnmatchedRow[] }> | undefined;
  const rows = got?.ok ? got.rows : [];
  if (!rows.length) return null;
  const add = async (r: UnmatchedRow, postId: string | null) => {
    setBusy(r.candidateId);
    const res = await candidateCall({ do: "placeUnmatched", candidateId: r.candidateId, openingId, target: postId ? `${openingId}:${postId}` : openingId });
    setBusy("");
    setDone((d) => ({ ...d, [r.candidateId]: res.message }));
  };
  return (
    <div className="mt-3">
      <button type="button" onClick={() => setOpen(!open)} className="text-caption font-medium text-warn hover:underline">
        {rows.length} {rows.length === 1 ? "applicant" : "applicants"} matched no post {open ? "▴" : "▾"}
      </button>
      {open && (
        <ul className="mt-2 max-h-[14rem] space-y-2 overflow-y-auto">
          {rows.map((r) => {
            const post = posts.find((p) => p.id === r.postId) ?? posts[0] ?? null;
            return (
              <li key={r.candidateId} className="rounded-sm border border-border bg-surface px-3 py-2">
                <p className="flex items-center gap-1.5 text-small font-medium text-ink">
                  <span className="truncate">{r.name ?? "Name not readable"}{r.hasCv ? "" : " · no CV"}</span>
                  {r.source && (() => {
                    const badge = SOURCE_BADGE[sourceKind(r.source)];
                    return <span className={"shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-medium " + badge.cls}>{badge.label}</span>;
                  })()}
                </p>
                <p className="truncate text-caption text-ink-3" title={r.subject ?? ""}>{r.subject ?? "No subject kept"}</p>
                {done[r.candidateId] ? (
                  <p role="status" className="mt-1 text-caption text-ink-2">{done[r.candidateId]}</p>
                ) : (
                  <button type="button" disabled={busy === r.candidateId} onClick={() => add(r, post?.id ?? null)} className={GHOST + " mt-1"}>
                    {busy === r.candidateId ? "Adding…" : `Add to ${post ? post.title : "this opening"}`}
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

/** Add a post (the design's popup, Figma 789:6080) and Edit post, one window: the
 *  title candidates see, where it is posted and whether it is live now (new posts),
 *  the two links, other names, city, country and the recruiter. */
function PostDialog({ ref: root, post, startChannel = "linkedin", defaultTitle = "", others, onClose, onSave, onOpen }: { ref: RefObject<HTMLDivElement | null>; post: Post | null; startChannel?: Channel; defaultTitle?: string; others: Post[]; onClose: () => void; onSave: (p: Post, isNew: boolean) => void; onOpen: (id: string) => void }) {
  const isNew = !post;
  const me = useMe();
  const JD_APPROVED = useJdApproved();
  const [title, setTitle] = useState(post?.title ?? defaultTitle);
  const [referee, setReferee] = useState(post?.referee ?? false);
  const [pickedChannel, setPickedChannel] = useState<Channel>(post?.channel ?? startChannel);
  const channel: Channel = post?.channel ?? pickedChannel;
  const sameChannel = others.filter((p) => p.channel === channel);
  const titles = sameChannel.map((p) => p.title.toLowerCase());
  const liveNow = JD_APPROVED;
  // The same job written a little differently (11 Dec 2026: one opening held "Assistant
  // Manager – Strategic Planning & Insights" three times, so its applicants split).
  // Checked within the same channel so an Email & Web post can share the opening's exact title.
  const twin = isNew && title.trim().length > 3 ? sameChannel.find((p) => nearTitle(p.title, title)) : undefined;
  useGSAP(
    () => {
      gsap.from("[data-veil]", { opacity: 0, duration: DUR.fast });
      gsap.from("[data-box]", { opacity: 0, y: 14, scale: 0.94, duration: DUR.base, ease: EASE.pop });
    },
    { scope: root },
  );
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [onClose]);

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const v = (k: string) => String(f.get(k) ?? "").trim();
    if (!title.trim()) return;
    // The TA System's checks, said by the browser on the field itself.
    const form = e.currentTarget;
    const check = (name: string, why: string) => (form.elements.namedItem(name) as HTMLInputElement | null)?.setCustomValidity(why);
    const isUrl = (s: string) => {
      try {
        return new URL(/^https?:\/\//i.test(s) ? s : "https://" + s).hostname.includes(".");
      } catch {
        return false;
      }
    };
    check("title", titles.includes(title.trim().toLowerCase()) ? "This opening already has a post with this title on this channel" : "");
    check(
      "recruiterLink",
      channel === "linkedin" && !v("recruiterLink")
        ? "Paste the Recruiter link first, so every applicant reaches this post"
        : v("recruiterLink") && !isUrl(v("recruiterLink"))
          ? "That is not a link"
          : "",
    );
    check("publicLink", v("publicLink") && !/^(https?:\/\/)?(www\.)?linkedin\.com\/jobs\/view\/\S+/i.test(v("publicLink")) ? "A public link looks like linkedin.com/jobs/view/…" : "");
    if (!form.reportValidity()) return;
    const base: Post = post ?? {
      id: `p${Date.now()}`, title: "", aliases: [], city: "", country: "", owner: me.first, channel, recruiterLink: "", publicLink: "",
      status: liveNow ? "live" : "draft", today: 0, more: ZERO(), applicants: NONE(),
      // A campaign post is found by its code (the TA System makes one when it is created).
      code: channel === "linkedin" ? undefined : "C141-" + Date.now().toString(36).slice(-4).toUpperCase(),
    };
    onSave(
      {
        ...base,
        title: title.trim(),
        recruiterLink: v("recruiterLink"),
        publicLink: v("publicLink"),
        referee,
        // A renamed post keeps its old title as a matching name, as the TA System
        // does: applications still arrive under the title people saw.
        aliases: [
          ...new Set([
            ...v("aliases").split(",").map((s) => s.trim()).filter(Boolean),
            ...(post && post.title && post.title !== title.trim() ? [post.title] : []),
          ]),
        ],
        city: v("city"),
        country: v("country"),
        owner: (me.lead && v("owner")) || base.owner,
      },
      isNew,
    );
  };

  const field = (name: string, label: string, value = "", placeholder = label) => (
    <label className="block">
      <span className={CAPTION + " mb-1 block pl-3 text-ink-3"}>{label}</span>
      <input name={name} defaultValue={value} onInput={(e) => e.currentTarget.setCustomValidity("")} placeholder={placeholder} aria-label={label} className={FIELD} />
    </label>
  );

  return createPortal(
    <div ref={root} className="fixed inset-0 z-[80] flex items-center justify-center">
      <div data-veil className="absolute inset-0 bg-surface/20 backdrop-blur-[6px]" onClick={onClose} />
      <div
        data-box
        role="dialog"
        aria-modal="true"
        aria-labelledby="post-title"
        className="relative max-h-[calc(100dvh-32px)] w-[max(32rem,340px)] max-w-[calc(100vw-32px)] overflow-y-auto rounded-lg bg-surface px-[max(2.25rem,22px)] pb-[max(2.25rem,22px)] pt-[max(2rem,20px)] shadow-float"
      >
        <h2 id="post-title" className="flex items-center gap-1.5 text-small font-medium text-brand">
          {isNew && <PlusIcon />}
          {isNew ? "Add a post" : "Edit post"}
        </h2>
        <form className="mt-[max(1.2rem,12px)] flex flex-col gap-3.5" onSubmit={submit}>
          {isNew && (
            <div className="flex flex-col gap-1.5">
              <span className={CAPTION + " pl-3 text-ink-3"}>Channel</span>
              <div className="grid grid-cols-3 gap-2">
                {([["linkedin", "LinkedIn"], ["email_campaign", "Email & Web"], ["facebook", "Meta"]] as const).map(([c, label]) => (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={channel === c}
                    onClick={() => setPickedChannel(c)}
                    className={
                      "whitespace-nowrap rounded-full border px-3 py-2 text-caption font-medium transition-colors " +
                      (channel === c ? "border-ink bg-ink text-white" : "border-border bg-surface-2 text-ink-2 hover:border-border-strong hover:text-ink")
                    }
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
          <label className="block">
            <span className={CAPTION + " mb-1 block pl-3 text-ink-3"}>Title candidates will see</span>
            <input autoFocus name="title" value={title} onChange={(e) => (e.target.setCustomValidity(""), setTitle(e.target.value))} placeholder="Job Name" aria-label="Job Name" className={FIELD} />
          </label>
          {twin && (
            <p role="status" className="-mt-1 flex flex-wrap items-center gap-x-2 rounded-sm bg-warn-soft px-3 py-2 text-caption text-warn">
              This opening already has &ldquo;{twin.title}&rdquo;{twin.owner ? ` by ${twin.owner}` : ""}. Edit that one instead?
              <button type="button" onClick={() => onOpen(twin.id)} className="font-medium underline">
                Open it
              </button>
            </p>
          )}
          {channel === "linkedin" ? (
            <>
              {field("recruiterLink", "Recruiter link · needed · files applications to this post", post?.recruiterLink, "linkedin.com/talent/hire/…")}
              {field("publicLink", "Public link · sent to candidates", post?.publicLink, "linkedin.com/jobs/view/…")}
            </>
          ) : (
            <p className="rounded-md bg-surface-2 px-3 py-2 text-caption text-ink-2">
              {isNew ? "A unique campaign code is generated when created." : `Code ${post?.code}.`}{" "}
              {channel === "facebook"
                ? "Put it in the ad's pre-filled WhatsApp message."
                : `Send applications to ${WEBSITE_EMAIL} with the code in the subject (e.g. Application: ${title.trim() || "Job Title"} [CODE]) so zero CVs are missed.`}
            </p>
          )}
          <label className="mt-1 flex cursor-pointer items-center gap-3 rounded-md bg-surface-2 px-3 py-2.5 text-body text-ink">
            <input type="checkbox" checked={referee} onChange={(e) => setReferee(e.target.checked)} className="peer sr-only" />
            <span
              aria-hidden="true"
              className={
                "relative h-7 w-12 shrink-0 rounded-full transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-brand peer-focus-visible:ring-offset-2 " +
                (referee ? "bg-brand" : "bg-border-strong")
              }
            >
              <span className={"absolute top-1 size-5 rounded-full bg-white transition-[left] " + (referee ? "left-6" : "left-1")} />
            </span>
            <span className="min-w-0">
              <span className={CAPTION + " block text-ink-3"}>Find referees too</span>
              <span className="text-small">{referee ? "On — also hunt referees from this post" : "Off — candidates only"}</span>
            </span>
          </label>
          {!isNew && (
            <>
              {field("aliases", "Also known as · old or boosted titles, comma between", post?.aliases.join(", "), "SAP Lead, S/4 Lead")}
              <div className="grid grid-cols-2 gap-3">
                {field("city", "City", post?.city, "Colombo")}
                {field("country", "Country", post?.country, "Sri Lanka")}
              </div>
              <label className="block">
                <span className={CAPTION + " mb-1 block pl-3 text-ink-3"}>Recruiter</span>
                <select name="owner" defaultValue={post?.owner ?? me.first} disabled={!me.lead} title={me.lead ? undefined : "Only a TA Lead can give a post to another TA"} className={FIELD + " cursor-pointer"}>
                  {TEAM.map((t) => (
                    <option key={t}>{t}</option>
                  ))}
                </select>
              </label>
            </>
          )}

          <div className="mt-1 flex justify-end gap-3">
            <button type="button" onClick={onClose} className={GHOST}>
              Cancel
            </button>
            <button type="submit" disabled={!title.trim()} className={BTN + " bg-brand text-white hover:bg-brand-strong disabled:opacity-40 disabled:hover:bg-brand"}>
              {isNew ? "Add post" : "Save post"}
            </button>
          </div>
        </form>
      </div>
    </div>,
    document.body,
  );
}

const PlusIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" className="size-[max(1rem,14px)]" aria-hidden="true">
    <path d="M12 5v14M5 12h14" />
  </svg>
);

const MenuIcon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" className="size-[1.1em] shrink-0" aria-hidden="true">
    <path d={d} />
  </svg>
);
