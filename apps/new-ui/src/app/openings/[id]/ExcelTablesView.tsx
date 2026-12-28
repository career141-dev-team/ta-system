"use client";

import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import dynamic from "next/dynamic";
import { DUR, EASE, gsap, useExit, useTabGlide } from "@/lib/gsap";
import { useWorkdayGate } from "@/lib/workday";
import { BackButton, LinkedInIcon } from "./PipelineBoard";
import FindCvButton from "./FindCvButton";
import PillMenu, { type MenuOption } from "./PillMenu";
import Toast from "./Toast";
import { sendToPipeline } from "./pipelineInbox";
import WorkdayBlocked from "./WorkdayBlocked";
import { GENDERS, NOTICES, educationChoices, factsMatch, inBand, locationChoices } from "./filters";
import { useFilters } from "@/lib/filters";
import { cvUrl, jobFromAddress, LIVE, useLive } from "@/lib/backend";
import { actionFor, addedBucket, askLink, CHANNELS, downloadExport, OUTCOMES, sendLink, sheetDate, sheetsOf, uploadHeadhunted, useLiveLinks, VIA_FROM, type LiveLinks, type LiveRow, type RefCall } from "./excelLive";
import { sameField, type Held } from "./excelRules";
import { ask } from "@/lib/ask";
import { useKept } from "@/lib/useKept";
import { classifyFeedback } from "./refereeLive";
import { useLiftMenu } from "./liftMenu";
import { useOpeningView } from "./view";
import { useMe } from "@/lib/role";

const CvPreview = dynamic(() => import("./CvPreview"), { ssr: false });
const FADE = { opacity: 0 };
import type { Profile } from "@/lib/linkedinProfile";
import { useSignedHeaders } from "@/lib/backend";

// Headhunting > Excel Tables: the LinkedIn people a TA is working, sheet by sheet
// (owner's design "Excel Tables", 13 Nov 2026). The rules are the old TA System's
// (excel-tables skill, flows 2-9):
// - each TA numbers their own L-sheets; "+ L-sheet" takes the lowest free number;
//   a sheet is renamed in place (blank brings the date back) and a delete is soft -
//   its rows go to "Not in a sheet" with an Undo;
// - one link or up to 100 pasted Excel rows (the phone and the rest of a row come
//   with it); a person already in YOUR table is not added twice;
// - Not interested needs a reason; an eye-marked person needs their CV before the
//   pipeline; the bulk bar never changes eye-marks;
// - another TA's row is theirs to work.
// Signed in, the rows and sheets are real (D8a, excelLive.ts); signed out, the sample.

type Interest = "approach" | "yes" | "no";
const VIA = ["mutual", "reception", "profile", "internal db", "other"] as const;
type Via = (typeof VIA)[number];
type Row = {
  id: string;
  sheet: number | null;
  name: string;
  title: string;
  company: string;
  url: string;
  phone?: string;
  email?: string;
  via?: Via;
  interest: Interest;
  why?: string;
  eye: boolean;
  hasCv: boolean;
  /** Signed in: the linked candidate's own CV file. */
  cv?: string;
  addOn: boolean;
  pipeline?: string;
  addedBy: string;
  added: "today" | "yesterday" | "week" | "older";
  location?: string;
  notes: string[];
  matches?: { name: string; detail: string; candidateId?: string; held?: Held | null }[];
  /** Read from LinkedIn by "Extract with AI". */
  profile?: Profile;
  /** Another TA shortlisted this person first: nothing to send to the pipeline. */
  shortlistedBy?: string;
  /** When it was added (signed in), for the day filter and the work-by-person cards. */
  at?: number;
  /** The stored outcome, the approach log and lead notes (old row, 2 Dec 2026). */
  outcome?: string;
  log?: { at: number; channel: string; note: string; by?: string }[];
  leadNotes?: { id: string; note: string; byRole: string; by?: string; mine: boolean }[];
  /** Referee calls for this person (2 Dec 2026): each is a Profile Feedback row in the End of day. */
  calls?: RefCall[];
  /** TA Support reading another TA's row: nothing on it may be changed. */
  readOnly?: boolean;
  /** The linked person's gender, degree/school, home town and notice, for the shared filters. */
  gender?: string | null;
  qualification?: string | null;
  education?: string | null;
  home?: string | null;
  noticeDays?: number | null;
};
// own: false = a sheet only another TA's rows sit on (live) - not this person's to rename or delete.
type Sheet = { n: number; date: string; name?: string; own?: boolean };

const ME = "me";
const LOCATIONS = ["Colombo office", "Horana plant"];
const PASTE_MAX = 100;

const r = (
  id: string,
  sheet: number,
  name: string,
  title: string,
  company: string,
  more: Partial<Row> = {},
): Row => ({
  id,
  sheet,
  name,
  title,
  company,
  url: `https://www.linkedin.com/in/${name.toLowerCase().replace(/\s+/g, "-")}`,
  interest: "approach",
  eye: false,
  hasCv: false,
  addOn: false,
  addedBy: ME,
  added: "today",
  notes: [],
  ...more,
});

const filler = (sheet: number, count: number, added: Row["added"]) =>
  Array.from({ length: count }, (_, i) =>
    r(
      `l${sheet}-${i}`,
      sheet,
      `Profile ${sheet}.${i + 1}`,
      ["SAP Consultant", "ERP Analyst", "IT Manager"][i % 3],
      ["Rocell", "Macksons", "Swisstek", "Lanka Walltiles"][i % 4],
      {
        added,
        interest: (["approach", "yes", "no"] as const)[i % 3],
        why: i % 3 === 2 ? "not looking now" : undefined,
        phone: i % 2 ? `07${i} 555 01${String(i).padStart(2, "0")}` : undefined,
        via: i % 2 ? "profile" : undefined,
      },
    ),
  );

const START: Row[] = [
  ...filler(1, 18, "week"),
  ...filler(2, 22, "yesterday"),
  r("a1", 3, "Ruwan Gunawardena", "Head of SAP", "Lanka Tiles", {
    phone: "077 551 2093",
    via: "mutual",
    email: "ruwan.g@lankatiles.lk",
    interest: "yes",
    eye: true,
    matches: [
      {
        name: "Ruwan Gunawardena",
        detail: "Head of SAP · Lanka Tiles · CV from 2024",
      },
    ],
  }),
  r("a2", 3, "Shalini Perera", "ERP Programme Manager", "Rocell", {
    phone: "071 903 4410",
    via: "reception",
    email: "shalini.p@rocell.lk",
    notes: ["Call back on Thursday after 3 PM"],
    interest: "yes",
  }),
  r("a3", 3, "Dilan Fonseka", "SAP Delivery Manager", "Dipped Products", { email: "dilan.f@dippedproducts.lk" }),
  r("a4", 3, "Hasini Wickrama", "Transformation Lead", "Royal Ceramics", {
    phone: "076 220 1187",
    via: "profile",
    email: "hasini.w@royalceramics.lk",
    interest: "no",
    why: "happy where he is",
  }),
  r("a5", 3, "Sameera Dias", "SAP Lead", "Hayleys Fibre", { eye: true }),
  r("a6", 3, "Arjuna Silva", "Digital Transformation Lead", "Ansell Lanka", {
    phone: "070 118 3321",
    via: "internal db",
    interest: "yes",
  }),
  r("a7", 3, "Kasun Jayawardena", "SAP Basis Lead", "Swisstek", {
    addOn: true,
  }),
  r("a8", 3, "Nadeesha Fernando", "ERP Lead", "Macksons", {
    interest: "no",
    why: "salary too low",
  }),
  r("a9", 3, "Chamara Rajapaksha", "SAP Programme Lead", "Hayleys Fibre", {
    interest: "yes",
    shortlistedBy: "Hasini",
  }),
  // Another TA's rows on this job: theirs to work, seen under "Added by: everyone".
  r("h1", 3, "Tharindu Perera", "S/4HANA Architect", "Lanka Walltiles", {
    addedBy: "Hasini",
    interest: "yes",
  }),
  r("h2", 3, "Ishara Gamage", "Head of IT", "Lanka Tiles", {
    addedBy: "Hasini",
  }),
];
const SHEETS: Sheet[] = [
  { n: 1, date: "Mon 11" },
  { n: 2, date: "Tue 12" },
  { n: 3, date: "Today" },
];

const INTEREST_TABS: { key: Interest | "all"; label: string }[] = [
  { key: "all", label: "All" },
  { key: "approach", label: "To approach" },
  { key: "yes", label: "Interested" },
  { key: "no", label: "Not interested" },
];
const BY: MenuOption[] = [
  { value: ME, label: "me" },
  { value: "all", label: "everyone" },
];
const ADDED: MenuOption[] = [
  { value: "today", label: "today" },
  { value: "yesterday", label: "yesterday" },
  { value: "week", label: "this week" },
  { value: "any", label: "any time" },
  { value: "day", label: "on a day…" },
];
/** The Colombo day of a time, "2026-12-02". */
const colomboDay = (t: number) => new Date(t + 5.5 * 3600_000).toISOString().slice(0, 10);
/** Rows shown at a time, as the old table's pages (PAGE_SIZE 25). */
const PAGE = 25;

const LI = /linkedin\.com\/in\/([\w%-]+)/i;
const cap = (w: string) => w.charAt(0).toUpperCase() + w.slice(1);
/** A name guessed from the profile address ("check them", as the old system says). */
const nameFrom = (slug: string) =>
  decodeURIComponent(slug)
    .replace(/-[0-9a-f]{5,}$/i, "")
    .split("-")
    .filter((w) => w && !/^\d+$/.test(w))
    .map(cap)
    .join(" ") || "Name to check";

/** A row from the TA System, in this screen's shape. */
function liveRow(l: LiveRow, where: Map<string, string>): Row {
  const slug = l.url.match(LI)?.[1] ?? "";
  return {
    id: l.id,
    sheet: l.sheet,
    name: l.name || nameFrom(slug),
    title: l.title ?? "",
    company: l.company ?? "",
    url: l.url,
    phone: l.phone ?? undefined,
    via: (VIA_FROM[l.phoneSource ?? ""] as Via | undefined) ?? undefined,
    interest: l.interest,
    why: l.why ?? undefined,
    eye: l.eye,
    hasCv: l.hasCv,
    cv: l.cvId ? cvUrl({ candidate: l.cvId }) : undefined,
    addOn: l.addOn,
    pipeline: l.pipeline ?? undefined,
    addedBy: l.mine ? ME : l.addedBy,
    added: addedBucket(l.createdAt),
    location: l.workLocationId ? where.get(l.workLocationId) : undefined,
    notes: l.notes.map((n) => n.note),
    matches: l.cvMatch ? [{ name: l.cvMatch.name, detail: l.cvMatch.reasons.join(" · "), candidateId: l.cvMatch.candidateId, held: l.cvMatch.held }] : undefined,
    shortlistedBy: l.shortlistedBy ?? undefined,
    gender: l.gender,
    qualification: l.qualification,
    education: l.education,
    home: l.home,
    noticeDays: l.noticeDays,
    at: l.createdAt,
    outcome: l.outcome,
    log: l.log,
    leadNotes: l.leadNotes,
    calls: l.calls ?? [],
    readOnly: l.readOnly,
    profile: l.profile ? { ...l.profile } : undefined,
  };
}
const keyOf = (url: string) => (url.match(LI)?.[1] ?? url).toLowerCase();
const digits = (s: string) => s.replace(/[\s\-().+]/g, "");

// Redesigned 17 Nov 2026 on DESIGN.md (owner: "this section feels like it has a
// completely different design style"): one row of sheets, one toolbar, a quiet table.
const BTN =
  "flex h-[34px] items-center whitespace-nowrap rounded-full px-[18px] text-[12.5px] font-medium transition-colors max-md:px-4";
/** The small pills at the foot of a person's card. */
const ROW_BTN =
  "flex h-[27px] shrink-0 items-center whitespace-nowrap rounded-full px-[9px] text-[11.5px] font-medium transition-colors disabled:opacity-40";
const OUTLINE = ROW_BTN + " border border-border bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink aria-expanded:bg-surface-2";
const YES = ROW_BTN + " border border-success/30 bg-surface text-success hover:bg-success-soft";
/** A sheet or interest tab inside its grey track. */
const TAB =
  "relative flex h-full shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-[max(0.9rem,10px)] text-small transition-colors";
const LIFT =
  "absolute z-40 rounded-md border border-border bg-surface p-[max(0.9rem,10px)] shadow-float";
/** Rows near the bottom of a long list open their panels upwards. */
const place = (up?: boolean) => (up ? " bottom-full mb-2" : " top-full mt-2");
const tabTone = (on: boolean) =>
  on ? "bg-surface text-ink shadow-card" : "text-ink-2 hover:text-ink";
const FILTER_PILL =
  "flex h-[30px] w-full items-center gap-2 whitespace-nowrap rounded-full border border-border bg-surface px-[12px] text-[12px] text-ink-2";
const INPUT =
  "w-full rounded-sm border border-border-strong bg-surface px-2.5 py-1.5 text-small outline-none focus:border-brand";

export default function ExcelTablesView() {
  const signed = useSignedHeaders();
  const gate = useWorkdayGate();
  const me = useMe();
  // Signed in on a real opening: the old table's rows and this person's sheets.
  const live = useLive();
  const [job] = useState(jobFromAddress);
  const signedIn = live && !!job;
  const [rows, setRows] = useState<Row[]>(() => (LIVE && jobFromAddress() ? [] : START));
  const [sheets, setSheets] = useState<Sheet[]>(() => (LIVE && jobFromAddress() ? [] : SHEETS));
  // The work location shown (old table's tabs) and whose L-sheets (a lead's pick under Added by).
  const [loc, setLoc] = useState("");
  const [owner, setOwner] = useState("");
  const { data: liveData, error: liveError, reload } = useLiveLinks(job, signedIn, { location: loc, by: owner });
  const [todayKey] = useState(() => colomboDay(Date.now()));
  const [day, setDay] = useState(todayKey);
  const [page, setPage] = useState(1);
  const liveById = useMemo(() => new Map((liveData?.rows ?? []).map((l) => [l.id, l])), [liveData]);
  // "all" shows every sheet at once.
  const [sheet, setSheet] = useState<number | null | "all">(3);
  // Interest tab, eye-marked / add-on ticks, search, who and when are kept per
  // opening for the visit; Reset puts them back (src/lib/filters.ts).
  const { f: kept, set: setKept, reset: resetFilters, active: nFilters } = useFilters(
    "excel2:" + (typeof window === "undefined" ? "" : (jobFromAddress() ?? "demo")),
    // Every sheet, everyone's rows (that this person may see), any time - old AURA's
    // own start (lib/linkViews: by "", day ""). "me" + "today" hid every row added
    // before today, so jobs with 95 LinkedIn rows showed an empty table (20 Nov).
    { interest: "all" as string, eyeOnly: false as boolean, addOnsOnly: false as boolean, q: "", by: "all" as string, added: "any", gender: "", education: "", home: "", notice: "" },
  );
  const { eyeOnly, addOnsOnly, q, by, added, gender, education, home, notice: noticeBand } = kept;
  const interest = kept.interest as Interest | "all";
  const setInterest = (v: Interest | "all") => setKept({ interest: v });
  const setEyeOnly = (v: boolean | ((x: boolean) => boolean)) => setKept({ eyeOnly: typeof v === "function" ? v(eyeOnly) : v });
  const setAddOnsOnly = (v: boolean | ((x: boolean) => boolean)) => setKept({ addOnsOnly: typeof v === "function" ? v(addOnsOnly) : v });
  const setQ = (v: string) => setKept({ q: v });
  const setBy = (v: string) => {
    setKept({ by: v });
    // A sheet is one person's: picking a person shows their L-sheets (old table, 22 Oct).
    setOwner(liveData?.people?.find((p) => p.name === v)?.id ?? "");
  };
  const setAdded = (v: string) => setKept({ added: v });
  const [ticked, setTicked] = useState<string[]>([]);
  const [undo, setUndo] = useState<{ sheet: Sheet; ids: string[] } | null>(
    null,
  );
  const [notice, setNotice] = useState<{
    bold?: string;
    rest: string;
    warn?: boolean;
    n: number;
  } | null>(null);
  const say = (rest: string, bold?: string, warn?: boolean) =>
    setNotice((n) => ({ bold, rest, warn, n: (n?.n ?? 0) + 1 }));

  // Each new read replaces the table (React's pattern for state that follows a value).
  const [seenLive, setSeenLive] = useState<LiveLinks | null>(null);
  if (liveData && liveData !== seenLive) {
    const first = !seenLive;
    setSeenLive(liveData);
    const where = new Map(liveData.locations.map((l) => [l.id, l.name]));
    setRows(liveData.rows.map((l) => liveRow(l, where)));
    setSheets(sheetsOf(liveData.sheets, liveData.rows).map((x) => ({ n: x.n, date: sheetDate(x.at), name: x.name ?? undefined, own: x.own })));
    setUndo(liveData.undo ? { sheet: { n: liveData.undo.n, date: "", name: liveData.undo.name ?? undefined }, ids: [] } : null);
    if (first) setSheet("all");
  }
  const [seenError, setSeenError] = useState<string | null>(null);
  if (liveError !== seenError) {
    setSeenError(liveError);
    if (liveError) say(liveError, undefined, true);
  }
  // One old-table action; its sentence is said, then the table is read again.
  const send = async (body: Record<string, unknown>, mayAsk = true) => {
    let res = await sendLink(body);
    // Already on this job at another location: asked first, then sent again.
    if (mayAsk && res.confirm && (await ask("This candidate is already on this job", res.confirm.question, `Move to ${res.confirm.to}`))) res = await sendLink({ ...body, move: res.confirm.move });
    say(res.message, undefined, !res.ok);
    void reload();
    return res.ok;
  };

  // Signed in, the TA System decides: a TA works their own rows and the ones a lead put in;
  // TA Support only reads other TAs' rows (old table's authorize + readOnly, 2 Dec 2026).
  const mine = (x: Row) => (signedIn ? !x.readOnly : x.addedBy === ME);
  const locations = liveData?.locations ?? [];
  const locName = (id: string) => locations.find((l) => l.id === id)?.name ?? "";
  // Where an added profile goes: the tab shown, or the only location the job has.
  const addLoc = loc || (locations.length === 1 ? locations[0].id : "");
  const edit = (id: string, patch: Partial<Row>) => {
    const lr = signedIn ? liveById.get(id) : undefined;
    if (lr && job) {
      // "Same person" on a match the TA System found: the old CV-match answer.
      if (patch.hasCv) {
        // A match the TA System found is confirmed here; one picked through Find CV is
        // already saved by its own choose (below), so the row only shows it.
        if (lr.cvMatch) void send({ do: "cvMatch", openingId: job, entryId: id, decision: "same" });
      } else {
        const body = actionFor(lr, patch as Record<string, unknown>, job, rows.find((x) => x.id === id)?.notes.length ?? 0, liveData?.locations ?? []);
        if (body) void send(body);
      }
    }
    setRows((all) => all.map((x) => (x.id === id ? { ...x, ...patch } : x)));
  };

  // Every filter but the interest tab, so each tab's count is what pressing it shows.
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const base = rows.filter(
    (x) =>
      (sheet === "all" || x.sheet === sheet) &&
      (by === "all" || x.addedBy === by) &&
      (added === "any" ||
        (added === "day" ? !!x.at && colomboDay(x.at) === day : x.added === added) ||
        (added === "week" && (x.added === "today" || x.added === "yesterday"))) &&
      (!eyeOnly || x.eye) &&
      (!addOnsOnly || x.addOn) &&
      // A row with no linked person has nothing on file and passes (26 Nov).
      factsMatch({ ...x, location: x.home }, { gender, education, location: home }) &&
      inBand(x.noticeDays, noticeBand) &&
      words.every((w) =>
        `${x.name} ${x.title} ${x.company} ${x.phone ?? ""}`
          .toLowerCase()
          .includes(w),
      ),
  );
  const shown = base.filter(
    (x) => interest === "all" || x.interest === interest,
  );
  const inSheet = rows.filter(
    (x) =>
      (sheet === "all" || x.sheet === sheet) &&
      (by === "all" || x.addedBy === by),
  ).length;
  // What pressing the chip shows (sheet + who added it). It counted only this
  // person's own rows, so a lead's chips read 0 over a TA's 51 rows (20 Nov).
  const byWho = (x: Row) => by === "all" || x.addedBy === by;
  const sheetCount = (n: number | null) =>
    rows.filter((x) => x.sheet === n && byWho(x)).length;
  const loose = sheetCount(null);

  // ---- Sheets ----
  const addSheet = () => {
    if (signedIn && job) return void send({ do: "addSheet", openingId: job });
    // The lowest number no live sheet uses, as the old system does.
    let n = 1;
    while (sheets.some((s) => s.n === n)) n++;
    setSheets((s) => [...s, { n, date: "Today" }].sort((a, b) => a.n - b.n));
    setSheet(n);
    setAdded("any");
    say(`L${n} started - new people you add go here`);
  };
  const renameSheet = (n: number, name: string) =>
    signedIn && job ? void send({ do: "renameSheet", openingId: job, level: String(n), name: name.trim().slice(0, 40) }) : setSheets((all) =>
      all.map((s) =>
        s.n === n ? { ...s, name: name.trim().slice(0, 40) || undefined } : s,
      ),
    );
  const deleteSheet = (s: Sheet) => {
    if (signedIn && job) {
      if (sheet === s.n) setSheet("all");
      return void send({ do: "deleteSheet", openingId: job, level: String(s.n) });
    }
    const ids = rows.filter((x) => x.sheet === s.n && mine(x)).map((x) => x.id);
    setRows((all) =>
      all.map((x) => (ids.includes(x.id) ? { ...x, sheet: null } : x)),
    );
    setSheets((all) => all.filter((y) => y.n !== s.n));
    setUndo({ sheet: s, ids });
    if (sheet === s.n) setSheet(sheets.find((y) => y.n !== s.n)?.n ?? null);
  };
  const restoreSheet = () => {
    if (!undo) return;
    if (signedIn && job) {
      setSheet(undo.sheet.n);
      return void send({ do: "restoreSheet", openingId: job, level: String(undo.sheet.n) });
    }
    setSheets((all) => [...all, undo.sheet].sort((a, b) => a.n - b.n));
    setRows((all) =>
      all.map((x) =>
        undo.ids.includes(x.id) ? { ...x, sheet: undo.sheet.n } : x,
      ),
    );
    setSheet(undo.sheet.n);
    setUndo(null);
  };
  // The old system keeps the Undo for ten minutes.
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => setUndo(null), 10 * 60 * 1000);
    return () => clearTimeout(t);
  }, [undo]);

  // ---- Adding people ----
  const addFromPaste = (text: string, p?: Profile, leadNote = "") => {
    if (gate) return false;
    if (signedIn && job) {
      if (locations.length > 1 && !addLoc) {
        say("Pick a work location above first - every profile belongs to one.", undefined, true);
        return false;
      }
      // The old table's own add: one link (read from LinkedIn when asked), or pasted
      // Excel rows; it picks the sheet, skips people already there and says so.
      const lines = text.split(/\r?\n/).filter((l) => l.trim());
      // Rows the server will add = rows with a LinkedIn link; a header line or blank cells do not count (QA 9 Dec).
      const linked = lines.filter((l) => /linkedin\.com\//i.test(l)).length;
      const level = typeof sheet === "number" ? String(sheet) : "";
      if (linked > PASTE_MAX) {
        say(`That is ${linked} rows. Paste up to ${PASTE_MAX} at a time.`, undefined, true);
        return false;
      }
      const one = lines.length === 1 && !text.includes("\t");
      if (one && !LI.test(text)) {
        say("That is not a LinkedIn profile link. It should look like linkedin.com/in/their-name.", undefined, true);
        return false;
      }
      // The old add also looks for their CV and takes ~9 s live (20 Nov): say it
      // is working at once, so the cleared box does not read as "nothing happened".
      say(one ? (p ? "Reading the profile and adding it…" : "Adding the profile…") : `Adding ${linked} rows…`);
      const where = addLoc ? { workLocationId: addLoc } : {};
      void send(
        one
          ? { do: p ? "extract" : "add", openingId: job, url: text.trim(), level, ...where, ...(!p && leadNote.trim() ? { note: leadNote.trim() } : {}) }
          : { do: "paste", openingId: job, rows: text, level, ...where },
      );
      return true;
    }
    // Not in a sheet or All: the link goes to your latest L-sheet, or starts L1.
    let target = typeof sheet === "number" ? sheet : (sheets.at(-1)?.n ?? 0);
    if (!target) {
      target = 1;
      setSheets([{ n: 1, date: "Today" }]);
    }
    const lines = text.split(/\r?\n/).filter((l) => l.trim());
    const many = lines.length > 1 || text.includes("\t");
    if (many && lines.length > PASTE_MAX) {
      say(
        `That is ${lines.length} rows. Paste up to ${PASTE_MAX} at a time.`,
        undefined,
        true,
      );
      return false;
    }
    const held = new Map(rows.filter(mine).map((x) => [keyOf(x.url), x]));
    const fresh: Row[] = [];
    let there = 0;
    let noLink = 0;
    for (const line of lines) {
      const cells = line.split("\t").map((c) => c.trim());
      const cell = cells.find((c) => LI.test(c));
      const slug = cell?.match(LI)?.[1];
      if (!cell || !slug) {
        noLink++;
        continue;
      }
      if (held.has(slug.toLowerCase())) {
        there++;
        if (!many)
          say(
            ` is already in your table`,
            held.get(slug.toLowerCase())!.name,
            true,
          );
        continue;
      }
      const phone = cells.find((c) => /^\d{9,15}$/.test(digits(c)));
      const rest = cells.filter(
        (c) => c !== cell && c !== phone && !/^\d{1,4}$/.test(c),
      );
      const row = r(
        `n${Date.now()}${fresh.length}`,
        target,
        p?.name || nameFrom(slug),
        p?.title ?? "",
        p?.company ?? "",
        {
          profile: p,
          url: `https://www.linkedin.com/in/${slug}`,
          phone,
          via: phone ? "other" : undefined,
          notes: rest.length ? [rest.join(" · ").slice(0, 1000)] : [],
        },
      );
      held.set(slug.toLowerCase(), row);
      fresh.push(row);
    }
    if (!many && noLink) {
      say(
        "That is not a LinkedIn profile link. It should look like linkedin.com/in/their-name.",
        undefined,
        true,
      );
      return false;
    }
    if (many && fresh.length === 0 && there === 0) {
      say("No LinkedIn profile links in what was pasted.", undefined, true);
      return false;
    }
    if (fresh.length) {
      setRows((all) => [...fresh, ...all]);
      setInterest("all");
      if (sheet !== "all") setSheet(target);
      if (added !== "any" && added !== "today") setAdded("today");
    }
    if (many)
      say(
        `Added ${fresh.length}` +
          (there ? `, ${there} already there` : "") +
          (noLink
            ? `, ${noLink} line${noLink === 1 ? "" : "s"} with no link`
            : "") +
          " - names are guessed from the links, check them",
      );
    else if (fresh.length)
      say(
        p
          ? ` added to L${target} - read from LinkedIn`
          : ` added to L${target} - name guessed from the link, check it`,
        fresh[0].name,
      );
    return fresh.length > 0 || there > 0;
  };

  // ---- Row actions ----
  const toPipeline = (x: Row, quiet = false, fromYes = false) => {
    if (x.shortlistedBy) {
      if (!quiet) say(` was shortlisted first by ${x.shortlistedBy}`, x.name, true);
      return false;
    }
    if (!x.hasCv && (x.matches?.length ?? 0) > 0) {
      if (!quiet) {
        say("Answer 'same person?' on the row first", undefined, true);
        document.querySelector(`[data-cv-match="${x.id}"]`)?.scrollIntoView({ behavior: "smooth", block: "center" });
      }
      return false;
    }
    if (x.eye && !x.hasCv) {
      if (!quiet)
        say(
          ": receive and link their CV before adding this eye-marked profile to the pipeline",
          x.name,
          true,
        );
      return false;
    }
    if (signedIn && job) {
      // Interested is the old table's Yes (it shortlists and claims them too).
      void send(fromYes ? { do: "interest", openingId: job, entryId: x.id, interest: "interested" } : { do: "toPipeline", openingId: job, entryId: x.id }, !quiet); // bulk never asks: one box per row
      return true;
    }
    edit(x.id, { pipeline: "TA Follow-up", interest: "yes", why: undefined });
    // They show on the Pipeline board, in TA Follow-Up (source: headhunted).
    sendToPipeline({ name: x.name, title: x.title, company: x.company, channel: "HH" });
    if (!quiet)
      say(
        fromYes
          ? " is interested - added to the pipeline, TA Follow-up"
          : " added to the pipeline - TA Follow-up",
        x.name,
      );
    return true;
  };
  const canGo = (x: Row) =>
    mine(x) &&
    !x.shortlistedBy &&
    x.interest === "yes" &&
    !x.pipeline &&
    !(x.eye && !x.hasCv);

  const tickedRows = rows.filter((x) => ticked.includes(x.id));
  const eligible = tickedRows.filter(canGo);

  // ---- What each row can do beyond the table's own buttons (old row, 2 Dec 2026) ----
  const rowLive = (x: Row): RowLive => ({
    call: (c) => {
      if (signedIn && job) return void send({ do: "call", openingId: job, entryId: x.id, callId: c.id ?? "", referral: c.referral, contactNumber: c.contactNumber, feedback: c.feedback, result: c.result ?? "" });
      setRows((all) =>
        all.map((y) => {
          if (y.id !== x.id) return y;
          const rest = (y.calls ?? []).filter((k) => k.id !== c.id);
          if (!c.feedback) return { ...y, calls: rest };
          const call: RefCall = { id: c.id ?? `c${Date.now()}`, referral: c.referral, contactNumber: c.contactNumber, feedback: c.feedback, result: c.result ?? classifyFeedback(c.feedback), date: "today", today: true, mine: true, by: "You" };
          return { ...y, calls: [call, ...rest] };
        }),
      );
      say(c.feedback ? " - referee call saved, it goes into today's End of day" : " - call taken off", x.name);
    },
    log: (channel, note) => {
      if (signedIn && job) return void send({ do: "log", openingId: job, entryId: x.id, channel, note });
      edit(x.id, { notes: [...x.notes, `Approached (${channel}): ${note}`] });
      say(" - approach logged", x.name);
    },
    leadNote: liveData?.canNote || (!signedIn && me.lead)
      ? (note) => {
          if (signedIn && job) return void send({ do: "leadNote", openingId: job, entryId: x.id, note });
          setRows((all) => all.map((y) => (y.id === x.id ? { ...y, leadNotes: [...(y.leadNotes ?? []), { id: `ln${Date.now()}`, note, byRole: "TA Lead", by: "You", mine: true }] } : y)));
          say(" - lead note added", x.name);
        }
      : undefined,
    removeLeadNote: (id) => {
      if (signedIn && job) return void send({ do: "removeLeadNote", openingId: job, entryId: x.id, noteId: id });
      setRows((all) => all.map((y) => (y.id === x.id ? { ...y, leadNotes: (y.leadNotes ?? []).filter((n) => n.id !== id) } : y)));
    },
    different: () => {
      if (signedIn && job) return void send({ do: "cvMatch", openingId: job, entryId: x.id, decision: "different" });
      edit(x.id, { matches: undefined });
      say(" - not the person we hold; the match is put aside", x.name);
    },
    refs: async () => {
      if (!signedIn || !job) return { ok: true, people: [{ id: "s1", name: "Ishara Gamage", line: "Head of IT · named as a referee on a CV", phone: "077 400 1122", kind: "referee" as const }, ...rows.filter((y) => y.id !== x.id && y.company && y.company === x.company).map((y) => ({ id: y.id, name: y.name, line: y.title, phone: y.phone ?? null, kind: "candidate" as const }))] };
      const got = await askLink<{ colleagues: { id: string; fullName: string; currentTitle: string; currentEmployer: string; phone: string | null; email: string | null; kind?: "candidate" | "referee" }[] }>(
        { do: "companyRefs", openingId: job, company: x.company, ...(liveById.get(x.id)?.cvId ? { candidateId: liveById.get(x.id)!.cvId } : {}) },
      );
      return got.ok
        ? {
            ok: true,
            // Referees named on CVs first: they are who the desk calls for a number.
            people: [...got.colleagues]
              .sort((a, b) => Number(b.kind === "referee") - Number(a.kind === "referee"))
              .map((c) => ({ id: c.id, name: c.fullName, line: [c.currentTitle, c.currentEmployer].filter(Boolean).join(" · "), phone: c.phone ?? c.email, kind: c.kind ?? "candidate" })),
          }
        : got;
    },
    find: signedIn && job
      ? {
          find: async () => {
            const res = await askLink<{ hits: { candidateId: string; fullName: string; currentTitle: string | null; currentEmployer: string | null; hasCv: boolean }[] }>({ do: "findCv", openingId: job, entryId: x.id });
            return res.ok
              ? { ok: true as const, hits: res.hits.map((h) => ({ id: h.candidateId, name: h.fullName, detail: [h.currentTitle, h.currentEmployer, h.hasCv ? "CV on file" : "no CV yet"].filter(Boolean).join(" · ") })) }
              : res;
          },
          choose: (id) => send({ do: "chooseCv", openingId: job, entryId: x.id, candidateId: id }),
        }
      : undefined,
  });

  // ---- Export: the old layout - Interested, then Pending, then Not interested ----
  const exportRows = () => {
    const order: Interest[] = ["yes", "approach", "no"];
    const label = {
      yes: "Interested",
      approach: "Pending",
      no: "Not interested",
    } as const;
    const lines = [["Candidate Name", "Links", "Status", "Notes"]];
    for (const k of order)
      for (const x of shown.filter((y) => y.interest === k))
        lines.push([
          x.name,
          x.url,
          label[k] + (x.why ? ` - ${x.why}` : ""),
          x.notes.at(-1) ?? "",
        ]);
    return lines;
  };
  const sheetName = sheets.find((s) => s.n === sheet);
  const tabsRow = useRef<HTMLDivElement>(null);
  useTabGlide(tabsRow, interest);

  return (
    <div className="relative flex min-h-0 flex-1 flex-col font-ui px-[max(2.5rem,14px)] pb-[max(1.4rem,12px)] pt-[max(1.4rem,14px)] max-md:pt-11 md:max-[1400px]:pt-[max(3.4rem,34px)]">
      {/* How many are here, which sheet, then capture and export (Figma 1705:5275). */}
      <div className="flex flex-wrap items-center gap-x-[max(1.5rem,12px)] gap-y-2">
        <BackButton />
        <p className="flex items-baseline gap-[9px] whitespace-nowrap">
          <b className="text-[22px] font-medium leading-none text-ink">{inSheet}</b>
          <span className="text-[12.5px] text-ink-2">
            {sheet === "all" ? "people in all sheets" : sheet === null ? "people not in a sheet" : "people in this sheet"}
          </span>
        </p>
        <SheetMenu
          label={sheetName ? `L${sheetName.n} · ${sheetName.name ?? sheetName.date}` : sheet === null ? "Not in a sheet" : "Choose a sheet"}
        >
          {sheets.map((s) => (
            <div key={s.n} className="flex h-[29px] shrink-0">
              <SheetChip
                s={s}
                count={sheetCount(s.n)}
                on={sheet === s.n}
                onPick={() => {
                  setSheet(s.n);
                  setTicked([]);
                  // A sheet is already a day: an older one shows all of its rows.
                  setAdded(s.date === "Today" ? "today" : "any");
                }}
                onRename={s.own === false ? undefined : (name) => renameSheet(s.n, name)}
                onDelete={s.own === false ? undefined : () => deleteSheet(s)}
              />
            </div>
          ))}
          {loose > 0 && (
            <button
              type="button"
              role="tab"
              aria-selected={sheet === null}
              onClick={() => setSheet(null)}
              className={TAB + " min-h-[29px] " + tabTone(sheet === null)}
            >
              Not in a sheet
              <span className="text-ink-3">{loose}</span>
            </button>
          )}
        </SheetMenu>
        <button
          type="button"
          aria-pressed={sheet === "all"}
          onClick={() => {
            setSheet("all");
            setTicked([]);
            setAdded("any");
          }}
          className={"whitespace-nowrap text-[12.5px] font-medium transition-colors hover:text-ink " + (sheet === "all" ? "text-ink underline decoration-brand decoration-2 underline-offset-8" : "text-ink-2")}
        >
          All sheets {rows.filter(byWho).length}
        </button>
        <button
          type="button"
          onClick={addSheet}
          disabled={!!gate}
          title="Start a new L-sheet - new people you add go there"
          className="whitespace-nowrap text-[12.5px] font-medium text-success transition-colors hover:text-brand disabled:opacity-40"
        >
          + L-sheet
        </button>
        <div className="ml-auto flex shrink-0 items-center gap-[max(1.5rem,10px)] max-md:ml-0 max-md:flex-wrap">
          {signedIn && job && <HhUploadButton disabled={!!gate} onPick={async (file) => {
            if (locations.length > 1 && !addLoc) return say("Pick a work location above first - the CV belongs to one.", undefined, true);
            say("Uploading the CV…");
            const res = await uploadHeadhunted(job, file, addLoc);
            say(res.message, undefined, !res.ok);
          }} />}
          <CaptureChip token={liveData?.extensionToken ?? null} live={signedIn} />
          <ExportMenu
            rows={exportRows}
            file={`Excel Tables - ${sheetName ? `L${sheetName.n}` : sheet === "all" ? "All sheets" : "Not in a sheet"}.csv`}
            onCopied={() => say("Copied - paste it into Excel")}
            server={
              signedIn && job
                ? async (all) => {
                    const params: Record<string, string> = all ? { all: "1" } : {
                      ...(typeof sheet === "number" ? { level: String(sheet) } : {}),
                      ...(interest !== "all" ? { status: interest === "yes" ? "interested" : interest === "no" ? "not_interested" : "pending" } : {}),
                      ...(owner ? { by: owner } : {}),
                      ...(eyeOnly ? { imark: "1" } : {}),
                      ...(addOnsOnly ? { addons: "1" } : {}),
                      ...(q ? { q } : {}),
                    };
                    if (loc) params.location = loc;
                    const fault = await downloadExport(job, params);
                    say(fault ?? "Downloaded - the Excel file has a sheet per person and L, with links", undefined, !!fault);
                  }
                : undefined
            }
          />
        </div>
      </div>

      {/* The opening's work locations, as the old table's tabs: each profile belongs to one. */}
      {signedIn && locations.length > 1 && (
        <div role="tablist" aria-label="Work location" className="mt-[max(0.9rem,10px)] flex flex-wrap gap-1">
          {[{ id: "", name: "Every location" }, ...locations].map((l) => (
            <button
              key={l.id || "all"}
              type="button"
              role="tab"
              aria-selected={loc === l.id}
              onClick={() => {
                setLoc(l.id);
                setPage(1);
              }}
              className={"rounded-full px-[max(1rem,12px)] py-[max(0.45rem,6px)] text-small transition-colors " + (loc === l.id ? "bg-ink text-white" : "text-ink-2 hover:bg-surface-2 hover:text-ink")}
            >
              {l.name}
            </button>
          ))}
        </div>
      )}
      {liveData?.seesEveryone && <WorkByPerson rows={rows} today={todayKey} />}

      {undo && (
        <div
          role="status"
          className="mt-3 flex flex-wrap items-center gap-3 rounded-md bg-surface-2 px-4 py-2 text-small text-ink-2"
        >
          L{undo.sheet.n} deleted - its {undo.ids.length}{" "}
          {undo.ids.length === 1 ? "row is" : "rows are"} under Not in a sheet.
          <button
            type="button"
            onClick={restoreSheet}
            className="font-medium text-brand hover:underline"
          >
            Undo
          </button>
          <button
            type="button"
            onClick={() => setUndo(null)}
            aria-label="Dismiss"
            className="ml-auto text-ink-3 hover:text-ink"
          >
            ✕
          </button>
        </div>
      )}
      {gate && (
        <WorkdayBlocked what="add or work LinkedIn profiles" className="mt-3" />
      )}

      {/* On a short laptop window the paste bar and tabs scroll away with the cards,
          so a whole card can be read; the sheet row, footer and bulk bar stay put. */}
      <div className="flex min-h-0 flex-1 flex-col [@media(max-height:720px)]:overflow-y-auto [@media(max-height:720px)]:[scrollbar-width:thin]">
      <PasteBar
        disabled={!!gate}
        canNote={!!liveData?.canNote}
        onAdd={(text, note) => addFromPaste(text, undefined, note)}
        onExtract={async (text) => {
          const link = text.trim();
          if (!LI.test(link) || link.includes("\n")) {
            say("Paste one LinkedIn profile link to extract it.", undefined, true);
            return false;
          }
          if (rows.some((x) => mine(x) && keyOf(x.url) === keyOf(link)))
            return addFromPaste(link); // already there: says so
          try {
            return addFromPaste(link, await fetchProfile(link, await signed()));
          } catch (e) {
            say(e instanceof Error ? e.message : "Extract failed", undefined, true);
            return false;
          }
        }}
      />

      {/* Interest tabs; then search, the filters (tucked in one panel) and add-ons. */}
      <div className="mt-[max(1rem,8px)] flex flex-wrap items-center gap-2">
        <div
          ref={tabsRow}
          role="tablist"
          aria-label="Interest"
          className="relative flex h-[34px] max-w-full shrink-0 items-center gap-[max(1rem,4px)] overflow-x-auto [scrollbar-width:none]"
        >
          <span
            data-tab-glide
            aria-hidden="true"
            style={{ opacity: 0 }}
            className="pointer-events-none absolute left-0 top-0 rounded-full bg-brand-soft"
          />
          {INTEREST_TABS.map((t) => (
            <button
              key={t.key}
              type="button"
              role="tab"
              aria-selected={interest === t.key}
              onClick={() => setInterest(t.key)}
              className={"relative flex h-full shrink-0 items-center gap-[8px] whitespace-nowrap rounded-full px-[15px] text-[12.5px] font-medium transition-colors " + (interest === t.key ? "text-ink" : "text-ink-2 hover:text-ink")}
            >
              {t.label}
              <span className="text-[12px] font-normal">
                {t.key === "all"
                  ? base.length
                  : base.filter((x) => x.interest === t.key).length}
              </span>
            </button>
          ))}
        </div>
        <div className="ml-auto flex items-center gap-[9px] max-md:ml-0 max-md:w-full max-md:flex-wrap">
          <label className="flex h-[34px] w-[max(18rem,180px)] min-w-0 items-center gap-[10px] rounded-full border border-border bg-surface px-[14px] text-ink-3 focus-within:ring-2 focus-within:ring-brand/20 max-md:w-full">
            <SearchIcon />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={sheet === "all" ? "Search every sheet" : "Search this sheet"}
              aria-label={sheet === "all" ? "Search every sheet" : "Search this sheet"}
              className="min-w-0 flex-1 bg-transparent text-[12.5px] text-ink outline-none placeholder:text-ink-3"
            />
          </label>
          <FilterMenu count={[eyeOnly, by !== "all", added !== "any", gender, education, home, noticeBand].filter(Boolean).length}>
            <Toggle
              on={eyeOnly}
              onClick={() => setEyeOnly((v) => !v)}
              icon={<EyeIcon />}
              label="Eye-marked"
            />
            <PillMenu
              key={`by-${by}`}
              options={liveData?.seesEveryone ? [...BY, ...(liveData.people ?? []).filter((p) => p.id !== liveData.me).map((p) => ({ value: p.name, label: p.name }))] : BY}
              initial={by}
              onChange={setBy}
              prefix="Added by:"
              mark="tick"
              pillClass={FILTER_PILL + " justify-between"} side
            />
            <PillMenu
              key={`added-${added}`}
              options={ADDED}
              initial={added}
              onChange={setAdded}
              prefix="Added:"
              mark="tick"
              pillClass={FILTER_PILL + " justify-between"} side
            />
            {added === "day" && (
              <input
                type="date"
                value={day}
                max={todayKey}
                onChange={(e) => setDay(e.target.value)}
                aria-label="Added on this day"
                className={FILTER_PILL}
              />
            )}
            <PillMenu key={`g-${gender}`} options={GENDERS} initial={gender} onChange={(v) => setKept({ gender: v })} mark="tick" pillClass={FILTER_PILL + " justify-between"} side />
            <PillMenu key={`e-${education}`} options={educationChoices(rows)} initial={education} onChange={(v) => setKept({ education: v })} mark="tick" pillClass={FILTER_PILL + " justify-between"} side />
            <PillMenu key={`h-${home}`} options={locationChoices(rows.map((x) => x.home))} initial={home} onChange={(v) => setKept({ home: v })} mark="tick" pillClass={FILTER_PILL + " justify-between"} side />
            <PillMenu key={`n-${noticeBand}`} options={NOTICES} initial={noticeBand} onChange={(v) => setKept({ notice: v })} mark="tick" pillClass={FILTER_PILL + " justify-between"} side />
            {nFilters > 0 && (
              <button type="button" onClick={resetFilters} className="h-[28px] shrink-0 self-start rounded-full px-3 text-[12px] font-medium text-brand-strong hover:bg-surface-2">
                Reset all
              </button>
            )}
          </FilterMenu>
          <button
            type="button"
            aria-pressed={addOnsOnly}
            onClick={() => setAddOnsOnly((v) => !v)}
            className={BTN + " h-[34px] border " + (addOnsOnly ? "border-brand/30 bg-brand-soft text-brand" : "border-border bg-surface text-ink hover:bg-surface-2")}
          >
            Add-ons
          </button>
        </div>
      </div>

      {/* The people as cards (Figma 1705:5331); they scroll inside the board. */}
      <div
        className={
          "mt-[max(1rem,8px)] min-h-0 flex-1 overflow-y-auto [scrollbar-width:thin] max-md:min-h-[60dvh] [@media(max-height:720px)]:flex-none [@media(max-height:720px)]:overflow-visible " +
          (ticked.length ? "pb-20" : "")
        }
      >
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(100%,max(22rem,290px)),1fr))] gap-[max(1rem,10px)]">
          {shown.slice(0, page * PAGE).map((x, i) => (
            <PersonCard
              key={x.id}
              n={i + 1}
              x={x}
              showLocation={!loc && locations.length > 0}
              live={rowLive(x)}
              mine={mine(x)}
              blocked={!!gate}
              ticked={ticked.includes(x.id)}
              onTick={() =>
                setTicked((t) =>
                  t.includes(x.id)
                    ? t.filter((i) => i !== x.id)
                    : [...t, x.id],
                )
              }
              edit={(patch) => edit(x.id, patch)}
              say={say}
              onPipeline={() => toPipeline(x)}
              onYes={() => toPipeline(x, false, true)}
              onNo={(why) => {
                const was = x.pipeline;
                edit(x.id, { interest: "no", why, pipeline: undefined });
                say(
                  was
                    ? " marked not interested - moved to Rejected on the pipeline"
                    : " marked not interested",
                  x.name,
                );
              }}
              onRemove={() => {
                if (signedIn && job) void send({ do: "remove", openingId: job, entryId: x.id });
                setRows((all) => all.filter((y) => y.id !== x.id));
                setTicked((t) => t.filter((i) => i !== x.id));
                say(" removed from the table", x.name);
              }}
            />
          ))}
        </ul>
        {shown.length === 0 && (
          <div className="flex flex-col items-center gap-3 py-14 text-center text-small text-ink-3">
            {inSheet > 0 && base.length === 0 && added !== "any" ? (
              <>
                Nothing added {ADDED.find((a) => a.value === added)?.label} in
                this sheet.
                <button
                  type="button"
                  onClick={() => setAdded("any")}
                  className="font-medium text-brand hover:underline"
                >
                  Show any time
                </button>
              </>
            ) : inSheet === 0 ? (
              "No one here yet. Paste a LinkedIn link above, or use the Chrome capture on a profile."
            ) : (
              "Nobody here matches."
            )}
          </div>
        )}
      </div>

      </div>

      <div className="flex items-center justify-between gap-3 pt-[max(0.9rem,8px)]">
        <p className="text-[12.5px] text-ink-3">
          Showing {Math.min(shown.length, page * PAGE)} of {shown.length} {shown.length === 1 ? "person" : "people"}
          {[loc && locName(loc), by === "all" ? "" : by === ME ? "your rows" : by].filter(Boolean).map((w) => ` · ${w}`)}
        </p>
        {shown.length > page * PAGE && (
          <button type="button" onClick={() => setPage(Math.ceil(shown.length / PAGE))} className={BTN + " h-[34px] border border-border bg-surface text-ink hover:bg-surface-2"}>
            View all {shown.length}
          </button>
        )}
      </div>

      {ticked.length > 0 && (
        <BulkBar
          count={ticked.length}
          eligible={eligible.length}
          blocked={!!gate}
          onClear={() => setTicked([])}
          onNote={(note) => {
            if (signedIn && job) {
              for (const x of tickedRows.filter(mine)) void sendLink({ do: "note", openingId: job, entryId: x.id, note });
              say(`Note added to ${tickedRows.filter(mine).length}`);
              setTimeout(() => void reload(), 1500);
              return;
            }
            setRows((all) =>
              all.map((x) =>
                ticked.includes(x.id) && mine(x)
                  ? { ...x, notes: [...x.notes, note] }
                  : x,
              ),
            );
            say(`Note added to ${ticked.length}`);
          }}
          onOutcome={(to, why) => {
            if (signedIn && job) {
              const them = tickedRows.filter((x) => mine(x) && !x.pipeline && !x.shortlistedBy);
              if (to === "approach") {
                // Back to To approach = the stored outcome "Not contacted" (old edit form).
                for (const x of them) {
                  const lr = liveById.get(x.id);
                  if (lr) void sendLink(actionFor(lr, { outcome: "no_contact" }, job, x.notes.length, locations)!);
                }
                say(`${them.length} sent back to To approach - the table shows each answer in a moment`);
                setTimeout(() => void reload(), 2000);
                return;
              }
              for (const x of them)
                void sendLink({ do: "interest", openingId: job, entryId: x.id, interest: to === "yes" ? "interested" : "not_interested", ...(to === "no" ? { reason: why ?? "" } : {}) });
              say(`${them.length} sent to the TA System - the table shows each answer in a moment`);
              setTimeout(() => void reload(), 2000);
              return;
            }
            if (to === "yes") {
              const go = tickedRows.filter(
                (x) =>
                  mine(x) &&
                  !x.pipeline &&
                  !x.shortlistedBy &&
                  !(x.eye && !x.hasCv),
              );
              go.forEach((x) => toPipeline(x, true));
              const left =
                tickedRows.filter(
                  (x) => mine(x) && !x.pipeline && !x.shortlistedBy,
                ).length -
                go.length;
              say(
                `${go.length} interested - added to the pipeline, TA Follow-up` +
                  (left
                    ? `. ${left} stayed as they were (eye-marked without a CV, or shortlisted first by another TA)`
                    : ""),
                undefined,
                left > 0,
              );
              return;
            }
            // Never the eye-marks, and never a row already in the pipeline.
            setRows((all) =>
              all.map((x) =>
                ticked.includes(x.id) && mine(x) && !x.pipeline
                  ? { ...x, interest: to, why: to === "no" ? why : undefined }
                  : x,
              ),
            );
            say(
              `${ticked.length} changed to ${to === "no" ? "Not interested" : "To approach"}`,
            );
          }}
          locations={signedIn ? locations.map((l) => l.name) : LOCATIONS}
          inPipeline={tickedRows.filter((x) => mine(x) && x.pipeline).length}
          onStage={(stage, label) => {
            const them = tickedRows.filter((x) => mine(x) && x.pipeline);
            if (signedIn && job) return void send({ do: "stageMany", openingId: job, entryId: them.map((x) => x.id), stage });
            setRows((all) => all.map((x) => (them.some((y) => y.id === x.id) ? { ...x, pipeline: label } : x)));
            say(`${them.length} moved to ${label}`);
          }}
          onLocation={(loc) => {
            if (signedIn && job) {
              const id = liveData?.locations.find((l) => l.name === loc)?.id;
              if (!id) return say("That work location is not on this opening.", undefined, true);
              return void send({ do: "locationMany", openingId: job, targetWorkLocationId: id, entryId: tickedRows.filter(mine).map((x) => x.id) });
            }
            setRows((all) =>
              all.map((x) =>
                ticked.includes(x.id) && mine(x) ? { ...x, location: loc } : x,
              ),
            );
            say(`${ticked.length} set to ${loc}`);
          }}
          onPipeline={() => {
            if (signedIn && job) {
              void send({ do: "toPipelineMany", openingId: job, entryId: eligible.map((x) => x.id) });
              setTicked([]);
              return;
            }
            eligible.forEach((x) => toPipeline(x, true));
            const left = ticked.length - eligible.length;
            say(
              `${eligible.length} added to the pipeline - TA Follow-up` +
                (left
                  ? `. ${left} left: they need Interested first, or a CV if eye-marked`
                  : ""),
              undefined,
              left > 0,
            );
            setTicked([]);
          }}
        />
      )}

      {notice && (
        <Toast
          key={notice.n}
          bold={notice.bold}
          rest={notice.rest}
          warn={notice.warn}
        />
      )}
    </div>
  );
}

/** The sheet pill: the sheet shown, and under it every L-sheet. */
function SheetMenu({ label, children }: { label: string; children: ReactNode }) {
  const { open, setOpen, root, panel, shown } = useLiftMenu();
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex h-[34px] min-w-[136px] max-w-[240px] items-center justify-between gap-2 rounded-full border border-border bg-surface px-[13px] text-[12.5px] font-medium text-ink transition-colors hover:bg-surface-2"
      >
        <span className="truncate">{label}</span>
        <ChevronDown />
      </button>
      {shown && (
        <div ref={panel} role="tablist" aria-label="L-sheets" aria-orientation="vertical" className={LIFT.replace("p-[max(0.9rem,10px)]", "p-1") + " left-0 top-full mt-1.5 flex max-h-[min(22rem,60dvh)] w-max min-w-full flex-col items-stretch overflow-y-auto [&>div>*]:flex-1 [&_[role=tab]]:text-[12px]"}>
          {children}
        </div>
      )}
    </div>
  );
}

/** "Filters": everything that narrows the sheet, in one panel. */
function FilterMenu({ count, children }: { count: number; children: ReactNode }) {
  const { open, setOpen, root, panel, shown } = useLiftMenu();
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={BTN + " h-[34px] gap-2 border border-border bg-surface text-ink hover:bg-surface-2 aria-expanded:bg-surface-2"}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-[14px]" aria-hidden="true">
          <path d="M4 7h16M7 12h10M10 17h4" />
        </svg>
        Filters{count > 0 && <span className="text-brand">{count}</span>}
      </button>
      {shown && (
        <div ref={panel} role="dialog" aria-label="Filters" className={LIFT + " right-[110px] top-full mt-1.5 flex w-[220px] flex-col items-stretch gap-1.5 max-md:left-0 max-md:right-auto"}>
          {children}
        </div>
      )}
    </div>
  );
}

const ChevronDown = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-[14px] shrink-0" aria-hidden="true">
    <path d="m6 9 6 6 6-6" />
  </svg>
);

/** One L-sheet: pick it; double-click (or F2) renames, blank brings the date back;
 *  the ✕ on the open sheet deletes it. */
function SheetChip({
  s,
  count,
  on,
  onPick,
  onRename,
  onDelete,
}: {
  s: Sheet;
  count: number;
  on: boolean;
  onPick: () => void;
  onRename?: (name: string) => void;
  onDelete?: () => void;
}) {
  const [renaming, setRenaming] = useState(false);
  const [draft, setDraft] = useState("");
  const rename = () => {
    if (!onRename) return;
    setDraft(s.name ?? "");
    setRenaming(true);
  };
  if (renaming)
    return (
      <input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={() => {
          onRename?.(draft);
          setRenaming(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") setRenaming(false);
        }}
        maxLength={40}
        placeholder={s.date}
        aria-label={`Rename L${s.n}`}
        className="h-full w-[max(10rem,120px)] shrink-0 rounded-full bg-surface px-3 text-small text-ink shadow-card outline-none ring-2 ring-brand/30"
      />
    );
  const label = s.name ?? s.date;
  return (
    <span
      className={
        "flex h-full shrink-0 items-center rounded-full transition-colors " +
        (on ? "bg-surface shadow-card" : "")
      }
    >
      <button
        type="button"
        role="tab"
        aria-selected={on}
        onClick={onPick}
        onDoubleClick={rename}
        onKeyDown={(e) => e.key === "F2" && rename()}
        title={`L${s.n} · ${label}${onRename ? " - double-click to rename" : ""}`}
        className={
          TAB + (on ? " pr-1.5 text-ink" : " text-ink-2 hover:text-ink")
        }
      >
        <b className="font-semibold">L{s.n}</b>
        <span className="max-w-[max(9rem,90px)] truncate">{label}</span>
        <span className="text-ink-3">{count}</span>
      </button>
      {on && onDelete && (
        <button
          type="button"
          onClick={onDelete}
          aria-label={`Delete L${s.n}`}
          title="Delete this sheet - its rows stay, under Not in a sheet"
          className="mr-1.5 flex size-[max(1.4rem,20px)] shrink-0 items-center justify-center rounded-full text-ink-3 transition-colors hover:bg-danger-soft hover:text-danger"
        >
          <CloseIcon />
        </button>
      )}
    </span>
  );
}

/** "Paste a LinkedIn profile link — or paste many rows straight from Excel". */
function PasteBar({
  disabled,
  canNote,
  onAdd,
  onExtract,
}: {
  disabled: boolean;
  /** A lead may add a note every TA on the job sees, with the profile (old add form). */
  canNote?: boolean;
  onAdd: (text: string, note: string) => boolean;
  onExtract: (text: string) => Promise<boolean>;
}) {
  const job = jobFromAddress();
  const [text, setText] = useKept(`paste:${job}`);
  const [note, setNote] = useKept(`paste-note:${job}`);
  const [busy, setBusy] = useState(false);
  // Always green, as drawn; an empty press puts the cursor in the box.
  const box = useRef<HTMLTextAreaElement>(null);
  const go = () => {
    if (!text.trim()) return box.current?.focus();
    if (onAdd(text, note)) {
      setText("");
      setNote("");
    }
  };
  const extract = async () => {
    if (!text.trim()) return box.current?.focus();
    setBusy(true);
    if (await onExtract(text)) setText("");
    setBusy(false);
  };
  return (
    <div className="mt-[max(1rem,8px)] flex min-h-[44px] shrink-0 items-center gap-[12px] rounded-[22px] bg-surface-2 py-1 pl-[16px] pr-[5px] transition-shadow focus-within:ring-2 focus-within:ring-brand/20">
      <LinkedInIcon className="size-[18px] shrink-0" />
      <textarea
        ref={box}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey && !text.includes("\n")) {
            e.preventDefault();
            go();
          }
        }}
        disabled={disabled}
        rows={text.includes("\n") ? 3 : 1}
        placeholder="Paste a LinkedIn profile link – or paste many rows straight from Excel"
        aria-label="Paste a LinkedIn profile link or Excel rows"
        className="min-w-0 flex-1 resize-none bg-transparent py-1.5 text-[12.5px] text-ink outline-none placeholder:text-ink-3 disabled:opacity-50 max-md:overflow-hidden"
      />
      {canNote && (
        <input
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          disabled={disabled}
          placeholder="Lead note (optional)"
          aria-label="Lead note for this profile"
          className="w-[max(14rem,150px)] min-w-0 rounded-full bg-surface px-3 py-1.5 text-small text-ink outline-none placeholder:text-ink-3 max-md:hidden"
        />
      )}
      <button
        type="button"
        onClick={extract}
        disabled={disabled || busy}
        title="Read the profile from LinkedIn: name, title, company, skills, experience (about $0.004)"
        className={
          BTN +
          " shrink-0 border border-border bg-surface text-ink hover:bg-brand-tint disabled:opacity-40"
        }
      >
        {busy ? "Extracting…" : "Extract with AI"}
      </button>
      <button
        type="button"
        onClick={go}
        disabled={disabled || busy}
        className={
          BTN +
          " shrink-0 bg-brand text-white hover:bg-brand-strong disabled:opacity-40"
        }
      >
        Add to table
      </button>
    </div>
  );
}

function Toggle({
  on,
  onClick,
  icon,
  label,
}: {
  on: boolean;
  onClick: () => void;
  icon: ReactNode;
  label: string;
}) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      className={
        "flex h-[30px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-[12px] text-[12px] transition-colors " +
        (on
          ? "border-brand/30 bg-brand-tint text-brand"
          : "border-border bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink")
      }
    >
      {icon}
      {label}
    </button>
  );
}

/** One person, as a card (Figma 1705:5332). */
function PersonCard({
  n,
  x,
  showLocation,
  live: rl,
  mine,
  blocked,
  ticked,
  onTick,
  edit,
  say,
  onPipeline,
  onYes,
  onNo,
  onRemove,
}: {
  n: number;
  x: Row;
  showLocation?: boolean;
  live: RowLive;
  mine: boolean;
  blocked: boolean;
  ticked: boolean;
  onTick: () => void;
  edit: (patch: Partial<Row>) => void;
  say: (rest: string, bold?: string, warn?: boolean) => void;
  onPipeline: () => void;
  onYes: () => void;
  onNo: (why: string) => void;
  onRemove: () => void;
}) {
  const can = mine && !blocked;
  const whyBlocked = () => say("Start your workday on Today first - then you can add numbers and referee calls.", undefined, true);
  const { go } = useOpeningView();
  // The linked CV, read in a window over the table (the name opens it). The backend row
  // carries no candidate id yet, so until it does the viewer shows the sample layout.
  const [cvOpen, setCvOpen] = useState(false);
  // Compare the row with the "may be X" person AURA holds, and read that person's CV
  // (QA 15 Dec 2026: Same person / Not this person was a guess from a name).
  const [comparing, setComparing] = useState(false);
  const [matchCv, setMatchCv] = useState(false);
  // Signed in, "View CV" opens the linked candidate's own CV; a row with no linked
  // candidate never opens the sample CV under a real person's name (23 Nov 2026).
  const live = useLive();
  const viewCv = !live || !!x.cv;
  const cvBox = useRef<HTMLDivElement>(null);
  const cvShown = useExit(cvOpen, cvBox, FADE);
  const sub = [x.title || "Title to check", x.company, x.location]
    .filter(Boolean)
    .join(" · ");
  // An interested person's row of buttons is full: their note is added from the Note line (as drawn).
  const noteBelow = !!x.pipeline || x.interest === "yes";
  const line = "flex min-h-[19px] items-center gap-[8px]";
  const label = "w-[52px] shrink-0 text-[11.5px] text-ink-3";
  // Panels open downwards: the list scrolls to reach them, while above the first
  // cards there is nothing to scroll to.
  return (
    <li
      className={
        "group flex min-w-0 flex-col gap-[12px] rounded-lg p-[16px] text-[12.5px] transition-shadow " +
        (ticked ? "bg-brand-tint ring-2 ring-inset ring-brand/40" : "bg-canvas")
      }
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-[8px]">
          {/* The number is also the pick box for the bulk bar. */}
          <label title={mine ? `Pick ${x.name}` : undefined} className={"relative flex size-[27px] shrink-0 items-center justify-center rounded-full text-[12px] font-medium has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand " + (ticked ? "bg-brand text-white" : "bg-surface text-ink")}>
            <input type="checkbox" checked={ticked} disabled={!mine} onChange={onTick} aria-label={`Pick ${x.name}`} className="absolute inset-0 cursor-pointer appearance-none rounded-full disabled:cursor-default" />
            <span aria-hidden="true" className={"pointer-events-none " + (ticked ? "hidden" : mine ? "group-hover:hidden" : "")}>{n}</span>
            <span aria-hidden="true" className={"pointer-events-none " + (ticked ? "" : mine ? "hidden text-ink-3 group-hover:inline" : "hidden")}>✓</span>
          </label>
          <a href={x.url} target="_blank" rel="noreferrer" aria-label={`${x.name} on LinkedIn`} className="shrink-0 hover:opacity-80">
            <LinkedInIcon className="size-[17px]" />
          </a>
          {showLocation && x.location && (
            <span title={`Work location: ${x.location}`} className="max-w-[9rem] truncate rounded-full bg-surface px-2 py-0.5 text-[11px] font-medium text-ink-2">
              {x.location}
            </span>
          )}
        </div>
        <div className="flex min-w-0 items-center justify-end gap-[6px]">
          <button
            type="button"
            disabled={!can}
            aria-pressed={x.eye}
            aria-label={x.eye ? `Remove the eye-mark on ${x.name}` : `Eye-mark ${x.name}`}
            title="Eye-mark: one of the few that strictly match the brief"
            onClick={() => {
              edit({ eye: !x.eye });
              say(x.eye ? " - eye-mark removed" : " eye-marked - aim for 3 a day", x.name);
            }}
            className={
              "flex size-[24px] shrink-0 items-center justify-center rounded-full transition disabled:cursor-default " +
              (x.eye
                ? "bg-warn-soft text-warn"
                : "text-ink-3 opacity-0 hover:bg-surface focus-visible:opacity-100 group-hover:opacity-100 pointer-coarse:opacity-100 disabled:invisible")
            }
          >
            <EyeIcon />
          </button>
          {x.addOn && (
            <span className="shrink-0 rounded-full bg-violet-soft px-[10px] py-[3px] text-[11.5px] font-medium text-violet">Add-on</span>
          )}
          <InterestChip x={x} />
          {mine && <RowMenu x={x} live={rl} blocked={blocked} edit={edit} say={say} onRemove={onRemove} />}
        </div>
      </div>

      {/* Who they are and how to reach them are in Poppins; the controls around them in Urbanist. */}
      <div className="min-w-0 font-sans">
        {x.hasCv && viewCv ? (
          <button type="button" onClick={() => setCvOpen(true)} title={`Read ${x.name}'s CV`} className="block max-w-full truncate rounded-xs text-left text-[16.5px] font-semibold text-ink hover:text-brand hover:underline">
            {x.name}
          </button>
        ) : (
          <p className="truncate text-[16.5px] font-semibold text-ink" title={x.name}>{x.name}</p>
        )}
        <p className="mt-[2px] truncate text-[12.5px] text-ink-2" title={sub}>{sub}</p>
      </div>

      {!x.hasCv && (x.matches?.length ?? 0) > 0 && (
        <div
          data-cv-match={x.id}
          className="flex flex-wrap items-center gap-1.5 rounded-md border border-warn/40 bg-warn-soft/50 px-2.5 py-1.5 font-sans text-[11.5px] text-ink"
        >
          <span className="min-w-0 flex-1">
            May be <b className="font-semibold">{x.matches![0].name}</b>
            {x.matches![0].detail ? ` (${x.matches![0].detail})` : ""}
          </span>
          {x.matches![0].held && (
            <button
              type="button"
              onClick={() => setComparing(true)}
              className="shrink-0 rounded-full border border-border bg-surface px-2.5 py-0.5 text-[11px] font-medium text-ink hover:bg-surface-2"
            >
              Compare
            </button>
          )}
          {mine && (
            <div className="flex shrink-0 items-center gap-1.5">
              <button
                type="button"
                onClick={() => edit({ hasCv: true })}
                className="rounded-full bg-brand px-2.5 py-0.5 text-[11px] font-medium text-white hover:bg-brand-strong"
              >
                Same person
              </button>
              <button
                type="button"
                onClick={() => (rl ? rl.different() : edit({ matches: [] }))}
                className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-[11px] font-medium text-ink-2 hover:bg-surface-2"
              >
                Not this person
              </button>
            </div>
          )}
        </div>
      )}

      <div className="h-px shrink-0 bg-border" />

      <div className="flex flex-col gap-[6px] font-sans">
        <div className={line}>
          <span className={label}>Phone</span>
          <Phone x={x} can={mine} up={false} onSave={(phone, via) => edit({ phone, via })} onBlocked={blocked ? whyBlocked : undefined} />
        </div>
        <div className={line}>
          <span className={label}>Email</span>
          {x.email ? (
            <a href={`mailto:${x.email}`} className="min-w-0 truncate font-medium text-ink hover:underline">{x.email}</a>
          ) : (
            <span className="text-ink-3">not on file</span>
          )}
        </div>
        <div className={line} title="No number for this person? Call a referee who knows them. Each call goes into today's End of day as Profile Feedback.">
          <span className={label}>Referee</span>
          <div className="min-w-0 flex-1">
            <RefereeCallCell x={x} can={mine} up={false} live={rl} onBlocked={blocked ? whyBlocked : undefined} />
          </div>
        </div>
        <div className={line + " relative [&_div:has(>button)]:static"}>
          <span className={label}>Note</span>
          {x.notes.length === 0 && can ? (
            <div className="min-w-0 flex-1">
              <NoteButton x={x} edit={edit} say={say} label="+ add note" className="text-ink-3 transition-colors hover:text-brand" />
            </div>
          ) : (
            <span className={"min-w-0 flex-1 truncate " + (x.notes.length ? "font-medium text-ink" : "text-ink-3")} title={x.notes.at(-1)}>
              {x.notes.at(-1) ?? "no note yet"}
            </span>
          )}
          {(x.leadNotes?.length ?? 0) > 0 && (
            <LeadNotesButton x={x} onRemove={rl.removeLeadNote} />
          )}
          {x.notes.length > 0 && (
            <NotesList x={x} can={can} onRemove={(i) => edit({ notes: x.notes.filter((_, j) => j !== i) })} />
          )}
          {x.notes.length > 0 && can && noteBelow && (
            <NoteButton x={x} edit={edit} say={say} label="+" className="px-1 text-ink-3 hover:text-brand" />
          )}
        </div>
      </div>

      {/* Panels hang from this whole row, not from their button, so none leaves its card. */}
      <div className="relative mt-auto flex flex-wrap items-center gap-[4px] [&_div:has(>button)]:static">
        {!mine ? (
          <span className="flex h-[27px] items-center gap-1.5 whitespace-nowrap text-[11.5px] text-ink-3">
            <LockIcon />
            {x.addedBy}&apos;s row
          </span>
        ) : x.shortlistedBy ? (
          <span className="flex h-[27px] items-center gap-1.5 whitespace-nowrap text-[11.5px] text-ink-3">
            <LockIcon />
            Shortlisted first by {x.shortlistedBy}
          </span>
        ) : x.pipeline ? (
          <>
            <button type="button" onClick={() => go("pipeline")} title="Open the Pipeline" className={ROW_BTN + " min-w-0 max-w-full gap-1 bg-brand-soft text-brand hover:bg-brand-tint"}>
              <span className="truncate">In pipeline · {x.pipeline}</span>
              <span aria-hidden="true">→</span>
            </button>
            <NoButton keep={x.id} name={x.name} blocked={blocked} label="Not interested" onSave={onNo} />
          </>
        ) : x.interest === "no" ? (
          // Way back: the same rules as Yes - into the pipeline, eye-marked needs a CV.
          <button type="button" disabled={blocked} onClick={onYes} className={YES}>
            Interested after all
          </button>
        ) : x.interest === "yes" ? (
          <>
            <button type="button" disabled={blocked} onClick={onPipeline} className={ROW_BTN + " bg-brand text-white hover:bg-brand-strong"}>
              Add to pipeline
            </button>
            <NoButton keep={x.id} name={x.name} blocked={blocked} label="Not interested" onSave={onNo} />
          </>
        ) : (
          <>
            <span className="whitespace-nowrap text-[11.5px] text-ink-3">Interested?</span>
            {/* Interested puts them in the pipeline at once, as the old system does
                (owner, 13 Nov 2026); refused like Add to pipeline. */}
            <button type="button" disabled={blocked} onClick={onYes} aria-label={`${x.name} is interested`} className={YES}>
              Yes
            </button>
            <NoButton
              keep={x.id}
              name={x.name}
              blocked={blocked}
              onSave={(why) => {
                edit({ interest: "no", why });
                say(" marked not interested", x.name);
              }}
            />
          </>
        )}
        {can && !noteBelow && <NoteButton x={x} edit={edit} say={say} />}
        {/* Every L row (10 Dec 2026, owner): not only extracted ones. A row with nothing read
            pulls its LinkedIn profile on the first click, and the pull is held. */}
        <DetailsButton x={x} edit={edit} />
        {mine && (
          <>
            {x.hasCv ? (
              viewCv ? (
                <button type="button" onClick={() => setCvOpen(true)} className={OUTLINE}>
                  View CV
                </button>
              ) : (
                <span className="whitespace-nowrap text-[11.5px] text-brand">CV linked</span>
              )
            ) : (
              <FindCvButton
                name={x.name}
                matches={x.matches}
                live={rl.find}
                onView={live ? undefined : () => setCvOpen(true)}
                buttonClass={OUTLINE}
                onLinked={() => {
                  edit({ hasCv: true });
                  say(" - their CV is linked from the database", x.name);
                }}
              />
            )}
          </>
        )}
      </div>
      {cvShown && <CvPreview ref={cvBox} name={x.name} title={x.title} src={x.cv} onClose={() => setCvOpen(false)} />}
      {comparing && x.matches?.[0]?.held && (
        <CompareDialog
          x={x}
          held={x.matches[0].held}
          mine={mine}
          onCv={() => (setComparing(false), setMatchCv(true))}
          onSame={() => (setComparing(false), edit({ hasCv: true }))}
          onNot={() => (setComparing(false), rl ? rl.different() : edit({ matches: [] }))}
          onClose={() => setComparing(false)}
        />
      )}
      {matchCv && x.matches?.[0]?.candidateId && (
        // Closing the CV goes back to the comparison, so the TA decides with both in mind.
        <CvPreview name={x.matches[0].name} title={x.matches[0].held?.title ?? ""} src={cvUrl({ candidate: x.matches[0].candidateId })} onClose={() => (setMatchCv(false), setComparing(true))} />
      )}
    </li>
  );
}

/** "See details": everything the extract read, as a profile card in a dialog (Esc or the
 *  backdrop closes). Header with the person and their LinkedIn link, then About, Skills,
 *  Experience as a timeline and Education, each in its own soft panel. */
/** Reads one LinkedIn profile through the extract route; throws a sentence a TA can read. */
async function fetchProfile(link: string, auth: Record<string, string> = {}): Promise<Profile> {
  const res = await fetch("/api/linkedin-profile", {
    method: "POST",
    headers: { "Content-Type": "application/json", ...auth },
    body: JSON.stringify({ url: link }),
  });
  const data = await res.json().catch(() => {
    throw new Error("Extract needs the server: a local copy with APIFY_TOKEN set, or the dev link once the key is in Cloudflare.");
  });
  if (!res.ok) throw new Error(data.error ?? "Extract failed");
  holdProfile(link, data as Profile);
  return data as Profile;
}

/** A pulled profile is held in this browser by its link, so See details never pays twice
 *  (10 Dec 2026, owner). ponytail: browser only; move to the row's saved capture when the
 *  backend stores extracts. */
const HELD = "ta-ui:li-profile:";
const linkKey = (url: string) => HELD + url.replace(/^https?:\/\/(www\.)?/, "").split("?")[0].replace(/\/$/, "").toLowerCase();
function holdProfile(url: string, p: Profile) {
  try { localStorage.setItem(linkKey(url), JSON.stringify(p)); } catch { /* full or private: on screen only */ }
}
function heldProfile(url: string): Profile | undefined {
  try { const v = localStorage.getItem(linkKey(url)); return v ? (JSON.parse(v) as Profile) : undefined; } catch { return undefined; }
}

/** A long About cut at a sentence end near 500 characters: the gist, not the essay. */
function brief(t: string, max = 500) {
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf(".\n"));
  return (stop > max / 2 ? cut.slice(0, stop + 1) : cut.replace(/\s+\S*$/, "") + "…").trim();
}

/** The LinkedIn row beside what AURA holds on the "may be X" person: each line marked
 *  same / differs / not known, the CV one press away, then Same person / Not this person
 *  (QA 15 Dec 2026). A row that holds only a link says so and offers the profile itself. */
function CompareDialog({ x, held, mine, onCv, onSame, onNot, onClose }: { x: Row; held: Held; mine: boolean; onCv: () => void; onSame: () => void; onNot: () => void; onClose: () => void }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = root.current?.querySelector("[data-box]");
    if (el) gsap.fromTo(el, { opacity: 0, y: 12 }, { opacity: 1, y: 0, duration: DUR.base, ease: EASE.out, clearProps: "transform,opacity" });
  }, []);
  // An extract read earlier in this browser fills the LinkedIn side.
  const p = x.profile ?? heldProfile(x.url);
  const li = { name: p?.name || x.name, title: p?.title || x.title, company: p?.company || x.company, place: p?.place || x.home || "" };
  const onlyLink = !li.title && !li.company && !li.place;
  const lines: [string, string, string | null][] = [
    ["Name", li.name, held.name],
    ["Title", li.title, held.title],
    ["Company", li.company, held.company],
    ["Place", li.place, held.location],
  ];
  const mark = { same: "✓", differs: "≠", missing: "–" } as const;
  const tone = { same: "text-brand", differs: "text-warn", missing: "text-ink-3" } as const;
  const cell = "min-w-0 truncate py-1.5 text-[13px]";
  return createPortal(
    <div ref={root} className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-surface/20 backdrop-blur-[6px]" onClick={onClose} />
      <div data-box role="dialog" aria-modal="true" aria-label={`Is ${x.name} ${held.name}?`} className="relative flex max-h-[calc(100dvh-32px)] w-[min(46rem,100%)] flex-col gap-4 overflow-y-auto rounded-xl border border-border bg-surface p-6 shadow-float">
        <div>
          <h2 className="text-h3 text-ink">Is this the same person?</h2>
          <p className="mt-1 text-small text-ink-2">Matched on: {x.matches?.[0]?.detail || "the name"}</p>
        </div>
        <div className="grid grid-cols-[6rem_1fr_1.5rem_1fr] items-center gap-x-3 border-y border-border py-2">
          <span />
          <span className="text-caption font-medium text-ink-3">THIS LINKEDIN PROFILE</span>
          <span />
          <span className="text-caption font-medium text-ink-3">ALREADY IN AURA</span>
          {lines.map(([k, a, b]) => {
            const m = sameField(a, b);
            return (
              <div key={k} className="contents">
                <span className="text-caption text-ink-3">{k}</span>
                <span className={cell + (a ? " text-ink" : " text-ink-3")} title={a}>{a || "Not saved"}</span>
                <span className={"text-center font-semibold " + tone[m]} title={m === "same" ? "Same" : m === "differs" ? "Different" : "Cannot compare"}>{mark[m]}</span>
                <span className={cell + (b ? " text-ink" : " text-ink-3")} title={b ?? ""}>{b || "Not on record"}</span>
              </div>
            );
          })}
        </div>
        {onlyLink && (
          <p className="rounded-md bg-warn-soft/50 px-3 py-2 text-small text-ink">
            Only the link is saved for this row. Open the LinkedIn profile and check the current job and past companies against AURA&apos;s side.
          </p>
        )}
        <div className="grid gap-2 text-small text-ink-2">
          {held.years != null && <p>Experience: <b className="font-medium text-ink">{held.years} years</b></p>}
          {held.jobs.length > 0 && (
            <div>
              <p className="text-caption font-medium text-ink-3">WORK HISTORY IN AURA</p>
              <ul className="mt-1 grid gap-0.5">
                {held.jobs.map((j, i) => <li key={i}>{j.title}{j.company ? ` at ${j.company}` : ""} <span className="text-ink-3">({j.years})</span></li>)}
              </ul>
            </div>
          )}
          {(held.phone || held.email) && <p>Contact: <span className="text-ink">{[held.phone, held.email].filter(Boolean).join(" · ")}</span></p>}
          {held.openings.length > 0 && <p>In AURA for: <span className="text-ink">{held.openings.join(", ")}</span></p>}
          {held.linkedin && (
            <p>
              LinkedIn on record: {sameField(held.linkedin.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, ""), x.url.replace(/^https?:\/\/(www\.)?/, "").split("?")[0].replace(/\/$/, "")) === "same" ? <b className="font-medium text-brand">the same link</b> : <span className="text-warn">a different link</span>}
            </p>
          )}
          {held.phone && held.company && <p className="text-ink-3">Still not sure? Call and ask: &ldquo;Have you worked at {held.company}?&rdquo;</p>}
        </div>
        <div className="flex flex-wrap items-center gap-2 border-t border-border pt-4">
          <a href={x.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 rounded-full border border-border bg-surface px-3.5 py-1.5 text-small font-medium text-ink hover:bg-surface-2">
            <LinkedInIcon className="size-4" /> Open LinkedIn profile
          </a>
          {held.hasCv && (
            <button type="button" onClick={onCv} className="rounded-full border border-border bg-surface px-3.5 py-1.5 text-small font-medium text-ink hover:bg-surface-2">
              View {held.name.split(" ")[0]}&apos;s CV
            </button>
          )}
          <span className="flex-1" />
          {mine ? (
            <>
              <button type="button" onClick={onNot} className="rounded-full border border-border bg-surface px-3.5 py-1.5 text-small font-medium text-ink-2 hover:bg-surface-2">Not this person</button>
              <button type="button" onClick={onSame} className="rounded-full bg-brand px-3.5 py-1.5 text-small font-medium text-white hover:bg-brand-strong">Same person</button>
            </>
          ) : (
            <span className="text-caption text-ink-3">Only the TA who added this row decides.</span>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}

function DetailsButton({ x, edit }: { x: Row; edit: (patch: Partial<Row>) => void }) {
  const [open, setOpen] = useState(false);
  const [from, setFrom] = useState<{ x: number; y: number }>();
  // Read at the click (not on render: the browser store is not there on the server).
  const [p, setP] = useState<Profile>();
  const [pull, setPull] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          const b = e.currentTarget.getBoundingClientRect();
          setFrom({ x: b.left + b.width / 2, y: b.top + b.height / 2 });
          const held = x.profile ?? heldProfile(x.url);
          setP(held ?? { name: x.name, headline: "", place: x.location ?? "", title: x.title, company: x.company, about: "", skills: [], experience: [], education: [] });
          setPull(!held);
          setOpen(true);
        }}
        className={OUTLINE}
      >
        See details
      </button>
      {open && p && <DetailsDialog x={x} p={p} pull={pull} edit={edit} from={from} onClose={() => setOpen(false)} />}
    </>
  );
}

function DetailsDialog({ x, p, pull, edit, from, onClose }: { x: Row; p: Profile; pull?: boolean; edit: (patch: Partial<Row>) => void; from?: { x: number; y: number }; onClose: () => void }) {
  const signed = useSignedHeaders();
  const root = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);
  // Lifts in like the other dialogs. fromTo, not from: development runs effects twice,
  // and a second from() would take the already-hidden state as its end.
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    gsap.fromTo(el.querySelector("[data-veil]"), { opacity: 0 }, { opacity: 1, duration: DUR.fast });
    // Cute: the window grows out of the See details button with a little overshoot, then
    // its tiles and panels pop in one after another.
    const box = el.querySelector<HTMLElement>("[data-box]")!;
    const r = box.getBoundingClientRect();
    const origin = from ? `${from.x - r.left}px ${from.y - r.top}px` : "50% 50%";
    gsap.fromTo(box, { opacity: 0, scale: 0.55, transformOrigin: origin }, { opacity: 1, scale: 1, duration: DUR.base * 1.4, ease: EASE.bounce, clearProps: "transform,opacity,transformOrigin" });
    gsap.fromTo(box.querySelectorAll("[data-pop]"), { opacity: 0, y: 14, scale: 0.94 }, { opacity: 1, y: 0, scale: 1, duration: DUR.base, ease: EASE.pop, stagger: 0.045, delay: 0.14, clearProps: "transform,opacity" });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const [prof, setProf] = useState(p);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [email, setEmail] = useState(x.email ?? "");
  const [phone, setPhone] = useState(x.phone ?? "");
  const role = [prof.title, prof.company].filter(Boolean).join(" at ") || prof.headline;
  const initials = prof.name.split(" ").map((w) => w[0]).join("").slice(0, 2);
  // Sizes from the Figma frame (1920 wide; 1rem = 16px there), each with a px floor.
  const t22 = "text-[max(1.375rem,16px)]";
  const t18 = "text-[max(1.125rem,14px)]";
  const t14 = "text-[max(0.9375rem,13px)]";
  const t13 = "text-[max(0.875rem,12px)]";
  const t12 = "text-[max(0.8125rem,12px)]";
  const label = "text-[max(0.75rem,11px)] font-medium tracking-[0.06em] text-ink-3";
  const tileBox = "flex min-w-0 flex-col gap-[3px] rounded-md bg-canvas px-4 py-3";
  const box = "flex flex-col gap-2 rounded-[1.25rem] bg-canvas px-[1.125rem] py-4 min-h-0 overflow-y-auto max-lg:max-h-80";
  const edu = prof.education[0];
  const lang = prof.languages?.join(" · ");
  const btn = "flex h-[2.7rem] shrink-0 items-center justify-center gap-2 rounded-full border border-border-strong bg-surface px-5 font-medium text-ink hover:bg-surface-2 disabled:opacity-40 " + t14;
  // The 16 things the extract can fill; the banner counts the ones it found.
  const fields = [prof.name, prof.headline, prof.about, prof.title, prof.company, prof.place, prof.total, lang, edu?.degree, prof.skills.length, prof.experience.length, prof.education.length, x.url, x.email, x.phone, prof.experience[0]?.period];
  const filled = fields.filter(Boolean).length;
  const missing = [!x.email && "Email", !x.phone && "Phone"].filter(Boolean).join(" and ");
  const slug = x.url.replace(/^https?:\/\/(www\.)?/, "").split("?")[0].replace(/\/$/, "");
  const reread = async () => {
    setBusy(true);
    setErr("");
    try {
      const fresh = await fetchProfile(x.url, await signed());
      setProf(fresh);
      edit({ profile: fresh });
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Extract failed");
    }
    setBusy(false);
  };
  // Nothing read for this person yet: pull it once as the card opens (held after).
  const pulled = useRef(false);
  useEffect(() => {
    if (!pull || pulled.current) return;
    pulled.current = true;
    void reread();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Click a value and type: it saves by itself when the box is left or Enter is pressed
  // (10 Dec 2026, owner: no Edit / Save buttons). Unchanged = nothing sent.
  const [saved, setSaved] = useState("");
  const commit = (name: "Email" | "Phone", val: string, was?: string) => {
    const v = val.trim();
    if (v === (was ?? "")) return;
    edit(name === "Email" ? { email: v || undefined } : { phone: v || undefined, ...(v && !x.phone ? { via: "other" as Via } : {}) });
    setSaved(name + " saved");
  };
  const field = (name: "Email" | "Phone", val: string, set: (v: string) => void, was?: string) => (
    <div data-pop className={tileBox}>
      <p className={label}>{name.toUpperCase()}</p>
      <input
        value={val}
        onChange={(e) => set(e.target.value)}
        onBlur={(e) => commit(name, e.currentTarget.value, was)}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
          if (e.key === "Escape") { e.stopPropagation(); set(was ?? ""); }
        }}
        placeholder="Not on profile · click to add"
        aria-label={name}
        maxLength={120}
        inputMode={name === "Phone" ? "tel" : "email"}
        className={"-mx-1 w-[calc(100%+0.5rem)] truncate rounded-xs border border-transparent bg-transparent px-1 font-medium text-ink outline-none placeholder:font-normal placeholder:text-ink-3 hover:bg-surface focus:bg-surface " + t14}
      />
    </div>
  );
  const tile = (name: string, v?: string) => (
    <div data-pop className={tileBox}>
      <p className={label}>{name.toUpperCase()}</p>
      <p className={"truncate font-medium " + t14 + (v ? " text-ink" : " text-ink-3")}>{v || "Not on profile"}</p>
    </div>
  );
  const count = (n: string | number) => <span className="text-brand tracking-normal">{n}</span>;
  return createPortal(
    <div ref={root} className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <div data-veil className="absolute inset-0 bg-surface/20 backdrop-blur-[6px]" onClick={onClose} />
      <div
        data-box
        role="dialog"
        aria-modal="true"
        aria-label={`${prof.name} from LinkedIn`}
        className="relative flex h-[min(58rem,calc(100dvh-32px))] w-[min(95rem,100%)] flex-col overflow-hidden rounded-[1.75rem] border border-border bg-surface shadow-float"
      >
        <div className="flex shrink-0 items-center gap-4 border-b border-border px-7 py-6">
          <span className={"flex size-14 shrink-0 items-center justify-center rounded-full bg-sticky-sky font-medium text-brand " + t18}>{initials}</span>
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 className={"truncate font-medium text-ink " + t22}>{prof.name}</h2>
            <p className={"truncate text-ink-2 " + t14}>{role}</p>
            {prof.place && (
              <p className={"flex items-center gap-1.5 text-ink-2 " + t13}>
                <svg viewBox="0 0 13 13" className="size-[13px] shrink-0" fill="none" stroke="currentColor" strokeWidth="1.08333" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M10.8333 5.41667C10.8333 8.66667 6.5 11.9167 6.5 11.9167C6.5 11.9167 2.16667 8.66667 2.16667 5.41667C2.16667 4.26739 2.62321 3.16519 3.43587 2.35254C4.24853 1.53988 5.35073 1.08333 6.5 1.08333C7.64927 1.08333 8.75147 1.53988 9.56413 2.35254C10.3768 3.16519 10.8333 4.26739 10.8333 5.41667Z" className="text-ink-3" />
                  <path d="M8.125 5.41667C8.125 6.31413 7.39746 7.04167 6.5 7.04167C5.60254 7.04167 4.875 6.31413 4.875 5.41667C4.875 4.5192 5.60254 3.79167 6.5 3.79167C7.39746 3.79167 8.125 4.5192 8.125 5.41667Z" className="text-ink-3" />
                </svg>
                <span className="truncate">{prof.place}</span>
              </p>
            )}
          </div>
          <div className="min-w-4 flex-1" />
          <a href={x.url} target="_blank" rel="noreferrer" className={btn + " pl-3.5 pr-[1.125rem] max-md:hidden"}>
            <LinkedInIcon className="size-[18px]" />
            LinkedIn
          </a>
          <button type="button" autoFocus onClick={onClose} aria-label="Close" className="flex size-[37px] shrink-0 items-center justify-center rounded-full border border-border-strong bg-surface text-ink-2 hover:bg-surface-2 hover:text-ink">
            <svg viewBox="0 0 16 16" className="size-4" fill="none" stroke="currentColor" strokeWidth="1.33333" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M12 4L4 12M4 4L12 12" />
            </svg>
          </button>
        </div>
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden px-7 pb-6 pt-5 text-ink max-lg:overflow-y-auto">
          <div data-pop className="flex shrink-0 flex-wrap items-center gap-x-2.5 gap-y-1 rounded-md bg-brand-tint px-4 py-3">
            <span className="flex size-5 shrink-0 items-center justify-center rounded-[10px] bg-brand">
              <svg viewBox="0 0 11 11" className="size-[11px]" fill="none" stroke="white" strokeWidth="1.375" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9.16667 2.75L4.125 7.79167L1.83333 5.5" />
              </svg>
            </span>
            <span className={"font-medium text-ink " + t14}>AURA read the LinkedIn profile and filled {filled} of {fields.length} fields.</span>
            {missing && (
              <span className={"text-ink-2 " + t13}>
                {missing} {missing.includes("and") ? "are" : "is"} not on the profile. Add {missing.includes("and") ? "them" : "it"} if you know {missing.includes("and") ? "them" : "it"}.
              </span>
            )}
          </div>
          <div className="flex shrink-0 flex-col gap-3">
            <div className="grid grid-cols-4 gap-3 max-lg:grid-cols-2 max-sm:grid-cols-1">
              {tile("Current position", prof.title)}
              {tile("Current company", prof.company)}
              {tile("Location", prof.place)}
              {tile("Total experience", prof.total)}
            </div>
            <div className="grid grid-cols-4 gap-3 max-lg:grid-cols-2 max-sm:grid-cols-1">
              {field("Email", email, setEmail, x.email)}
              {field("Phone", phone, setPhone, x.phone)}
              {tile("Education", edu && (edu.degree || edu.school))}
              {tile("Languages", lang)}
            </div>
          </div>
          <div className="grid min-h-0 flex-1 grid-cols-[640fr_464fr_360fr] grid-rows-[minmax(0,1fr)] gap-4 max-lg:flex-none max-lg:grid-cols-1 max-lg:grid-rows-none">
            <section data-pop className={box}>
              {prof.headline && (
                <>
                  <p className={label}>HEADLINE</p>
                  <p className={"font-medium leading-[1.375rem] text-ink " + t14}>{prof.headline}</p>
                </>
              )}
              {prof.about && (
                <>
                  <div className="h-1.5 shrink-0" />
                  <p className={label}>ABOUT</p>
                  <p className={"whitespace-pre-line leading-[1.3125rem] text-ink-2 " + t13}>{brief(prof.about)}</p>
                </>
              )}
            </section>
            <section data-pop className={box + " gap-3.5"}>
              <p className={"flex items-center gap-2 " + label}>
                EXPERIENCE {count(prof.experience.length + " roles")}
              </p>
              {prof.experience.map((e, i, all) => (
                <div key={i} className="flex shrink-0 gap-3">
                  <div className="flex w-2.5 shrink-0 flex-col items-center gap-1.5 pt-1.5">
                    <span aria-hidden="true" className={"size-2 shrink-0 rounded-[4px] " + (e.current ? "bg-brand" : "bg-border-strong")} />
                    {i < all.length - 1 && <span aria-hidden="true" className="min-h-1 w-[1.5px] flex-1 bg-border-strong" />}
                  </div>
                  <div className="flex min-w-0 flex-1 flex-col gap-0.5 pb-1">
                    <p className={"flex flex-wrap items-center gap-2 font-medium text-ink " + t14}>
                      {e.title || "Role not shown"}
                      {e.current && <span className={"rounded-[10px] bg-brand/10 px-2 py-0.5 font-medium text-brand " + "text-[max(0.75rem,11px)]"}>Current</span>}
                    </p>
                    <p className={"text-ink-2 " + t13}>{[e.company, e.kind].filter(Boolean).join(" · ")}</p>
                    <p className={"text-ink-2 " + t13}>{[e.period, e.length].filter(Boolean).join(" · ")}</p>
                  </div>
                </div>
              ))}
            </section>
            <div className="flex min-h-0 flex-col gap-4">
              {prof.skills.length > 0 && (
                <section data-pop className={box + " shrink"}>
                  <p className={"flex items-center gap-2 " + label}>SKILLS {count(prof.skills.length)}</p>
                  <div className="flex flex-wrap content-start gap-2">
                    {prof.skills.map((k) => (
                      <span key={k} className={"rounded-[14px] border border-border bg-surface px-[11px] py-1 text-ink " + t12}>
                        {k}
                      </span>
                    ))}
                  </div>
                </section>
              )}
              {edu && (
                <section data-pop className={box + " shrink-0 gap-[3px] overflow-visible"}>
                  <p className={label}>EDUCATION</p>
                  <p className={"font-medium text-ink " + t14}>{edu.degree || edu.school}</p>
                  {edu.degree && <p className={"text-ink-2 " + t13}>{edu.school}</p>}
                  {edu.years && <p className={"text-ink-2 " + t13}>{edu.years}</p>}
                </section>
              )}
            </div>
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2.5 border-t border-border px-7 py-4">
          <p className={"flex min-w-0 flex-1 items-center gap-2 " + t13 + (err ? " text-danger" : " text-ink-2")}>
            {(saved ? <span className="text-success">{saved}</span> : null) || err || (
              <>
                <svg viewBox="0 0 14 14" className="size-3.5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.16667" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                  <path d="M5.83333 7.58333C6.08385 7.91824 6.40346 8.19536 6.77049 8.39588C7.13752 8.59641 7.54338 8.71565 7.96055 8.74553C8.37771 8.7754 8.79643 8.71521 9.18828 8.56904C9.58014 8.42286 9.93598 8.19412 10.2317 7.89833L11.9817 6.14833C12.513 5.59824 12.8069 4.86149 12.8003 4.09675C12.7937 3.33201 12.4869 2.60047 11.9461 2.0597C11.4054 1.51892 10.6738 1.21218 9.90909 1.20553C9.14435 1.19889 8.40759 1.49287 7.8575 2.02417L6.85417 3.02167" className="text-ink-3" />
                  <path d="M8.16667 6.41667C7.91615 6.08176 7.59654 5.80464 7.22951 5.60412C6.86248 5.40359 6.45662 5.28435 6.03945 5.25447C5.62229 5.2246 5.20357 5.28479 4.81171 5.43096C4.41986 5.57714 4.06402 5.80588 3.76833 6.10167L2.01833 7.85167C1.48704 8.40176 1.19306 9.13851 1.1997 9.90325C1.20635 10.668 1.51309 11.3995 2.05386 11.9403C2.59464 12.4811 3.32617 12.7878 4.09091 12.7945C4.85565 12.8011 5.59241 12.5071 6.1425 11.9758L7.14 10.9783" className="text-ink-3" />
                </svg>
                <span className="truncate">Source: {slug} · saved to the L{x.sheet} sheet</span>
              </>
            )}
          </p>
          <button type="button" disabled={busy} onClick={reread} className={btn + " pl-[1.125rem] pr-5"}>
            <svg viewBox="0 0 16 16" className="size-4 text-ink-2" fill="none" stroke="currentColor" strokeWidth="1.33333" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M2 8C2 6.4087 2.63214 4.88258 3.75736 3.75736C4.88258 2.63214 6.4087 2 8 2C9.67737 2.00631 11.2874 2.66082 12.4933 3.82667L14 5.33333" />
              <path d="M14 2V5.33333H10.6667" />
              <path d="M14 8C14 9.5913 13.3679 11.1174 12.2426 12.2426C11.1174 13.3679 9.5913 14 8 14C6.32263 13.9937 4.71265 13.3392 3.50667 12.1733L2 10.6667" />
              <path d="M5.33333 10.6667H2V14" />
            </svg>
            {busy ? "Reading…" : "Extract again"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

/** "Add note": a button on the row that opens an Add note section under it - a large
 *  field, Save note and Cancel. The note joins the row's notes. */
function NoteButton({ x, up, edit, say, label = "Add note", className = OUTLINE }: { x: Row; up?: boolean; edit: (patch: Partial<Row>) => void; say: (rest: string, bold?: string) => void; label?: string; className?: string }) {
  const { open, setOpen, root, panel, shown } = useLiftMenu();
  const [text, setText] = useKept(`note:${x.id}`);
  const close = () => {
    setOpen(false);
    setText("");
  };
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => (open ? close() : setOpen(true))}
        aria-label={`Add note for ${x.name}`}
        className={className}
      >
        {text && !open ? "Continue note" : label}
      </button>
      {shown && (
        <div
          ref={panel}
          role="dialog"
          aria-label={`Add note for ${x.name}`}
          onKeyDown={(e) => e.key === "Escape" && close()}
          className={LIFT + place(up) + " right-0 w-[max(26rem,300px)] max-w-full p-4"}
        >
          <p className="text-small font-medium text-ink">Add note</p>
          <textarea
            autoFocus
            value={text}
            onChange={(e) => setText(e.target.value)}
            rows={4}
            maxLength={2000}
            placeholder="e.g. Requested to call back at 4, Not interested, Already interviewed"
            aria-label="Note"
            className="mt-2 w-full resize-none rounded-md border border-brand bg-surface p-3 text-small text-ink outline-none placeholder:text-ink-3 focus:ring-2 focus:ring-brand/20"
          />
          <div className="mt-3 flex items-center gap-4">
            <button
              type="button"
              disabled={!text.trim()}
              onClick={() => {
                edit({ notes: [...x.notes, text.trim()] });
                say(" - note added", x.name);
                close();
              }}
              className="rounded-full bg-brand px-[max(1.3rem,14px)] py-[max(0.5rem,6px)] text-small font-medium text-white hover:bg-brand-strong disabled:opacity-40 disabled:hover:bg-brand"
            >
              Save note
            </button>
            <button type="button" onClick={close} className="text-small text-ink-2 hover:text-ink">
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function InterestChip({ x }: { x: Row }) {
  const [tone, text] =
    x.interest === "yes"
      ? ["bg-success-soft text-success", "Interested"]
      : x.interest === "no"
        ? [
            "bg-danger-soft text-danger",
            `Not interested${x.why ? ` · ${x.why}` : ""}`,
          ]
        : ["bg-surface-3 text-ink-2", "To approach"];
  return (
    <span
      title={text}
      className={`inline-block max-w-[190px] truncate whitespace-nowrap rounded-full px-[10px] py-[3px] text-[11.5px] font-medium ${tone}`}
    >
      {text}
    </span>
  );
}

/** The phone and where it came from; "+ add number" when there is none. The
 *  editor lifts under the cell so the narrow column never overflows. */
function Phone({
  x,
  can,
  up,
  onSave,
  onBlocked,
}: {
  x: Row;
  can: boolean;
  up: boolean;
  onSave: (phone: string, via: Via) => void;
  /** Set when the row is the person's but their workday has not started: the click says so. */
  onBlocked?: () => void;
}) {
  const { open, setOpen, root, panel, shown } = useLiftMenu();
  const [num, setNum, forgetNum] = useKept(`phone:${x.id}`, x.phone ?? "");
  const [via, setVia] = useState<Via>("mutual");
  const ok = /^\d{9,15}$/.test(digits(num));
  const start = () => {
    if (onBlocked) return onBlocked();
    if (open) return setOpen(false);
    setVia(x.via ?? (x.phone ? "other" : "mutual"));
    setOpen(true);
  };
  const save = () => {
    if (!ok) return;
    onSave(num.trim(), via);
    forgetNum();
    setOpen(false);
  };
  return (
    <div ref={root} className="relative min-w-0">
      {x.phone ? (
        <button
          type="button"
          disabled={!can}
          aria-expanded={open}
          onClick={start}
          title={can ? "Change the number" : x.phone}
          className="flex max-w-full items-baseline gap-[8px] rounded-xs text-left"
        >
          <span className="whitespace-nowrap font-medium text-ink">{x.phone}</span>
          <span className="truncate text-[11.5px] text-ink-3">· via {x.via}</span>
        </button>
      ) : (
        <button
          type="button"
          disabled={!can}
          aria-expanded={open}
          onClick={start}
          className="whitespace-nowrap text-ink-3 transition-colors hover:text-brand disabled:hover:text-ink-3"
        >
          {num ? "Continue number" : "+ add number"}
        </button>
      )}
      {shown && (
        <div
          ref={panel}
          role="dialog"
          aria-label={`Phone for ${x.name}`}
          className={LIFT + place(up) + " left-0 w-[max(17rem,230px)]"}
        >
          <label className="block text-small text-ink">
            Phone number
            <input
              autoFocus
              value={num}
              onChange={(e) => setNum(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && save()}
              inputMode="tel"
              placeholder="077 000 0000"
              className={INPUT + " mt-1.5 font-mono"}
            />
          </label>
          <label className="mt-2.5 block text-small text-ink">
            Where it came from
            <select
              value={via}
              onChange={(e) => setVia(e.target.value as Via)}
              className={INPUT + " mt-1.5"}
            >
              {VIA.map((v) => (
                <option key={v} value={v}>
                  via {v}
                </option>
              ))}
            </select>
          </label>
          <div className="mt-2.5 flex items-center justify-between gap-2">
            <span className="text-caption text-ink-3">
              {num.trim() && !ok ? "9 to 15 digits" : ""}
            </span>
            <button
              type="button"
              disabled={!ok}
              onClick={save}
              className="rounded-full bg-brand px-3.5 py-1.5 text-small font-medium text-white hover:bg-brand-strong disabled:opacity-40"
            >
              Save
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** "No": the old system asks why before saving (300 characters). */
function NoButton({
  keep,
  name,
  blocked,
  up,
  label = "No",
  onSave,
}: {
  /** The row, for the half-typed reason. */
  keep: string;
  name: string;
  blocked: boolean;
  up?: boolean;
  label?: string;
  onSave: (why: string) => void;
}) {
  const { open, setOpen, root, panel, shown } = useLiftMenu();
  const [why, setWhy] = useKept(`why:${keep}`);
  // "Not interested - happy where he is" keeps only the reason.
  const clean = why.trim().replace(/^not interested[\s:.\-–—]*/i, "");
  const save = () => {
    if (!clean) return;
    onSave(clean.slice(0, 300));
    setOpen(false);
    setWhy("");
  };
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        disabled={blocked}
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={
          ROW_BTN +
          " border border-danger/30 bg-surface text-danger hover:bg-danger-soft"
        }
      >
        {why && !open ? `${label} · draft` : label}
      </button>
      {shown && (
        <div
          ref={panel}
          role="dialog"
          aria-label={`Why is ${name} not interested?`}
          className={LIFT + place(up) + " right-0 w-72"}
        >
          <label className="block text-small text-ink">
            Why not?
            <input
              autoFocus
              value={why}
              onChange={(e) => setWhy(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && save()}
              maxLength={300}
              placeholder="For example: happy where he is"
              className={INPUT + " mt-1.5"}
            />
          </label>
          <div className="mt-2 flex justify-end">
            <button
              type="button"
              disabled={!clean}
              onClick={save}
              className="rounded-full bg-brand px-3.5 py-1.5 text-small font-medium text-white disabled:opacity-40"
            >
              Save
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

/** The row's ⋯: what the old row panel holds - an approach, a note, add-on, details, remove. */
function RowMenu({
  x,
  live: rl,
  blocked,
  up,
  edit,
  say,
  onRemove,
}: {
  x: Row;
  live: RowLive;
  blocked: boolean;
  up?: boolean;
  edit: (patch: Partial<Row>) => void;
  say: (rest: string, bold?: string) => void;
  onRemove: () => void;
}) {
  const { open, setOpen, root, panel, shown } = useLiftMenu();
  const [mode, setMode] = useState<"menu" | "approach" | "note" | "lead" | "details" | "history" | "refs">("menu");
  const [channel, setChannel] = useState("linkedin");
  const [outcome, setOutcome] = useState(x.outcome ?? "");
  const [text, setText] = useKept(`${mode}:${x.id}`);
  const [name, setName, forgetName] = useKept(`name:${x.id}`, x.name);
  const [company, setCompany, forgetCompany] = useKept(`company:${x.id}`, x.company);
  const [sure, setSure] = useState(false);
  const close = () => {
    setOpen(false);
    // Cancel on the details form throws its typing away; closing the menu from elsewhere does not.
    if (mode === "details") {
      forgetName();
      forgetCompany();
    }
    setMode("menu");
    setText("");
    setSure(false);
  };
  const item =
    "flex w-full rounded-sm px-3 py-2 text-left text-small text-ink hover:bg-surface-2 disabled:opacity-40";
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-label={`More for ${x.name}`}
        aria-expanded={open}
        onClick={() => (open ? close() : setOpen(true))}
        className="flex size-[max(2rem,28px)] items-center justify-center rounded-full text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink"
      >
        <svg
          viewBox="0 0 24 24"
          fill="currentColor"
          className="size-[max(1.1rem,15px)]"
          aria-hidden="true"
        >
          <circle cx="5" cy="12" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="19" cy="12" r="1.8" />
        </svg>
      </button>
      {shown && (
        <div
          ref={panel}
          role="menu"
          className={LIFT + place(up) + " right-0 w-64 p-1.5"}
        >
          {mode === "menu" ? (
            <>
              <button
                role="menuitem"
                type="button"
                disabled={blocked}
                className={item}
                onClick={() => setMode("approach")}
              >
                Log an approach
              </button>
              {rl.leadNote && (
                <button role="menuitem" type="button" className={item} onClick={() => setMode("lead")}>
                  Add a lead note
                </button>
              )}
              <button role="menuitem" type="button" className={item} onClick={() => setMode("history")}>
                History ({(x.log?.length ?? 0) + (x.leadNotes?.length ?? 0)})
              </button>
              <button role="menuitem" type="button" disabled={!x.company} title={x.company ? undefined : "No company on this row"} className={item} onClick={() => setMode("refs")}>
                Company reference
              </button>
              {!x.hasCv && (x.matches?.length ?? 0) > 0 && (
                <button
                  role="menuitem"
                  type="button"
                  disabled={blocked}
                  className={item}
                  onClick={() => {
                    rl.different();
                    close();
                  }}
                >
                  Not the person we hold
                </button>
              )}
              <button
                role="menuitem"
                type="button"
                disabled={blocked}
                className={item}
                onClick={() => setMode("note")}
              >
                Add a note
              </button>
              <button
                role="menuitem"
                type="button"
                disabled={blocked}
                className={item}
                onClick={() => {
                  edit({ addOn: !x.addOn });
                  say(
                    x.addOn
                      ? " is no longer an add-on"
                      : " marked as an add-on",
                    x.name,
                  );
                  close();
                }}
              >
                {x.addOn ? "Not an add-on" : "Mark as add-on"}
              </button>
              <button
                role="menuitem"
                type="button"
                disabled={blocked}
                className={item}
                onClick={() => setMode("details")}
              >
                Edit details
              </button>
              <button
                role="menuitem"
                type="button"
                disabled={blocked || !!x.pipeline}
                title={
                  x.pipeline
                    ? "They are in the pipeline - move them back there first"
                    : undefined
                }
                className={item + " text-danger"}
                onClick={() => (sure ? (onRemove(), close()) : setSure(true))}
              >
                {sure ? "Click again to remove for good" : "Remove from table"}
              </button>
            </>
          ) : mode === "details" ? (
            <div className="flex flex-col gap-2 p-2">
              <input
                value={name}
                onChange={(e) => setName(e.target.value)}
                aria-label="Name"
                maxLength={120}
                className={INPUT}
              />
              <input
                value={company}
                onChange={(e) => setCompany(e.target.value)}
                aria-label="Company"
                placeholder="Company"
                maxLength={120}
                className={INPUT}
              />
              {x.outcome !== undefined && (
                <label className="text-caption text-ink-3">
                  Outcome
                  <select value={outcome} onChange={(e) => setOutcome(e.target.value)} className={INPUT + " mt-1"}>
                    {OUTCOMES.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </select>
                </label>
              )}
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={close}
                  className="px-2 text-small text-ink-2"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!name.trim()}
                  onClick={() => {
                    edit({ name: name.trim(), company: company.trim(), ...(outcome && outcome !== x.outcome ? { outcome } : {}) });
                    forgetName();
                    forgetCompany();
                    say(" saved", name.trim());
                    close();
                  }}
                  className="rounded-full bg-brand px-3 py-1 text-small font-medium text-white disabled:opacity-40"
                >
                  Save
                </button>
              </div>
            </div>
          ) : mode === "history" ? (
            <RowHistory x={x} onRemoveLead={rl.removeLeadNote} onBack={() => setMode("menu")} />
          ) : mode === "refs" ? (
            <CompanyRefs x={x} load={rl.refs} onBack={() => setMode("menu")} />
          ) : (
            <div className="flex flex-col gap-2 p-2">
              <p className="text-caption text-ink-3">
                {mode === "approach"
                  ? "How did you reach them, and what happened?"
                  : mode === "lead"
                    ? "A lead note - every TA on this job sees it"
                    : "A note for this row"}
              </p>
              {mode === "approach" && (
                <div className="flex flex-wrap gap-1" role="radiogroup" aria-label="Channel">
                  {CHANNELS.map(([v, l]) => (
                    <button
                      key={v}
                      type="button"
                      role="radio"
                      aria-checked={channel === v}
                      onClick={() => setChannel(v)}
                      className={"rounded-full px-2.5 py-1 text-caption transition-colors " + (channel === v ? "bg-ink text-white" : "bg-surface-2 text-ink-2 hover:text-ink")}
                    >
                      {l}
                    </button>
                  ))}
                </div>
              )}
              <textarea
                autoFocus
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={3}
                maxLength={2000}
                className={INPUT + " resize-none"}
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={close}
                  className="px-2 text-small text-ink-2"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={!text.trim()}
                  onClick={() => {
                    if (mode === "approach") rl.log(channel, text.trim());
                    else if (mode === "lead") rl.leadNote?.(text.trim());
                    else {
                      edit({ notes: [...x.notes, text.trim()] });
                      say(" - note added", x.name);
                    }
                    close();
                  }}
                  className="rounded-full bg-brand px-3 py-1 text-small font-medium text-white disabled:opacity-40"
                >
                  Save
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** The dark bar when rows are ticked: note, outcome, location, pipeline. */
function BulkBar({
  count,
  eligible,
  blocked,
  onClear,
  onNote,
  onOutcome,
  onLocation,
  onPipeline,
  locations,
  inPipeline,
  onStage,
}: {
  count: number;
  eligible: number;
  blocked: boolean;
  onClear: () => void;
  onNote: (note: string) => void;
  onOutcome: (to: Interest, why?: string) => void;
  onLocation: (loc: string) => void;
  onPipeline: () => void;
  locations: string[];
  /** Picked people already in the pipeline: they can be moved there in one go. */
  inPipeline: number;
  onStage: (stage: string, label: string) => void;
}) {
  const [mode, setMode] = useState<"" | "note" | "outcome" | "location" | "stage">("");
  const [text, setText] = useState("");
  const [to, setTo] = useState<Interest>("yes");
  const bar = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!mode) return;
    const away = (e: PointerEvent) =>
      !bar.current?.contains(e.target as Node) && setMode("");
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMode("");
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [mode]);
  const done = () => {
    setMode("");
    setText("");
  };
  const item = (on: boolean) =>
    "rounded-full px-3 py-1.5 text-small transition-colors " +
    (on ? "bg-white/15 text-white" : "text-white/90 hover:bg-white/10");
  return (
    <div
      ref={bar}
      className="absolute bottom-[max(2.4rem,24px)] left-1/2 z-30 w-max max-w-[calc(100%-24px)] -translate-x-1/2"
    >
      {mode && (
        <div className="mb-2 rounded-md border border-border bg-surface p-3 shadow-float">
          {mode === "note" ? (
            <div className="flex w-80 max-w-full flex-col gap-2">
              <textarea
                autoFocus
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={2}
                maxLength={2000}
                placeholder={`A note on all ${count}`}
                className={INPUT + " resize-none"}
              />
              <button
                type="button"
                disabled={!text.trim()}
                onClick={() => (onNote(text.trim()), done())}
                className="self-end rounded-full bg-brand px-3 py-1 text-small font-medium text-white disabled:opacity-40"
              >
                Add note
              </button>
            </div>
          ) : mode === "outcome" ? (
            <div className="flex w-80 max-w-full flex-col gap-2">
              <p className="text-small font-medium text-ink">Mark {count} as</p>
              <div className="flex gap-1">
                {(
                  [
                    ["approach", "To approach"],
                    ["yes", "Interested"],
                    ["no", "Not interested"],
                  ] as const
                ).map(([k, l]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setTo(k)}
                    className={
                      "flex-1 rounded-full px-2 py-1.5 text-small " +
                      (to === k
                        ? "bg-ink text-white"
                        : "bg-surface-2 text-ink-2")
                    }
                  >
                    {l}
                  </button>
                ))}
              </div>
              {to === "no" && (
                <input
                  autoFocus
                  value={text}
                  onChange={(e) => setText(e.target.value)}
                  maxLength={300}
                  placeholder="Why not? (needed)"
                  className={INPUT}
                />
              )}
              <p className="text-caption text-ink-3">
                {to === "yes"
                  ? "They go straight into the pipeline (TA Follow-up). An eye-marked person needs their CV first."
                  : to === "no"
                    ? "They stay in the table as not interested, with your reason."
                    : "They go back to To approach."}{" "}
                People already in the pipeline are left alone.
              </p>
              <button
                type="button"
                disabled={to === "no" && !text.trim()}
                onClick={() => (onOutcome(to, text.trim()), done())}
                className="self-end rounded-full bg-brand px-3 py-1 text-small font-medium text-white disabled:opacity-40"
              >
                Mark {count}
              </button>
            </div>
          ) : mode === "stage" ? (
            <div className="flex w-60 flex-col">
              <p className="px-3 pb-1 pt-1 text-small font-medium text-ink">Move {inPipeline} in the pipeline to</p>
              {BULK_STAGES.map(([v, l]) => (
                <button key={v} type="button" onClick={() => (onStage(v, l), done())} className="rounded-sm px-3 py-2 text-left text-small hover:bg-surface-2">
                  {l}
                </button>
              ))}
              <p className="px-3 pt-1 text-caption text-ink-3">Interviews, offers and placements are done on the Pipeline.</p>
            </div>
          ) : (
            <div className="flex w-60 flex-col">
              <p className="px-3 pb-1 pt-1 text-small font-medium text-ink">
                Work location for {count}
              </p>
              {locations.length === 0 && <p className="px-3 py-2 text-small text-ink-3">This job has no work locations.</p>}
              {locations.map((l) => (
                <button
                  key={l}
                  type="button"
                  onClick={() => (onLocation(l), done())}
                  className="rounded-sm px-3 py-2 text-left text-small hover:bg-surface-2"
                >
                  {l}
                </button>
              ))}
            </div>
          )}
        </div>
      )}
      <div
        role="toolbar"
        aria-label={`${count} picked`}
        className="flex items-center gap-1 rounded-full bg-ink p-1.5 pl-4 shadow-float"
      >
        <span className="mr-2 text-small text-white/60">{count} picked</span>
        <button
          type="button"
          disabled={blocked}
          onClick={() => setMode(mode === "note" ? "" : "note")}
          className={item(mode === "note")}
        >
          Add a note
        </button>
        <button
          type="button"
          disabled={blocked}
          onClick={() => setMode(mode === "outcome" ? "" : "outcome")}
          className={item(mode === "outcome")}
        >
          Mark as…
        </button>
        <button
          type="button"
          disabled={blocked}
          onClick={() => setMode(mode === "location" ? "" : "location")}
          className={item(mode === "location")}
        >
          Work location…
        </button>
        {inPipeline > 0 && (
          <button type="button" disabled={blocked} onClick={() => setMode(mode === "stage" ? "" : "stage")} className={item(mode === "stage")}>
            Move in pipeline…
          </button>
        )}
        {/* Only when some of the picked are Interested and not in the pipeline
            yet - "Add 0 to pipeline" said nothing (owner, 14 Nov 2026). Marking
            people Interested puts them in the pipeline by itself. */}
        {eligible > 0 && (
          <button
            type="button"
            disabled={blocked}
            title={
              eligible < count
                ? `${count - eligible} of the picked are not Interested yet, or are eye-marked without a CV`
                : undefined
            }
            onClick={onPipeline}
            className="ml-1 rounded-full bg-white px-4 py-1.5 text-small font-medium text-ink hover:bg-surface-2 disabled:opacity-50"
          >
            {eligible === count
              ? "Add to pipeline"
              : `Add ${eligible} of ${count} to pipeline`}
          </button>
        )}
        <button
          type="button"
          onClick={onClear}
          aria-label="Clear the picks"
          className="ml-1 rounded-full px-2 py-1.5 text-small text-white/70 hover:text-white"
        >
          ✕
        </button>
      </div>
    </div>
  );
}

/** The Chrome capture extension: connected or not, and what it does. */
function CaptureChip({ token, live }: { token: string | null; live: boolean }) {
  const [copied, setCopied] = useState(false);
  const { open, setOpen, root, panel, shown } = useLiftMenu();
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="flex items-center gap-[7px] whitespace-nowrap text-[12.5px] text-ink-2 transition-colors hover:text-ink"
      >
        <span aria-hidden="true" className="size-[8px] rounded-full bg-success" />
        Chrome capture connected
      </button>
      {shown && (
        <div
          ref={panel}
          role="dialog"
          aria-label="Chrome capture"
          className={LIFT + " right-0 top-full mt-2 w-80 text-small text-ink-2"}
        >
          On a LinkedIn profile, press the capture button and the person lands
          in your sheet for today, with what the page shows. It reads only the
          page you have open, when you press it.
          {live && (
            <>
              <ol className="mt-3 list-decimal space-y-1 pl-4 text-caption">
                <li>In Chrome open chrome://extensions and turn on Developer mode.</li>
                <li>Load unpacked and choose the extension folder.</li>
                <li>Open the extension&apos;s settings and paste the key below.</li>
                <li>Choose who you are, the opening and its work location.</li>
              </ol>
              {token ? (
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(token);
                    setCopied(true);
                  }}
                  className="mt-3 w-full rounded-sm bg-surface-2 px-3 py-2 text-left font-mono text-caption text-ink hover:bg-surface-3"
                >
                  {copied ? "Key copied" : "Copy the access key"}
                </button>
              ) : (
                <p className="mt-3 text-caption text-ink-3">Only someone working this job gets the key.</p>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

/** Export: copy for Excel, or download the sheet. */
function ExportMenu({
  rows,
  file,
  onCopied,
  server,
}: {
  rows: () => string[][];
  file: string;
  onCopied: () => void;
  /** Signed in: the TA System's own Excel file (a sheet per person and L, with links). */
  server?: (all: boolean) => Promise<void>;
}) {
  const { open, setOpen, root, panel, shown } = useLiftMenu();
  const csv = (r: string[][]) =>
    r
      .map((l) =>
        l
          .map((c) => `"${c.replace(/"/g, '""').replace(/^[=+\-@]/, "'$&")}"`)
          .join(","),
      )
      .join("\r\n");
  const item =
    "flex w-full rounded-sm px-3 py-2 text-left text-small text-ink hover:bg-surface-2";
  return (
    <div ref={root} className="relative">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className={BTN + " border border-border bg-surface text-ink hover:bg-surface-2"}
      >
        Export
      </button>
      {shown && (
        <div
          ref={panel}
          role="menu"
          className={LIFT + " right-0 top-full mt-2 w-60 p-1.5"}
        >
          <button
            role="menuitem"
            type="button"
            className={item}
            onClick={() => {
              void navigator.clipboard?.writeText(
                rows()
                  .map((l) => l.join("\t"))
                  .join("\n"),
              );
              setOpen(false);
              onCopied();
            }}
          >
            Copy for Excel
          </button>
          <button
            role="menuitem"
            type="button"
            className={item}
            onClick={() => {
              const url = URL.createObjectURL(
                new Blob([csv(rows())], { type: "text/csv" }),
              );
              const a = document.createElement("a");
              a.href = url;
              a.download = file;
              a.click();
              URL.revokeObjectURL(url);
              setOpen(false);
            }}
          >
            {server ? "Download as CSV" : "Download this sheet"}
          </button>
          {server && (
            <>
              <button role="menuitem" type="button" className={item} onClick={() => (setOpen(false), void server(false))}>
                Download this view (.xlsx)
              </button>
              <button role="menuitem" type="button" className={item} onClick={() => (setOpen(false), void server(true))}>
                Download everything (.xlsx)
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}

const EyeIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="size-[max(1.1rem,15px)]"
    aria-hidden="true"
  >
    <path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12Z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);
const CloseIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    className="size-[max(0.8rem,11px)]"
    aria-hidden="true"
  >
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);
const LockIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="size-[max(0.85rem,12px)] shrink-0"
    aria-hidden="true"
  >
    <rect x="5" y="11" width="14" height="9" rx="2" />
    <path d="M8 11V8a4 4 0 0 1 8 0v3" />
  </svg>
);
const NoteIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="size-[max(1rem,14px)]"
    aria-hidden="true"
  >
    <path d="M5 4h14v12l-4 4H5z" />
    <path d="M9 9h6M9 13h4" />
  </svg>
);
const SearchIcon = () => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    className="size-[max(1rem,13px)] shrink-0"
    aria-hidden="true"
  >
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4 4" />
  </svg>
);

/** "· 2 notes": a press opens them (readable on touch), each with a remove ✕. */
function LeadNotesButton({
  x,
  up,
  onRemove,
}: {
  x: Row;
  up?: boolean;
  onRemove: (id: string) => void;
}) {
  const { open, setOpen, root, panel, shown } = useLiftMenu();
  const list = x.leadNotes ?? [];
  const label = list.length > 1 ? `Lead notes ${list.length}` : "Lead note";
  return (
    <span ref={root} className="relative shrink-0">
      <button
        type="button"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={`${label} on ${x.name}`}
        onClick={() => setOpen((o) => !o)}
        className={
          "shrink-0 rounded-full px-2 py-0.5 text-caption font-medium transition-colors " +
          (open ? "bg-info text-white" : "bg-info-soft text-info hover:bg-info/20")
        }
      >
        {label}
      </button>
      {shown && (
        <div
          ref={panel}
          role="dialog"
          aria-label={`Lead notes on ${x.name}`}
          className={LIFT + place(up) + " right-0 w-[min(22rem,80vw)] font-normal"}
        >
          <ul className="flex max-h-[max(18rem,220px)] flex-col gap-2 overflow-auto">
            {list.map((n) => (
              <li key={n.id} className="rounded-sm bg-info-soft p-2.5 text-small text-ink">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    <p className="text-caption font-medium text-info">
                      {n.byRole}
                      {n.by ? ` · ${n.by}` : ""}
                    </p>
                    <p className="mt-1 whitespace-pre-wrap break-words text-small text-ink">{n.note}</p>
                  </div>
                  {n.mine && (
                    <button
                      type="button"
                      onClick={() => {
                        onRemove(n.id);
                        if (list.length === 1) setOpen(false);
                      }}
                      aria-label="Remove this lead note"
                      className="shrink-0 text-ink-3 hover:text-danger"
                    >
                      ✕
                    </button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}
    </span>
  );
}

function NotesList({
  x,
  can,
  up,
  onRemove,
}: {
  x: Row;
  can: boolean;
  up?: boolean;
  onRemove: (i: number) => void;
}) {
  const { open, setOpen, root, panel, shown } = useLiftMenu();
  const label = `${x.notes.length} ${x.notes.length === 1 ? "note" : "notes"}`;
  return (
    <span ref={root} className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-label={`${label} on ${x.name}`}
        title={label}
        onClick={() => setOpen((o) => !o)}
        className={
          "flex h-[max(2rem,28px)] items-center gap-1 rounded-full px-1.5 text-caption transition-colors hover:bg-surface-2 hover:text-ink " +
          (open ? "bg-surface-2 text-ink" : "text-ink-3")
        }
      >
        <NoteIcon />
        {x.notes.length}
      </button>
      {shown && (
        <div
          ref={panel}
          role="dialog"
          aria-label={`Notes on ${x.name}`}
          className={LIFT + place(up) + " right-0 w-[min(20rem,80vw)] font-normal"}
        >
          <ul className="flex flex-col gap-2">
            {x.notes.map((n, i) => (
              <li key={i} className="flex items-start gap-2 text-small text-ink">
                <span className="min-w-0 flex-1 whitespace-pre-wrap break-words">{n}</span>
                {can && (
                  <button
                    type="button"
                    onClick={() => {
                      onRemove(i);
                      if (x.notes.length === 1) setOpen(false);
                    }}
                    aria-label="Remove this note"
                    className="shrink-0 text-ink-3 hover:text-danger"
                  >
                    ✕
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
    </span>
  );
}

/** What a row can do beyond its own buttons; sample mode answers on screen (2 Dec 2026). */
type FindLive = {
  find: () => Promise<{ ok: true; hits: { id: string; name: string; detail: string }[] } | { ok: false; message: string }>;
  choose: (id: string) => Promise<boolean>;
};
type RowLive = {
  call: (c: { id?: string; referral: string; contactNumber: string; feedback: string; result: "positive" | "negative" | null }) => void;
  log: (channel: string, note: string) => void;
  leadNote?: (note: string) => void;
  removeLeadNote: (id: string) => void;
  different: () => void;
  refs: () => Promise<{ ok: true; people: { id: string; name: string; line: string; phone: string | null; kind: "candidate" | "referee" }[] } | { ok: false; message: string }>;
  find?: FindLive;
};

/** The old bulk stage move's stages (lib/bulkStages); interviews and offers stay on the Pipeline. */
const BULK_STAGES: [string, string][] = [
  ["ta_follow_up", "TA Follow-up"], ["director_review", "Director Review"], ["director_shortlist", "Director Shortlist"],
  ["client_shortlist", "Client Shortlist"], ["rejected", "Rejected"], ["dropped_out", "Dropped out"],
];

/**
 * Referee calls for the person on the row (old Referee Calls / Profile Feedback, owner 2 Dec
 * 2026): when the TA has no number for them, they call someone who knows them - a referee named
 * on a CV, or someone we hold who worked at the same company - and write what was said. Company
 * is the row's; Referral and Contact number are the referee's (picked from the database or typed).
 * Positive or Not successful is read off the words and one click flips it. Each call goes into
 * today's End of day as Profile Feedback.
 */
function RefereeCallCell({
  x,
  can,
  up,
  live: rl,
  onBlocked,
}: {
  x: Row;
  can: boolean;
  up?: boolean;
  live: RowLive;
  onBlocked?: () => void;
}) {
  const { open, setOpen, root, panel, shown } = useLiftMenu();
  const calls = x.calls ?? [];
  const [editing, setEditing] = useKept(`call-id:${x.id}`); // kept too, or a restored change is saved as a new call
  const [referral, setReferral] = useKept(`call-who:${x.id}`);
  const [number, setNumber] = useKept(`call-number:${x.id}`);
  const [text, setText] = useKept(`call-said:${x.id}`);
  const [picked, setPicked] = useState<"positive" | "negative" | null>(null);
  const [people, setPeople] = useState<Awaited<ReturnType<RowLive["refs"]>> | null>(null);
  const result = picked ?? (text.trim() ? classifyFeedback(text) : null);
  const reset = (c?: RefCall) => {
    setEditing(c?.id ?? "");
    setReferral(c?.referral ?? "");
    setNumber(c?.contactNumber ?? "");
    setText(c?.feedback ?? "");
    setPicked(c?.result ?? null);
  };
  const start = () => {
    if (onBlocked) return onBlocked();
    // A half-written call is still there; reset() only after Save or Cancel.
    if (!referral && !number && !text) reset();
    setOpen(true);
    if (!people && x.company) void rl.refs().then(setPeople);
  };
  const save = () => {
    if (!referral.trim() || !text.trim()) return;
    rl.call({ id: editing || undefined, referral: referral.trim(), contactNumber: number.trim(), feedback: text.trim(), result: picked });
    reset();
  };
  const chip = (r: "positive" | "negative") =>
    "shrink-0 rounded-full px-2 text-caption font-medium " + (r === "positive" ? "bg-success-soft text-success" : "bg-danger-soft text-danger");
  const last = calls[0];
  return (
    <div ref={root} className="relative min-w-0">
      {last ? (
        <button type="button" onClick={start} aria-expanded={open} title={`${last.referral}: ${last.feedback}`} className="flex w-full min-w-0 items-center gap-2 text-left">
          <span className="min-w-0 truncate font-medium text-ink">
            {last.referral}
            {calls.length > 1 && <span className="text-ink-3"> +{calls.length - 1}</span>}
          </span>
          <span className={chip(last.result)}>{last.result === "positive" ? "Positive" : "Not successful"}</span>
        </button>
      ) : (
        <button
          type="button"
          disabled={!can}
          onClick={start}
          aria-expanded={open}
          className="whitespace-nowrap text-ink-3 transition-colors hover:text-brand disabled:hover:text-ink-3"
        >
          {referral || text ? "Continue call notes" : "+ call a referee"}
        </button>
      )}
      {shown && (
        <div ref={panel} role="dialog" aria-label={`Referee calls for ${x.name}`} className={LIFT + place(up) + " -left-[70px] flex max-h-[max(34rem,380px)] w-[290px] flex-col gap-2 overflow-auto"}>
          <p className="text-small font-medium text-ink">
            Referee calls for {x.name}
            {x.company && <span className="block text-caption font-normal text-ink-3">To get their number: call someone who knows them at {x.company}.</span>}
          </p>
          {calls.map((c) => (
            <div key={c.id} className="rounded-sm bg-surface-2 p-2 text-small">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate font-medium text-ink">{c.referral}</span>
                <span className={chip(c.result)}>{c.result === "positive" ? "Positive" : "Not successful"}</span>
              </div>
              {c.contactNumber && <span className="block font-mono text-caption text-ink-2">{c.contactNumber}</span>}
              <span className="block text-ink-2">{c.feedback}</span>
              <span className="mt-0.5 flex gap-3 text-caption text-ink-3">
                {c.today ? "Today" : c.date}
                {c.by && ` · ${c.by}`}
                {c.today && c.mine && can && (
                  <>
                    <button type="button" onClick={() => reset(c)} className="text-brand hover:underline">
                      Change
                    </button>
                    <button type="button" onClick={() => rl.call({ id: c.id, referral: "", contactNumber: "", feedback: "", result: null })} className="text-danger hover:underline">
                      Remove
                    </button>
                  </>
                )}
              </span>
            </div>
          ))}
          {can && (
            <div className="flex flex-col gap-1.5 border-t border-border pt-2">
              <p className="text-caption font-medium text-ink-2">{editing ? "Change this call" : "Log a call"}</p>
              {!editing && x.company && (
                <div className="flex max-h-[max(9rem,110px)] flex-col overflow-auto rounded-sm border border-border">
                  {!people ? (
                    <span className="px-2 py-1.5 text-caption text-ink-3">Looking for referees at {x.company}…</span>
                  ) : !people.ok ? (
                    <span className="px-2 py-1.5 text-caption text-danger">{people.message}</span>
                  ) : people.people.length === 0 ? (
                    <span className="px-2 py-1.5 text-caption text-ink-3">Nobody from {x.company} in the database - type the referee below.</span>
                  ) : (
                    people.people.slice(0, 30).map((p) => (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() => {
                          setReferral(p.name);
                          setNumber(p.phone ?? "");
                        }}
                        className={"flex flex-col px-2 py-1.5 text-left text-small hover:bg-surface-2 " + (referral === p.name ? "bg-brand-tint" : "")}
                      >
                        <span className="flex items-center gap-1.5 font-medium text-ink">
                          {p.name}
                          {p.kind === "referee" && <span className="rounded-full bg-violet-soft px-1.5 text-caption font-medium text-violet">Referee on a CV</span>}
                        </span>
                        <span className="text-caption text-ink-3">
                          {[p.line, p.phone].filter(Boolean).join(" · ")}
                        </span>
                      </button>
                    ))
                  )}
                </div>
              )}
              <div className="flex gap-1.5">
                <input value={referral} onChange={(e) => setReferral(e.target.value)} maxLength={200} placeholder="Who did you call?" aria-label="Referee called" className={INPUT} />
                <input value={number} onChange={(e) => setNumber(e.target.value)} maxLength={100} inputMode="tel" placeholder="Their number" aria-label="Referee's number" className={INPUT + " w-[45%] font-mono"} />
              </div>
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                rows={2}
                maxLength={2000}
                placeholder="What did they say? e.g. will share the contact on WhatsApp"
                aria-label="What the referee said"
                className={INPUT + " resize-none"}
              />
              <div className="flex items-center gap-2">
                {result && (
                  <button type="button" title="Read off the words - click to change" onClick={() => setPicked(result === "positive" ? "negative" : "positive")} className={chip(result)}>
                    {result === "positive" ? "Positive – contacts available" : "Not successful"}
                  </button>
                )}
                <span className="ml-auto" />
                <button type="button" onClick={() => (reset(), editing || setOpen(false))} className="px-2 text-small text-ink-2">
                  Cancel
                </button>
                <button type="button" disabled={!referral.trim() || !text.trim()} onClick={save} className="rounded-full bg-brand px-3 py-1 text-small font-medium text-white disabled:opacity-40">
                  Save call
                </button>
              </div>
              <p className="text-caption text-ink-3">Goes into today&apos;s End of day as Profile Feedback. Got the number? Add it to the row with + add number.</p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

const CHANNEL_WORD = Object.fromEntries(CHANNELS) as Record<string, string>;
const when = (t: number) => new Date(t).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit", hour12: true });

/** The row's approaches and lead notes, newest first (the old row's conversation log). */
function RowHistory({ x, onRemoveLead, onBack }: { x: Row; onRemoveLead: (id: string) => void; onBack: () => void }) {
  const log = [...(x.log ?? [])].reverse();
  return (
    <div className="flex max-h-[max(22rem,260px)] w-[max(20rem,240px)] flex-col gap-2 overflow-auto p-2">
      <button type="button" onClick={onBack} className="self-start text-caption text-brand hover:underline">
        ← Back
      </button>
      {(x.leadNotes ?? []).map((n) => (
        <div key={n.id} className="rounded-sm bg-info-soft p-2 text-small text-ink">
          <p className="text-caption font-medium text-info">
            {n.byRole}
            {n.by ? ` · ${n.by}` : ""}
          </p>
          {n.note}
          {n.mine && (
            <button type="button" onClick={() => onRemoveLead(n.id)} className="mt-1 block text-caption text-danger hover:underline">
              Remove
            </button>
          )}
        </div>
      ))}
      {log.map((l, i) => (
        <div key={i} className="border-b border-border pb-2 text-small text-ink last:border-0">
          <p className="text-caption text-ink-3">
            {when(l.at)} · {CHANNEL_WORD[l.channel] ?? l.channel}
            {l.by ? ` · ${l.by}` : ""}
          </p>
          {l.note}
        </div>
      ))}
      {!log.length && !(x.leadNotes ?? []).length && <p className="text-small text-ink-3">Nothing logged on this row yet.</p>}
    </div>
  );
}

/** Company Reference: people we hold who worked at the row's company (old row). */
function CompanyRefs({ x, load, onBack }: { x: Row; load: RowLive["refs"]; onBack: () => void }) {
  const [got, setGot] = useState<Awaited<ReturnType<RowLive["refs"]>> | null>(null);
  useEffect(() => {
    let gone = false;
    void load().then((r) => {
      if (!gone) setGot(r);
    });
    return () => {
      gone = true;
    };
    // Read once when the panel opens.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="flex max-h-[max(22rem,260px)] w-[max(20rem,240px)] flex-col gap-1.5 overflow-auto p-2">
      <button type="button" onClick={onBack} className="self-start text-caption text-brand hover:underline">
        ← Back
      </button>
      <p className="text-caption text-ink-3">People we hold who worked at {x.company}</p>
      {!got ? (
        <p className="text-small text-ink-3">Looking…</p>
      ) : !got.ok ? (
        <p className="text-small text-danger">{got.message}</p>
      ) : got.people.length === 0 ? (
        <p className="text-small text-ink-3">Nobody else from {x.company} in the database.</p>
      ) : (
        got.people.slice(0, 30).map((p) => (
          <div key={p.id} className="text-small text-ink">
            <span className="font-medium">{p.name}</span>
            {p.line && <span className="block text-caption text-ink-3">{p.line}</span>}
            {p.phone && <span className="block font-mono text-caption text-ink-2">{p.phone}</span>}
          </div>
        ))
      )}
    </div>
  );
}

/** "Upload headhunted CV" (old table): a CV a headhunted person sent, read into the database. */
function HhUploadButton({ disabled, onPick }: { disabled: boolean; onPick: (file: File) => void }) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        accept=".pdf,.doc,.docx"
        hidden
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) onPick(f);
        }}
      />
      <button
        type="button"
        disabled={disabled}
        onClick={() => input.current?.click()}
        title="A CV a headhunted person sent: it is read and linked like any other (10 MB at most)"
        className={BTN + " gap-2 border border-border text-ink hover:bg-surface-2 disabled:opacity-40"}
      >
        Upload headhunted CV
      </button>
    </>
  );
}

/** Work by person, for a lead (old table's cards): rows added, today's, and today's first to last time. */
function WorkByPerson({ rows, today }: { rows: Row[]; today: string }) {
  const time = (t: number) => new Date(t).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit", hour12: true });
  const by = new Map<string, Row[]>();
  for (const x of rows) by.set(x.addedBy, [...(by.get(x.addedBy) ?? []), x]);
  if (by.size === 0) return null;
  return (
    <details className="mt-[max(0.9rem,10px)] rounded-md border border-border bg-surface px-4 py-2">
      <summary className="cursor-pointer text-small font-medium text-ink">Work by person</summary>
      <div className="mt-2 grid grid-cols-[repeat(auto-fill,minmax(max(14rem,170px),1fr))] gap-2 pb-1">
        {[...by.entries()].map(([who, list]) => {
          const done = list.filter((x) => x.at && colomboDay(x.at) === today).map((x) => x.at!).sort((a, b) => a - b);
          const hours = Array.from({ length: 12 }, (_, i) => done.filter((t) => Number(new Date(t + 5.5 * 3600_000).toISOString().slice(11, 13)) === 8 + i).length);
          const top = Math.max(1, ...hours);
          return (
            <div key={who} className="rounded-sm bg-surface-2 p-2.5 text-small">
              <p className="font-medium text-ink">{who === ME ? "You" : who}</p>
              <p className="text-caption text-ink-2">
                {list.length} in all · {done.length} today
                {done.length ? ` · ${time(done[0])}–${time(done[done.length - 1])}` : ""}
              </p>
              <div className="mt-1.5 flex h-6 items-end gap-0.5" title="Added today, 8:00 to 20:00">
                {hours.map((n, i) => (
                  <span key={i} className="flex-1 rounded-xs bg-brand/70" style={{ height: `${(n / top) * 100}%`, minHeight: n ? 2 : 0 }} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
    </details>
  );
}
