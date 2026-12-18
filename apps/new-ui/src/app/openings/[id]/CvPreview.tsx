"use client";

import { OLD_SERVER, cvHeaders, door, preparedCvUrl, saveLiveFile, useDoorAction, useDoorMutation, useDoorQuery, useLive } from "@/lib/backend";
import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import Image from "next/image";
import { DUR, EASE, gsap, motionOK, useGSAP } from "@/lib/gsap";
import CvPages, { cvText, forgetCv, type CvMark } from "./CvPages";
import { toggleMark, isMarked } from "./noteMarks";
import { boxLines, fromLines, fromSaved, runAgent, tidyNotes, toSaved, type Box, type BoxContent, type Page, type Saved } from "./cvAgent";
import MicButton from "../../MicButton";

// Placeholder: one sample CV laid out as in the owner's design (12 Nov 2026),
// with the card's own name and title. With the backend this is the candidate's
// prepared CV, read only when the preview opens - never with the board.
// Contact details are fake on purpose: the dev link is public.
const SAMPLE = {
  phone: "+94 77 000 0000",
  email: "candidate@example.com",
  linkedin: "candidate",
  site: "www.example.com",
  summary:
    "UI/UX Designer with 2+ years of experience designing SaaS, enterprise, e-commerce, and mobile products. Skilled in UX research, prototyping, usability testing, design systems, and AI-assisted design workflows, delivering intuitive and scalable user experiences.",
  jobs: [
    {
      role: "UI/UX Designer",
      company: "Tiron Agency | Dubai",
      dates: "June 2025 - Present",
      points: [
        "Experienced in AI-driven creative production using Claude, ChatGPT, and Higgsfield AI, creating visual assets, marketing content, concept designs, and AI-assisted design solutions for international clients.",
        "Create end-to-end e-commerce experiences, including product discovery, checkout flows, and customer account management.",
        "Designed end-to-end UX for e-commerce platforms, corporate websites and mobile apps, from research to hand-off.",
      ],
    },
    {
      role: "Junior UI/UX Designer",
      company: "Pixel Studio | Colombo",
      dates: "January 2024 - May 2025",
      points: [
        "Designed dashboards and admin tools for SaaS products, working closely with developers on hand-off.",
        "Ran usability tests with real users and turned the findings into design changes.",
        "Built and kept a shared component library in Figma used across three products.",
      ],
    },
  ],
  skills: ["Figma", "Prototyping", "UX research", "Usability testing", "Design systems", "Wireframing", "HTML / CSS"],
  education: [{ degree: "BSc (Hons) in Interactive Media", school: "University of Colombo", dates: "2020 - 2024" }],
};

/** The CV of one candidate, in a dark frame that rises over the blurred board.
 *  The corner button grows it to full view - the whole window - and back (owner,
 *  12 Nov 2026: "a whole view, with a full view I need it"). Escape or a click on
 *  the blurred board closes it. */
export default function CvPreview({
  ref,
  name,
  title,
  src,
  noCv,
  lockedBy,
  start = NO_DETAILS,
  from,
  appId,
  openingId,
  onClose,
}: {
  /** Signed in: the application this CV is on, so the green box's place is saved (D6). */
  appId?: string;
  openingId?: string;
  /** The card this CV was opened from: the frame grows out of it and back into it. */
  from?: HTMLElement | null;
  /** The opener's handle on the preview, so it can play the preview's exit (useExit). */
  ref?: RefObject<HTMLDivElement | null>;
  name: string;
  title: string;
  /** The candidate's own CV file; without one the sample layout below is shown. */
  src?: string;
  /** No CV on file yet (e.g. added from an L sheet): an empty page, the green box and
   *  AURA open, so the TA gives the details by chat (owner, 10 Dec 2026). */
  noCv?: boolean;
  /** Owned by another TA: do not fetch CV/details; show one plain explanation line. */
  lockedBy?: string;
  /** What the desk holds for the green box (the TA System's CAREER141 box). */
  start?: BoxContent;
  onClose: () => void;
}) {
  // The green box AURA puts on page 1 when asked; dragged by hand too.
  const [box, setBox] = useState<Box | null>(() => (noCv ? runAgent("add the green box", null, start, "").box : null));
  // What the box was before each change, so "undo" brings back a box or notes taken
  // off by mistake (QA 11 Dec 2026: there was no way back). Moves by drag are not kept.
  const past = useRef<(Box | null)[]>([]);
  const put = (b: Box | null) => {
    past.current = [...past.current.slice(-29), box];
    setBox(b);
  };
  const undo = () => {
    if (!past.current.length) return false;
    setBox(past.current.pop()!);
    return true;
  };
  // The record read when the CV opens; it is tried three times, and a failure is said
  // with Try again (QA 11 Dec 2026: a failed read silently stopped every save).
  const [loadTry, setLoadTry] = useState(0);
  const [loadFailed, setLoadFailed] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [saving, setSaving] = useState<"" | "saving" | "saved" | "failed">("");
  const [saveTick, setSaveTick] = useState(0);
  // Signed in (D6): where the box sits is saved on the application, as the old
  // Prepared CV tab saves it (savePreparedCvBox through /api/ui/prepared-cv-box),
  // so the Prepared CV and the End of day email stamp it there. The page's size in
  // points comes from the Prepared CV's own layout (?layout=1).
  const live = useLive();
  // Yellow marks on the CV (16 Dec 2026): saved on the application for the desk,
  // never printed. Shown at once, then the saved list follows.
  // Another TA's card still shows its marks; only changing them needs the card.
  const markLive = live && !!appId;
  const savedMarks = useDoorQuery(door.cvMarks, markLive ? { applicationId: appId! } : "skip") as { ok: boolean; marks?: CvMark[]; message?: string } | undefined;
  const saveMarks = useDoorMutation(door.cvMarksSave);
  // Not signed in (sample): kept in this browser, so a refresh still shows them.
  const sampleKey = `ta-ui:cv-marks:${appId ?? src ?? name}`;
  const [myMarks, setMyMarks] = useState<CvMark[] | null>(() => {
    if (live || typeof window === "undefined") return null;
    try { return JSON.parse(localStorage.getItem(sampleKey) ?? "null") as CvMark[] | null; } catch { return null; }
  });
  const marks = myMarks ?? (savedMarks?.ok ? savedMarks.marks : undefined) ?? [];
  // Only the newest change hands back to the saved list (16 Dec 2026: a quick second
  // mark vanished until its own save came back), and a failed save shows the saved
  // list again - never a mark on screen that a refresh would lose.
  const markSeq = useRef(0);
  const changeMarks = (m: CvMark[]) => {
    setMyMarks(m);
    if (!markLive) {
      try { localStorage.setItem(sampleKey, JSON.stringify(m)); } catch { /* full or blocked */ }
      return;
    }
    const seq = ++markSeq.current;
    const fail = (note: string) => {
      if (seq === markSeq.current) setMyMarks(null);
      setSaving("failed");
      setSaveNote(note);
    };
    void (saveMarks({ applicationId: appId!, marks: m }) as Promise<{ ok: boolean; message: string }>).then(
      (r) => (r.ok ? seq === markSeq.current && setMyMarks(null) : fail(r.message)),
      () => fail("Could not save the highlight - check your connection."),
    );
  };
  // Signed in (D11 item 4): the box starts from what the candidate's record holds -
  // the same details the Prepared CV and the End of day email print - and what AURA
  // or the TA changes in it is saved back there (/api/ui/cv-box, the old save).
  const [held, setHeld] = useState<BoxContent | null>(null);
  const [ageFixed, setAgeFixed] = useState(false);
  const [saveNote, setSaveNote] = useState("");
  // Add or replace this candidate's CV from here (11 Dec 2026, QA 9 Dec: there was no way
  // to put a CV on a candidate in the new UI). The old route's rules decide; a PDF shows at once.
  const [localSrc, setLocalSrc] = useState<string | undefined>(undefined);
  const [cvUp, setCvUp] = useState<"" | "sending">("");
  const cvPick = useRef<HTMLInputElement>(null);
  const uploadCv = async (file: File) => {
    if (!appId || !openingId || cvUp) return;
    if (!/\.(pdf|docx?)$/i.test(file.name)) return setSaveNote("A CV has to be a PDF or a Word document.");
    if (file.size > 10 * 1048576) return setSaveNote("That file is over 10 MB. Save a smaller PDF and try again.");
    setCvUp("sending");
    setSaveNote(`Uploading ${file.name}...`);
    const url = `${OLD_SERVER}/api/ui/cv-upload`;
    const body = new FormData();
    body.set("applicationId", appId);
    body.set("openingId", openingId);
    body.set("file", file);
    const res = (await fetch(url, { method: "POST", headers: await cvHeaders(url), body })
      .then((r) => r.json())
      .catch(() => null)) as { ok?: boolean; message?: string } | null;
    setCvUp("");
    if (!res?.ok) return setSaveNote(res?.message ?? "The CV could not reach the server. Check your connection and try again.");
    // The old CV kept for this visit is dropped, so the next open reads the new one
    // (16 Dec 2026). A PDF shows from the file itself at once; a Word CV is read again
    // from the server (a new address, so nothing kept from the old file is used).
    forgetCv(appId);
    setLocalSrc(/\.pdf$/i.test(file.name) ? URL.createObjectURL(file) : src ? `${src}&v=${Date.now()}` : undefined);
    setSaveNote(res.message ?? "CV saved.");
  };
  const shownSrc = localSrc ?? src;
  const savedText = useRef("");
  // The position last saved, as sent ("" = no box on the CV).
  const savedAt = useRef("");
  const page = useRef<Page | null>(null);
  // Saves still waiting for their pause: run at once if the CV is closed first.
  const waitingText = useRef<(() => void) | null>(null);
  // One box save at a time (18 Dec 2026: two saves sent while a TA typed met on a
  // slow server; one wrote half-typed words, the next was refused as "someone else
  // changed this record" and the final words were lost). A change made while a
  // save is out is sent when it comes back.
  const boxSaving = useRef(false);
  const boxAgain = useRef(false);
  const waitingAt = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      waitingText.current?.();
      waitingAt.current?.();
    },
    [],
  );
  const pageSize = async (app: string): Promise<Page> => {
    if (!page.current) {
      const layout = preparedCvUrl(app, { layout: "1" });
      const got = await fetch(layout, { headers: await cvHeaders(layout) }).then((res) => (res.ok ? res.json() : null)).catch(() => null);
      page.current = (got as { page?: Page } | null)?.page ?? { width: 595, height: 842 };
    }
    return page.current;
  };
  useEffect(() => {
    if (!live || !appId || lockedBy) return;
    let off = false;
    const url = `${OLD_SERVER}/api/ui/cv-box?app=${encodeURIComponent(appId)}`;
    void (async () => {
      type Got = { ok?: boolean; message?: string; content?: RecordBox; at?: Saved | null; ageFromBirth?: boolean } | null;
      let got = null as Got;
      for (const wait of [0, 1500, 4000]) {
        if (wait) await new Promise((r) => setTimeout(r, wait));
        if (off) return;
        const r = await fetch(url, { headers: await cvHeaders(url) }).catch(() => null);
        got = r ? ((await r.json().catch(() => null)) as Got) : null;
        if (got?.ok && got.content) break;
        if (r?.status === 403) break;
      }
      if (off) return;
      if (!got?.ok || !got.content) {
        setLoadError(got?.message ?? null);
        return setLoadFailed(true);
      }
      const c = fromRecord(got.content);
      savedText.current = JSON.stringify(c);
      // A box put on this CV before is on it again (1 Dec 2026: it was gone on reopening).
      if (got.at) {
        const pg = await pageSize(appId);
        if (off) return;
        const kept = fromSaved(got.at, pg, c);
        savedAt.current = JSON.stringify(toSaved(kept, pg));
        setBox(kept);
      }
      setAgeFixed(!!got.ageFromBirth);
      setHeld(c);
    })();
    return () => {
      off = true;
    };
  }, [live, appId, loadTry, lockedBy]);
  useEffect(() => {
    waitingText.current = null;
    if (!live || !appId || !openingId || !held || !box) return;
    const now = JSON.stringify(box.content);
    if (now === savedText.current) return;
    const save = async () => {
      waitingText.current = null;
      if (boxSaving.current) {
        boxAgain.current = true;
        return;
      }
      boxSaving.current = true;
      setSaving("saving");
      const url = `${OLD_SERVER}/api/ui/cv-box`;
      const res = (await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await cvHeaders(url)) },
        body: JSON.stringify(boxBody(appId, openingId, box.content, JSON.parse(savedText.current) as BoxContent)),
      }).then((r) => r.json()).catch(() => null)) as { ok?: boolean; message?: string } | null;
      boxSaving.current = false;
      if (res?.ok) savedText.current = now;
      if (boxAgain.current) {
        // The TA kept typing: send what the box holds now, not this result.
        boxAgain.current = false;
        return setSaveTick((n) => n + 1);
      }
      setSaving(res?.ok ? "saved" : "failed");
      setSaveNote(res?.message ?? "Could not save the box's details - check your connection.");
    };
    waitingText.current = save;
    // 1.5 s, not 0.9: a TA pausing mid-word no longer saves half a word.
    const t = setTimeout(save, 1500);
    return () => clearTimeout(t);
  }, [box, held, live, appId, openingId, saveTick]);
  // A refresh or close inside the 0.9 s wait sends the box at once and asks the
  // browser to hold the page (16 Dec 2026: a note highlight was lost on refresh).
  useEffect(() => {
    const hold = (e: BeforeUnloadEvent) => {
      const waiting = waitingText.current ?? waitingAt.current;
      if (!waiting && saving !== "saving") return;
      void waiting?.();
      e.preventDefault();
    };
    addEventListener("beforeunload", hold);
    return () => removeEventListener("beforeunload", hold);
  }, [saving]);
  useEffect(() => {
    waitingAt.current = null;
    // Nothing is sent before the record is read: an early save could undo what it holds.
    if (!live || !appId || !openingId || !held) return;
    if (!box && !savedAt.current) return;
    const save = async () => {
      waitingAt.current = null;
      const at = box ? toSaved(box, await pageSize(appId)) : null;
      const now = at ? JSON.stringify(at) : "";
      const was = savedAt.current;
      if (now === was) return;
      // Marked at once, so a box taken off while this is on its way is still sent.
      savedAt.current = now;
      const url = `${OLD_SERVER}/api/ui/prepared-cv-box`;
      const res = (await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await cvHeaders(url)) },
        body: JSON.stringify(at ? { appId, openingId, ...at } : { appId, openingId, reset: "1" }),
      }).then((r) => r.json()).catch(() => null)) as { ok?: boolean; message?: string } | null;
      if (res?.ok) return;
      savedAt.current = was;
      setSaving("failed");
      setSaveNote(res?.message ?? "Could not save where the box sits - check your connection.");
    };
    waitingAt.current = save;
    const t = setTimeout(save, 900);
    return () => clearTimeout(t);
  }, [box, held, live, appId, openingId]);
  // The Prepared CV as the email will attach it: the CV with this box's details stamped.
  const downloadPrepared = () => {
    if (!appId || !box) return;
    const c = box.content;
    const details: Record<string, string> = { download: "1" };
    if (c.designation) details.designation = c.designation;
    if (c.company) details.company = c.company;
    if (c.currentSalary) details.current = c.currentSalary;
    if (c.expectedSalary) details.expected = c.expectedSalary;
    if (c.notice) details.notice = c.notice;
    if (c.age) details.age = c.age;
    if (c.education) details.education = c.education;
    details.notes = c.notes.join("\n");
    void saveLiveFile(preparedCvUrl(appId, details), `${name} - Prepared CV.pdf`);
  };
  // AURA's round button sits outside the CV's frame (owner, 16 Nov 2026); pressed, its
  // chat opens across the bottom of the CV, as wide as the CV.
  const [auraOpen, setAuraOpen] = useState(!!noCv);
  const own = useRef<HTMLDivElement>(null);
  const root = ref ?? own;
  // The whole first page in one view; the full-view button (QA 11 Dec 2026) grows the
  // frame to the window and the CV to its width, to read it all.
  const [full, setFull] = useState(false);

  // Opened from a card (the Pipeline), the frame GROWS OUT OF THE CARD and shrinks
  // back into it on close, while the board behind zooms toward you, goes soft and
  // fades, and what is inside arrives blurred then sharp (owner, 17 Nov 2026: the
  // Interpreter video - a pill grows into a card, one camera with depth). Without a
  // card the frame rises from below, like a sheet, as before.
  //
  // Smoothness (owner, the same day: "not smooth, background not like the video"):
  // the frame is never stretched - a plain shape with no content grows from the
  // card's exact rectangle to the frame's (the card may sit outside the frame's box),
  // then the frame takes its place, so nothing squashes; the depth is a filter
  // on the board itself, not a backdrop-filter re-blurring the whole screen every
  // frame; and the PDF is not drawn until the frame has finished growing.
  const enter = useRef<gsap.core.Timeline | null>(null);
  const shownCard = () => (from && from.getClientRects().length ? from : null);
  /** The board the card sits on: it is the "camera" that zooms. */
  const boardOf = (card: HTMLElement) => card.closest<HTMLElement>("[data-panel]");
  /** A plain shape on the page with the place, size, corners and colour of `el` -
   *  the video's pill: it is what grows and shrinks, never the frame itself. */
  const shapeOf = (el: HTMLElement): gsap.TweenVars => {
    const r = el.getBoundingClientRect();
    const s = getComputedStyle(el);
    return {
      left: r.left,
      top: r.top,
      width: r.width,
      height: r.height,
      backgroundColor: s.backgroundColor,
      borderTopLeftRadius: s.borderTopLeftRadius,
      borderTopRightRadius: s.borderTopRightRadius,
      borderBottomRightRadius: s.borderBottomRightRadius,
      borderBottomLeftRadius: s.borderBottomLeftRadius,
    };
  };
  /** The growing box is a copy of the card itself - its name and details showing - so
   *  the grow starts from the card the person pressed, not from a blank box (owner,
   *  17 Nov 2026). Ids and card markers are stripped so nothing finds the copy. */
  const newGhost = (card: HTMLElement) => {
    const g = card.cloneNode(true) as HTMLElement;
    for (const el of [g, ...g.querySelectorAll<HTMLElement>("*")]) {
      el.removeAttribute("id");
      el.removeAttribute("data-card-id");
      el.removeAttribute("data-panel");
      // No "…" cut-off marks: with the letters still to write in, they showed first.
      el.style.textOverflow = "clip";
      // The motion here is GSAP's alone: a CSS transition (the CV chip's colour fade)
      // let its word show for 150 ms before the chip background arrived.
      el.style.transition = "none";
    }
    // A copied canvas comes out blank: paint each drawn CV page onto its copy, so a
    // grow from a small CV (Scoops, Database CVs) starts from that CV, not white boxes.
    const drawn = card.querySelectorAll("canvas");
    g.querySelectorAll("canvas").forEach((c, i) => {
      if (drawn[i]?.width) c.getContext("2d")?.drawImage(drawn[i], 0, 0);
    });
    g.setAttribute("aria-hidden", "true");
    g.setAttribute("inert", "");
    g.style.cssText =
      "position:fixed;margin:0;box-sizing:border-box;overflow:hidden;pointer-events:none;transform:none;opacity:1;will-change:left,top,width,height";
    root.current!.appendChild(g);
    return g;
  };
  /** What fades inside the copy: its own details. */
  const detailsOf = (g: HTMLElement) => [...g.children];

  useGSAP(
    () => {
      const card = shownCard();
      if (!card) {
        // No card to grow from (the pipeline's list view): the veil settles in and the CV
        // rises out of a soft blur, easing in like a camera pushing forward, then its pages follow.
        if (!motionOK()) return void gsap.from("[data-frame]", { opacity: 0, duration: DUR.fast });
        gsap.from("[data-veil]", { opacity: 0, duration: 0.45, ease: "power2.out" });
        gsap.from("[data-frame]", { opacity: 0, scale: 0.9, yPercent: 8, filter: "blur(14px)", transformOrigin: "50% 40%", duration: 0.6, ease: "expo.out", clearProps: "filter" });
        gsap.from("[data-doc] > *", { y: 22, opacity: 0, duration: 0.5, stagger: 0.07, delay: 0.25, ease: "power3.out" });
        return;
      }
      const frame = root.current!.querySelector<HTMLElement>("[data-frame]")!;
      const inside = [...frame.children, ...root.current!.querySelectorAll("[data-aura-button]")];
      const doc = root.current!.querySelectorAll("[data-doc] > *");
      const board = boardOf(card);
      const c = card.getBoundingClientRect();
      const ghost = newGhost(card);
      const details = detailsOf(ghost);
      const mine = root.current;
      // Start states first (a timeline's first tick comes a frame late).
      gsap.set(ghost, shapeOf(card));
      gsap.set(frame, { opacity: 0 });
      // The small parts sharpen out of a blur; the CV pages only fade (a blur over a
      // full page of canvas is the costliest frame of the opening).
      gsap.set(inside, { opacity: 0, filter: "blur(10px)" });
      gsap.set(doc, { opacity: 0 });
      gsap.set("[data-veil]", { opacity: 0, backdropFilter: "none" });
      gsap.set(card, { opacity: 0 });
      if (board) {
        const b = board.getBoundingClientRect();
        gsap.set(board, { willChange: "transform, opacity", transformOrigin: `${c.left - b.left + c.width / 2}px ${c.top - b.top + c.height / 2}px` });
      }
      // Two stages (owner, 17 Nov 2026, from his recording; then "the pop-up must be the
      // same design as the card behind, with the same details"):
      // 1. the card itself - same white card, same details - lifts toward you and grows,
      //    its rows popping up one after another, the board zooming soft behind it;
      // 2. a moment later it expands into the full CV.
      const lift = liftOf(c);
      const parts = linesOf(ghost);
      const end = EXPAND + OPEN_GROW;
      // One flow, like a video (owner, 17 Nov 2026: "no break, go with the flow", "too
      // quick"): every move overlaps the next, nothing stops and nothing bounces. The
      // card keeps lifting slowly while its words type, and is still moving when it
      // starts to open into the CV; the board behind is one long camera move.
      enter.current = gsap
        .timeline()
        // The board zooms once, with the pop, and then holds still (owner, 17 Nov 2026:
        // "keep the zoom state" - no second move behind the typing or the opening).
        .to(board, { ...BOARD_AWAY, duration: ZOOM, ease: "power2.out" }, 0)
        .to("[data-veil]", { opacity: 1, duration: ZOOM, ease: "power2.out" }, 0)
        // 1. The same card lifts and grows, easing all the way to the moment it opens.
        .to(ghost, { ...lift, duration: EXPAND, ease: "power2.out" }, 0)
        // As in the reference video (owner, 18 Nov 2026): the chip backgrounds (CV,
        // Salary, Notice Period) arrive first, empty; then the text rises from below,
        // one line after another, the chips' words with their own line.
        .to(parts.chips, { opacity: 1, scale: 1, duration: 0.3, stagger: 0.04, ease: "power2.out" }, 0.08);
      parts.lines.forEach((line, i) => {
        const at = LINES_AT + i * LINE_GAP;
        enter.current!.to(line.els, { opacity: 1, y: 0, filter: "blur(0px)", duration: 0.45, ease: "power3.out" }, at);
        if (line.chips.length) enter.current!.to(line.chips, { color: (_: number, el: HTMLElement) => el.dataset.ink!, duration: 0.35, ease: "sine.out" }, at);
      });
      enter.current
        // 2. Without a pause it opens into the CV: details soften away as it grows and
        //    darkens, and the frame with the CV fades in as it lands.
        .to(details, { opacity: 0, filter: "blur(6px)", duration: OPEN_GROW * 0.45, ease: "sine.in" }, EXPAND)
        .to(ghost, { ...shapeOf(frame), scale: 1, x: 0, y: 0, boxShadow: "none", duration: OPEN_GROW, ease: "power3.inOut" }, EXPAND)
        .to(frame, { opacity: 1, duration: OPEN_LAND, ease: "sine.inOut" }, end - OPEN_LAND)
        .set(ghost, { display: "none" }, end)
        .to(inside, { opacity: 1, filter: "blur(0px)", duration: 0.4, stagger: 0.06, ease: "sine.out", clearProps: "filter" }, end - OPEN_LAND)
        .to(doc, { opacity: 1, duration: 0.4, stagger: 0.05, ease: "sine.out" }, end - OPEN_LAND);
      return () => {
        ghost.remove();
        // The close hands over on a timer, which can beat the tween's last frame:
        // leave the board and the card exactly as they were, whatever ran last.
        gsap.killTweensOf(board ? [board, card] : [card]);
        if (board) gsap.set(board, { clearProps: "transform,transformOrigin,filter,opacity,willChange" });
        gsap.set(card, { clearProps: "opacity" });
        settle(mine, board, card, false);
      };
    },
    { scope: root },
  );

  // Closing shrinks the frame back into the card it came from, then hands over.
  const closing = useRef(false);
  // A plain handler (not contextSafe): its tweens must outlive this preview,
  // which unmounts the moment it hands over.
  const close = () => {
    const card = shownCard();
    const frame = root.current?.querySelector<HTMLElement>("[data-frame]");
    if (!card || !frame) return onClose();
    if (closing.current) return;
    closing.current = true;
    enter.current?.progress(1);
    gsap.getTweensOf(frame).forEach((t) => t.progress(1)); // a full-view glide still running
    const inside = [...frame.children, ...root.current!.querySelectorAll("[data-aura-button]")];
    const board = boardOf(card);
    const ghost = newGhost(card);
    const details = detailsOf(ghost);
    const out = 0.14;
    gsap.set(ghost, { ...shapeOf(frame), opacity: 0 });
    gsap.set(details, { opacity: 0, filter: "blur(6px)" });
    gsap
      .timeline()
      .to(inside, { opacity: 0, filter: "blur(8px)", duration: out, ease: EASE.in }, 0)
      // Emptied, the frame hands over to the shape, which shrinks into the card.
      .set(ghost, { opacity: 1 }, out)
      .set(frame, { opacity: 0 }, out)
      .to(ghost, { ...shapeOf(card), duration: GROW, ease: GROW_EASE }, out)
      // Nearly home, the card's details come back into focus on it.
      .to(details, { opacity: 1, filter: "blur(0px)", duration: GROW * 0.45, ease: EASE.out }, out + GROW * 0.55)
      .to("[data-veil]", { opacity: 0, duration: GROW, ease: GROW_EASE }, out)
      // One move out, straight from the zoom back to its place, as the shape shrinks.
      .to(board, { ...BOARD_HOME, duration: GROW, ease: GROW_EASE, clearProps: "transform,transformOrigin,filter,opacity,willChange" }, out)
      // The last moment: the shape fades into the real card under it.
      .to(ghost, { opacity: 0, duration: 0.1, ease: "none" }, out + GROW - 0.1)
      .to(card, { opacity: 1, duration: 0.1, ease: "none", clearProps: "opacity" }, out + GROW - 0.1);
    // A plain timer, not onComplete (gsap.ts: a busy tab can hold frames back).
    setTimeout(onClose, motionOK() ? (out + GROW) * 1000 : 30);
    settle(root.current, board, card, true);
  };

  // Escape closes the same way; the listener reads the newest `close`.
  const closeNow = useRef(close);
  useEffect(() => {
    closeNow.current = close;
  });
  // The open CV is one step in history, so Back closes it and stays on the view
  // (26 Nov: Back switched the page underneath and left the CV stuck over it).
  // The step carries this preview's own number: the view switcher and a refresh copy
  // history state along, and a bare flag then sent a close back to the job page.
  const step = useRef(0);
  // Back is asked once: a double click on the background otherwise went back two steps.
  const asked = useRef(false);
  const leave = () => {
    if (!step.current || window.history.state?.cv !== step.current) return closeNow.current();
    if (asked.current) return;
    asked.current = true;
    window.history.back();
  };
  useEffect(() => {
    step.current ||= Date.now();
    if (window.history.state?.cv !== step.current) window.history.pushState({ ...window.history.state, cv: step.current }, "");
    const pop = () => closeNow.current();
    const key = (e: KeyboardEvent) => e.key === "Escape" && leave();
    window.addEventListener("popstate", pop);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("popstate", pop);
      window.removeEventListener("keydown", key);
    };
  }, []);

  return createPortal(
    <div ref={root} data-cv-preview className="fixed inset-0 z-[85]">
      <div
        data-veil
        className={
          "absolute inset-0 " +
          (from
            ? // Opened from a card: the dotted canvas shows around the CV, over the
              // softened board (owner, 17 Nov 2026: "show the dotted screen").
              "bg-white/35 [background-image:radial-gradient(circle,var(--board-dot)_1px,transparent_1.5px)] [background-size:var(--board-gap)_var(--board-gap)]"
            : "bg-white/20 backdrop-blur-[6px]")
        }
        onClick={leave}
      />
      <section
        data-frame
        role="dialog"
        aria-modal="true"
        aria-label={`CV of ${name}`}
        className={
          "absolute flex flex-col shadow-[0_-20px_80px_rgba(0,0,0,0.25)] " +
          (full
            ? "inset-0 bg-surface-3"
            : "bg-ink bottom-0 left-[17%] top-[5%] w-[66%] rounded-t-[3.75rem] px-[4%] pt-[max(3.75rem,26px)] " +
              // A phone: the sheet takes the whole width.
              "max-md:left-0 max-md:top-[7%] max-md:w-full max-md:rounded-t-lg max-md:px-2 max-md:pt-12")
        }
      >
        {/* Close (QA 11 Dec 2026: only the full-view button was at the top). */}
        <button
          type="button"
          onClick={leave}
          aria-label="Close the CV"
          title="Close"
          className={"absolute right-[max(1rem,10px)] top-[max(0.9rem,8px)] z-20 flex size-[max(2.25rem,28px)] items-center justify-center rounded-full text-white " + (full ? "bg-ink/70 shadow-float hover:bg-ink" : "bg-white/10 hover:bg-white/20")}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" className="size-[45%]" aria-hidden="true">
            <path d="M6 6l12 12M18 6 6 18" />
          </svg>
        </button>
        {/* Full view and back (QA 11 Dec 2026). */}
        <button
          type="button"
          onClick={() => setFull((f) => !f)}
          aria-label={full ? "Back to the normal view" : "See the CV in full view"}
          title={full ? "Back to the normal view" : "Full view"}
          className={"absolute right-[max(4rem,44px)] top-[max(0.9rem,8px)] z-20 flex size-[max(2.25rem,28px)] items-center justify-center rounded-full text-white " + (full ? "bg-ink/70 shadow-float hover:bg-ink" : "bg-white/10 hover:bg-white/20")}
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-[50%]" aria-hidden="true">
            <path d={full ? "M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" : "M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"} />
          </svg>
        </button>
        {/* The CV scrolls inside the dark frame; the scrollbar sits in the frame's right gutter.
            AURA shares the CV's box, so its chat opens exactly as wide as the CV. */}
        <div className="relative flex min-h-0 flex-1 flex-col">
        {lockedBy ? (
          <div className={"flex min-h-0 flex-1 items-center justify-center px-6 text-center " + (full ? "bg-surface-3" : "rounded-t-[2.6rem] bg-paper max-md:rounded-t-md")}>
            <p className="max-w-md text-body text-ink-2">
              {name} was shortlisted by {lockedBy}. Only they or a TA Lead can open this CV.
            </p>
          </div>
        ) : noCv && !localSrc ? (
          <div className="min-h-0 flex-1 overflow-y-auto rounded-t-[2.6rem] bg-ink max-md:rounded-t-md">
            {/* The same page shape as a CV, with nothing on it yet but the green box. */}
            <div className="relative mx-auto aspect-[595/842] w-full bg-paper">
              <div className="absolute inset-x-0 top-[40%] flex flex-col items-center gap-2 px-6 text-center">
                <span className="flex size-[max(4rem,44px)] items-center justify-center rounded-md bg-surface-2 text-[max(2rem,22px)]" aria-hidden="true">📄</span>
                <p className="text-h3 font-medium text-ink">No CV yet</p>
                <p className="max-w-md text-small text-ink-2">Type the details below - they go into the green box.</p>
              </div>
              {box && <GreenBox box={box} setBox={setBox} put={put} />}
            </div>
          </div>
        ) : shownSrc ? (
          <div className={"min-h-0 flex-1 overflow-hidden " + (full ? "bg-surface-3" : "rounded-t-[2.6rem] bg-ink max-md:rounded-t-md")}>
            {/* Drawn from the click (owner, 17 Nov 2026: no empty dark box first), so it
                is ready as the frame lands. */}
            {/* Full view reads like a browser's PDF view (owner, 11 Dec 2026): the page at a
                readable width in the middle, a light grey around it, scroll down for the rest. */}
            <div className={full ? "mx-auto h-full w-full max-w-[min(100%,58rem,900px)]" : "h-full w-full"}>
              <CvPages key={shownSrc} src={shownSrc} fit="width" calm={from ? (EXPAND + OPEN_GROW) * 1000 + 150 : 0} marks={marks} onMarks={lockedBy ? undefined : changeMarks} overlay={box && <GreenBox box={box} setBox={setBox} put={put} />} />
            </div>
          </div>
        ) : (
        <div className="min-h-0 flex-1 overflow-y-auto [scrollbar-color:#fff_transparent]">
          <article
            data-doc
            className="min-h-full rounded-t-[2.6rem] bg-white pb-[max(3rem,24px)] font-[Arial,Helvetica,sans-serif] text-ink"
          >
            <header className="px-[max(3.6rem,22px)] pt-[max(2.8rem,20px)]">
              <h2 className="text-[max(3.3rem,26px)] font-extrabold uppercase leading-none tracking-tight text-info">
                {name}
              </h2>
              <p className="mt-[max(1.6rem,10px)] text-[max(2rem,17px)] font-bold uppercase text-[#222]">{title}</p>
              <a
                href="#"
                onClick={(e) => e.preventDefault()}
                className="mt-[max(1rem,6px)] inline-flex items-center gap-2 text-[max(1.55rem,14px)] text-info underline underline-offset-4"
              >
                View Design Portfolio
                <svg viewBox="0 0 24 24" fill="none" stroke="#222" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-[1em]" aria-hidden="true">
                  <path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5" />
                </svg>
              </a>
            </header>

            <div className="mt-[max(1.6rem,12px)] flex flex-wrap items-center justify-between gap-x-6 gap-y-3 bg-info-soft px-[max(5rem,24px)] py-[max(1.4rem,12px)] text-[max(1.15rem,12px)] text-[#333]">
              <Contact icon="phone">{SAMPLE.phone}</Contact>
              <Contact icon="mail">{SAMPLE.email}</Contact>
              <Contact icon="in">{SAMPLE.linkedin}</Contact>
              <Contact icon="web">{SAMPLE.site}</Contact>
            </div>

            <Section title="Professional Summary">
              <p className="text-justify">{SAMPLE.summary}</p>
            </Section>

            <Section title="Professional Experience">
              {SAMPLE.jobs.map((j) => (
                <div key={j.role + j.company} className="mb-[max(1.8rem,14px)] last:mb-0">
                  <p className="text-[max(1.5rem,14px)] font-bold text-info">{j.role}</p>
                  <p className="mt-1 font-bold text-info">{j.company}</p>
                  <p className="mt-1 text-[#444]">{j.dates}</p>
                  <ul className="mt-[max(1rem,8px)] list-disc space-y-1 pl-[max(1.8rem,16px)]">
                    {j.points.map((pt) => (
                      <li key={pt}>{pt}</li>
                    ))}
                  </ul>
                </div>
              ))}
            </Section>

            <Section title="Skills">
              <p>{SAMPLE.skills.join("  •  ")}</p>
            </Section>

            <Section title="Education">
              {SAMPLE.education.map((e) => (
                <div key={e.degree}>
                  <p className="font-bold text-info">{e.degree}</p>
                  <p className="mt-1">{e.school}</p>
                  <p className="mt-1 text-[#444]">{e.dates}</p>
                </div>
              ))}
            </Section>
          </article>
        </div>
        )}
        {/* The green box's details, typed (owner, 10 Dec 2026: on every CV, with or
            without a file; the chat is a shortcut, not the only way). */}
        {!lockedBy && (
          <>
            <DetailFields
              key={full ? "full" : "normal"}
              startShut={full}
              content={box?.content ?? held ?? start}
              set={(content) => put(box ? { ...box, content } : runAgent("add the green box", null, content, "").box)}
              room={auraOpen}
              ageFixed={ageFixed}
              status={
                !live || !appId ? null : loadFailed ? (
                  <SaveLine tone="bad" text={loadError ?? "Could not load the saved details, so nothing saves yet."} act={loadError ? undefined : "Try again"} onAct={loadError ? undefined : () => (setLoadFailed(false), setLoadError(null), setLoadTry((n) => n + 1))} />
                ) : !held ? (
                  <SaveLine tone="busy" text="Loading saved details…" />
                ) : saving === "saving" ? (
                  <SaveLine tone="busy" text="Saving…" />
                ) : saving === "failed" ? (
                  <SaveLine tone="bad" text="Not saved." act="Try again" onAct={() => setSaveTick((n) => n + 1)} />
                ) : saving === "saved" ? (
                  <SaveLine tone="ok" text="Saved" />
                ) : null
              }
            />
            <CvAgent open={auraOpen} onClose={() => setAuraOpen(false)} src={shownSrc} start={held ?? start} box={box} setBox={put} onUndo={undo} sampleText={noCv ? "" : sampleText(name, title)} ai={live && !!appId} note={saveNote} reading={live && !!appId && !held} />
          </>
        )}
        </div>
      </section>
      {/* One set beside the CV (owner, 11 Dec 2026): Replace CV, Prepared CV and AURA as
          three round buttons of one size, each named under it. */}
      {!auraOpen && !lockedBy && (
        <div
          data-aura-button
          className={
            "absolute z-10 flex flex-col items-center gap-[max(0.9rem,9px)] " +
            (full ? "bottom-[max(5rem,60px)] right-[max(2.5rem,20px)]" : "bottom-[max(2rem,16px)] left-[calc(83%+max(1.25rem,10px))] max-md:left-auto max-md:right-3")
          }
        >
          {live && appId && saveNote && (
            <p role="status" className="max-w-[14rem] rounded-md bg-white px-3 py-2 text-caption text-ink shadow-float">{saveNote}</p>
          )}
          {live && appId && openingId && (
            <>
              <input ref={cvPick} type="file" accept=".pdf,.doc,.docx" className="hidden" onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (f) void uploadCv(f);
              }} />
              <RoundButton
                label={cvUp ? "Uploading…" : noCv && !localSrc ? "Upload CV" : "Replace CV"}
                onClick={() => cvPick.current?.click()}
                disabled={!!cvUp}
              >
                {cvUp ? (
                  <span aria-hidden="true" className="size-[40%] animate-spin rounded-full border-2 border-white/40 border-t-white" />
                ) : (
                  <RoundIcon d="M12 16V4M7 9l5-5 5 5M5 20h14" />
                )}
              </RoundButton>
            </>
          )}
          {live && appId && box && (
            <RoundButton label="Prepared CV" onClick={downloadPrepared}>
              <RoundIcon d="M12 4v12M7 11l5 5 5-5M5 20h14" />
            </RoundButton>
          )}
          <RoundButton label="Ask AURA" onClick={() => setAuraOpen(true)} aura>
            <Image src="/aura-mark.png" alt="" width={56} height={56} className="size-full" />
          </RoundButton>
        </div>
      )}
    </div>,
    document.body,
  );
}

const NO_DETAILS: BoxContent = { notes: [] };

/** A safety net (1 Dec 2026: now and then the board stayed zoomed and blurred after a
 *  CV closed, until a reload; the cause was not reproduced). Well after a close, with
 *  no other CV open, the board and card are put back and a preview left behind is
 *  hidden so it cannot cover the page. A plain timer: it outlives the preview. */
function settle(mine: HTMLElement | null, board: HTMLElement | null | undefined, card: HTMLElement, closed: boolean) {
  setTimeout(() => {
    if ([...document.querySelectorAll("[data-cv-preview]")].some((el) => el !== mine)) return;
    // Still on the page without having been closed (React re-running effects): leave it.
    if (mine?.isConnected) {
      if (!closed) return;
      mine.style.display = "none";
    }
    gsap.killTweensOf(board ? [board, card] : [card]);
    if (board) gsap.set(board, { clearProps: "transform,transformOrigin,filter,opacity,willChange" });
    gsap.set(card, { clearProps: "opacity" });
  }, SETTLE_MS);
}
/** Longer than the close (0.7 s) and the fade after it. */
const SETTLE_MS = 1600;

/** The grow from a card (seconds), its curve, and where the board goes meanwhile:
 *  it zooms toward you, goes soft and fades back, as the video's diagram does. */
const GROW = 0.55;
/** The opening's timing, one flow from click to CV (owner, 17 Nov 2026: slower, so the
 *  motion reads like a video): the card lifts until EXPAND while its words type in over
 *  TYPE, then grows into the CV over OPEN_GROW, the frame fading in over OPEN_LAND. */
/** When the first line of the card's text rises, and the gap between lines. */
const LINES_AT = 0.3;
const LINE_GAP = 0.11;
/** The board's one zoom, with the pop. */
const ZOOM = 0.75;
const EXPAND = 1.45;
const OPEN_GROW = 0.85;
const OPEN_LAND = 0.3;

/** The copy's text in lines, top to bottom, hidden a little low and soft, for the
 *  timeline to raise one line at a time; and its chips (anything with a background
 *  around its words - CV, Salary, Notice Period, the initials), hidden so their
 *  backgrounds can arrive first, their words held clear until their line comes.
 *  Elements on the same row rise together. The copy is thrown away afterwards. */
function linesOf(ghost: HTMLElement) {
  const own = (el: Element) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
  const textEls = [...ghost.querySelectorAll<HTMLElement>("*")].filter(own);
  const filled = (el: HTMLElement) => {
    const bg = getComputedStyle(el).backgroundColor;
    return bg !== "transparent" && !/rgba\(.*,\s*0\)$/.test(bg);
  };
  const chips = textEls.filter(filled);
  const rows = new Map<number, { els: HTMLElement[]; chips: HTMLElement[] }>();
  for (const el of textEls) {
    const top = Math.round(el.getBoundingClientRect().top / 6);
    const row = rows.get(top) ?? { els: [], chips: [] };
    if (chips.includes(el)) row.chips.push(el);
    else row.els.push(el);
    rows.set(top, row);
  }
  for (const c of chips) {
    c.dataset.ink = getComputedStyle(c).color;
    c.style.color = "transparent";
  }
  gsap.set(chips, { opacity: 0, scale: 0.85 });
  const lines = [...rows.entries()].sort((x, y) => x[0] - y[0]).map(([, r]) => r);
  gsap.set(lines.flatMap((l) => l.els), { opacity: 0, y: 12, filter: "blur(4px)" });
  return { chips, lines };
}

/** How the clicked card lifts: about 1.4 times its size (less if the window is small),
 *  a little up, shifted only as far as needed to stay inside the window. Scaled evenly,
 *  so it stays exactly the card behind, only bigger. */
function liftOf(c: DOMRect): gsap.TweenVars {
  const pad = 16;
  const scale = Math.max(1, Math.min(1.4, (window.innerWidth - pad * 2) / c.width, (window.innerHeight - pad * 2) / c.height));
  const w = c.width * scale;
  const h = c.height * scale;
  const cx = c.left + c.width / 2;
  const cy = c.top + c.height / 2 - 24;
  const x = Math.min(Math.max(cx - w / 2, pad), window.innerWidth - w - pad) + w / 2 - (c.left + c.width / 2);
  const y = Math.min(Math.max(cy - h / 2, pad), window.innerHeight - h - pad) + h / 2 - (c.top + c.height / 2);
  return { scale, x, y, transformOrigin: "50% 50%", boxShadow: "0 24px 60px rgba(0,0,0,0.18)" };
}
const GROW_EASE = "power3.inOut";
// Owner, 17 Nov 2026: the board must zoom in and out more (1.06 was too little), stay
// zoomed while the CV is open, and stay visible beside it under the dotted veil.
// 18 Nov 2026: "the background zoom needs more, more expanded" - 1.18 -> 1.35, over a
// little longer so the bigger move still reads smooth.
// 2 Dec 2026 (new AURA speed): no blur on the board. A filter on the whole zoomed board
// repainted the full screen every frame and dropped frames on ordinary laptops; scale and
// fade stay on the graphics card, and the dotted veil already softens it.
const BOARD_AWAY = { scale: 1.35, opacity: 0.6 };
const BOARD_HOME = { scale: 1, opacity: 1 };

/** The sample CV's words, for asking when there is no file. */
const sampleText = (name: string, title: string) =>
  [
    name,
    title,
    SAMPLE.phone,
    SAMPLE.email,
    SAMPLE.summary,
    ...SAMPLE.jobs.flatMap((j) => [`${j.role}, ${j.company}, ${j.dates}.`, ...j.points]),
    `Skills: ${SAMPLE.skills.join(", ")}.`,
    ...SAMPLE.education.map((e) => `Education: ${e.degree}, ${e.school}, ${e.dates}.`),
  ].join(" ");

/** The CAREER141 box on page 1, sized with the page (its type is in % of the page
 *  width, as the TA System lays it out in points on a 595-point page). Drag it. */
// The green box's details as fields, the name on the field's outline. ponytail: added
// fields show on the box only - the record save (/api/ui/cv-box) has no place for them.
const FIXED: [keyof Omit<BoxContent, "notes" | "extra" | "gender">, string][] = [
  ["designation", "Current designation"],
  ["company", "Current company"],
  ["education", "Education background"],
  ["currentSalary", "Current salary"],
  ["expectedSalary", "Expected salary"],
  ["notice", "Notice period"],
  ["age", "Age"],
];
// The New opening sheet's field (NewOpening.tsx Field): a soft filled box, its name on
// top inside it, a light brand ring while typing - no outline.
const FIELD_BOX = "group flex min-w-0 flex-col gap-0.5 rounded-md bg-canvas px-[max(1rem,10px)] py-[max(0.6rem,7px)] focus-within:ring-2 focus-within:ring-brand/30";
const FIELD_INPUT = "w-full bg-transparent text-small font-medium text-ink outline-none placeholder:font-normal placeholder:text-ink-3";
/** The notes, one per line, in a box as tall as they are (QA 11 Dec 2026: notes had no
 *  field of their own; only the chat could add them). */
function NotesField({ notes, set }: { notes: string[]; set: (n: string[]) => void }) {
  const [text, setText] = useState(notes.join("\n"));
  // Words selected in a note get a small Highlight / Bold bar (16 Dec 2026); a plain
  // click shows nothing. The marks are the email's own: ==highlight== and **bold**.
  const area = useRef<HTMLTextAreaElement>(null);
  const [sel, setSel] = useState<[number, number] | null>(null);
  const readSel = (t: HTMLTextAreaElement) => setSel(t.selectionEnd > t.selectionStart && t.value.slice(t.selectionStart, t.selectionEnd).trim() ? [t.selectionStart, t.selectionEnd] : null);
  const wrap = (mark: "==" | "**") => {
    if (!sel) return;
    let [a, b] = sel;
    // A double-clicked word brings its space along; the mark goes round the word only.
    while (a < b && /\s/.test(shown[a])) a++;
    while (b > a && /\s/.test(shown[b - 1])) b--;
    const v = toggleMark(shown, a, b, mark);
    setText(v);
    set(parse(v));
    setSel(null);
  };
  const on = (m: "==" | "**") => !!sel && isMarked(shown, sel[0] + (shown.slice(sel[0], sel[1]).length - shown.slice(sel[0], sel[1]).trimStart().length), sel[1] - (shown.slice(sel[0], sel[1]).length - shown.slice(sel[0], sel[1]).trimEnd().length), m);
  const parse = (t: string) => t.split("\n").map((l) => l.replace(/^\s*[-•*]\s*/, "").trim()).filter(Boolean);
  // What was typed stays as typed (blank lines while writing); a change from the chat or
  // the box shows here at once.
  const shown = JSON.stringify(parse(text)) === JSON.stringify(notes) ? text : notes.join("\n");
  // The server keeps 20 notes of 300 characters (src/lib/uiCvBox.ts) and cuts the rest.
  const over = notes.length > 20 || notes.some((n) => n.length > 300);
  return (
    <label className={FIELD_BOX + " col-span-full"}>
      <span className="flex items-center gap-1 text-caption text-ink-3">
        Notes · one per line
        {sel && (
          <span role="toolbar" aria-label="Mark the selected words" className="ml-auto flex gap-1">
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => wrap("==")} className="flex items-center gap-1 rounded-sm px-2 py-0.5 font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">
              <span aria-hidden="true" className="size-2.5 rounded-[2px] bg-[#ffd84d]" />
              {on("==") ? "Remove highlight" : "Highlight"}
            </button>
            <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => wrap("**")} className="rounded-sm px-2 py-0.5 font-bold text-ink-2 hover:bg-surface-2 hover:text-ink">
              {on("**") ? "Remove bold" : "Bold"}
            </button>
          </span>
        )}
      </span>
      <textarea
        ref={area}
        onSelect={(e) => readSel(e.currentTarget)}
        onBlur={() => setSel(null)}
        value={shown}
        rows={2}
        onChange={(e) => {
          setText(e.target.value);
          set(parse(e.target.value));
        }}
        placeholder="e.g. Available for interviews after 5pm"
        className={FIELD_INPUT + " max-h-[6lh] resize-none overflow-y-auto [field-sizing:content]"}
      />
      {over && <span role="alert" className="text-caption text-danger">Only 20 lines of 300 characters are saved - shorten these.</span>}
    </label>
  );
}

/** How the details' saving stands, beside their title. */
function SaveLine({ tone, text, act, onAct }: { tone: "ok" | "busy" | "bad"; text: string; act?: string; onAct?: () => void }) {
  return (
    <span role="status" className={"flex items-center gap-1.5 text-caption font-normal " + (tone === "bad" ? "text-danger" : tone === "ok" ? "text-success" : "text-ink-3")}>
      {tone === "busy" ? (
        <span aria-hidden="true" className="size-3 animate-spin rounded-full border-2 border-brand/25 border-t-brand" />
      ) : tone === "ok" ? (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" className="size-3.5" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
      ) : null}
      {text}
      {act && (
        <button type="button" onClick={onAct} className="rounded-full bg-danger-soft px-2 py-0.5 font-medium text-danger hover:bg-danger hover:text-white">
          {act}
        </button>
      )}
    </span>
  );
}

function Field({ label, value, set, onRemove, readOnly, numeric }: { label: string; value: string; set: (v: string) => void; onRemove?: () => void; readOnly?: boolean; numeric?: boolean }) {
  return (
    <label className={FIELD_BOX}>
      <span className="flex items-center gap-1.5 text-caption text-ink-3">
        {label}
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={"Take " + label + " off"}
            title="Take this field off"
            className="ml-auto rounded-full p-0.5 text-ink-3 opacity-0 transition-opacity hover:bg-surface-2 hover:text-ink focus:opacity-100 group-hover:opacity-100 group-focus-within:opacity-100 max-md:opacity-100"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" className="size-3" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        )}
      </span>
      <input
        value={value}
        readOnly={readOnly}
        inputMode={numeric ? "numeric" : undefined}
        maxLength={numeric ? 2 : undefined}
        onChange={(e) => set(numeric ? e.target.value.replace(/\D/g, "") : e.target.value)}
        placeholder="Not given"
        className={FIELD_INPUT + (readOnly ? " cursor-default text-ink-2" : "")}
      />
    </label>
  );
}
function DetailFields({ content, set, room, savedOnly, startShut, status, ageFixed }: { content: BoxContent; set: (c: BoxContent) => void; room: boolean; savedOnly?: boolean; startShut?: boolean; status?: React.ReactNode; ageFixed?: boolean }) {
  const [naming, setNaming] = useState<string | null>(null);
  // Full view starts with the details folded away, so the CV has the room (owner, 11 Dec 2026).
  const [shut, setShut] = useState(!!startShut);
  const extra = content.extra ?? [];
  const add = () => {
    const name = naming?.trim();
    if (name && !FIXED.some(([, l]) => l.toLowerCase() === name.toLowerCase()) && !extra.some((e) => e.name.toLowerCase() === name.toLowerCase()))
      set({ ...content, extra: [...extra, { name, value: "" }] });
    setNaming(null);
  };
  return (
    <div className={"shrink-0 bg-surface px-[max(1.5rem,12px)] pt-[max(0.9rem,8px)] " + (room ? "pb-[max(5.5rem,64px)]" : "pb-[max(1.1rem,10px)]")}>
      <div className="flex items-center justify-between">
        <p className="flex min-w-0 items-center gap-3 text-small font-medium text-ink">
          {savedOnly ? "Candidate details" : "Green box details"}
          {status}
        </p>
        <button type="button" onClick={() => setShut((v) => !v)} aria-expanded={!shut} title={shut ? "Show the details" : "Minimise the details"} className={"flex items-center gap-1.5 rounded-full px-3 py-1 text-caption font-medium " + (shut ? "bg-brand-soft text-brand hover:bg-brand hover:text-white" : "bg-surface-2 text-ink-2 hover:bg-surface-3 hover:text-ink")}>
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" className={"size-3.5 transition-transform " + (shut ? "" : "rotate-180")} aria-hidden="true">
            <path d="M6 15l6-6 6 6" />
          </svg>
          {shut ? "Show" : "Minimise"}
        </button>
      </div>
      {!shut && (
        <div className="mt-2 grid max-h-[min(30vh,240px)] grid-cols-3 gap-2 overflow-y-auto max-md:grid-cols-2">
          {FIXED.map(([k, label]) =>
            k === "age" ? (
              <Field key={k} label={ageFixed ? "Age · from birth date" : content.age && (+content.age < 16 || +content.age > 75) ? "Age · 16 to 75 to save" : label} value={content.age ?? ""} set={(v) => set({ ...content, age: v || undefined })} readOnly={ageFixed} numeric />
            ) : (
              <Field key={k} label={label} value={content[k] ?? ""} set={(v) => set({ ...content, [k]: v || undefined })} />
            ),
          )}
          <label className={FIELD_BOX}>
            <span className="text-caption text-ink-3">Gender</span>
            <select value={content.gender ?? ""} onChange={(e) => set({ ...content, gender: e.target.value || undefined })} className={FIELD_INPUT}>
              <option value="">Not given</option>
              <option>Male</option>
              <option>Female</option>
            </select>
          </label>
          {extra.map((e, i) => (
            <Field
              key={e.name}
              label={e.name}
              value={e.value}
              set={(v) => set({ ...content, extra: extra.map((x, j) => (j === i ? { ...x, value: v } : x)) })}
              onRemove={() => set({ ...content, extra: extra.filter((_, j) => j !== i) })}
            />
          ))}
          <NotesField notes={content.notes} set={(notes) => set({ ...content, notes })} />
          {savedOnly ? null : naming === null ? (
            <button
              type="button"
              onClick={() => setNaming("")}
              className="flex items-center justify-self-start rounded-full px-3 py-1 text-small font-medium text-brand hover:bg-brand-tint hover:text-brand-strong"
            >
              + Add a field
            </button>
          ) : (
            <label className={FIELD_BOX}>
              <span className="text-caption text-ink-3">Field name</span>
              <input
                autoFocus
                value={naming}
                onChange={(e) => setNaming(e.target.value)}
                onBlur={add}
                onKeyDown={(e) => {
                  if (e.key === "Enter") add();
                  if (e.key === "Escape") {
                    e.stopPropagation();
                    setNaming(null);
                  }
                }}
                placeholder="e.g. Visa status, then Enter"
                className={FIELD_INPUT}
              />
            </label>
          )}
        </div>
      )}
    </div>
  );
}

/** The Scoops view's details (10 Dec 2026): the green box's fields that the record keeps, read and
 *  saved through the same /api/ui/cv-box, with no box on the CV. Give it a key per application. */
export function CandidateDetails({ appId, openingId }: { appId: string; openingId: string }) {
  const [content, setContent] = useState<BoxContent | null>(null);
  const [note, setNote] = useState("");
  const [ageFixed, setAgeFixed] = useState(false);
  // What the record holds, to send notes, gender and age only when they change.
  const kept = useRef<BoxContent>({ notes: [] });
  const waiting = useRef<(() => void) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    let off = false;
    const url = `${OLD_SERVER}/api/ui/cv-box?app=${encodeURIComponent(appId)}`;
    void (async () => {
      const got = (await fetch(url, { headers: await cvHeaders(url) }).then((r) => r.json()).catch(() => null)) as { ok?: boolean; content?: RecordBox; ageFromBirth?: boolean; message?: string } | null;
      if (off) return;
      if (got?.ok && got.content) {
        kept.current = fromRecord(got.content);
        setAgeFixed(!!got.ageFromBirth);
        setContent(kept.current);
      } else setNote(got?.message ?? "Could not load the details - check your connection.");
    })();
    return () => {
      off = true;
      // Typed and not yet saved when the TA moves to the next person: saved now.
      clearTimeout(timer.current);
      waiting.current?.();
    };
  }, [appId]);
  const change = (c: BoxContent) => {
    setContent(c);
    const save = async () => {
      waiting.current = null;
      const url = `${OLD_SERVER}/api/ui/cv-box`;
      const res = (await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(await cvHeaders(url)) },
        body: JSON.stringify(boxBody(appId, openingId, c, kept.current)),
      }).then((r) => r.json()).catch(() => null)) as { ok?: boolean; message?: string } | null;
      if (res?.ok) kept.current = c;
      setNote(res?.message ?? "Could not save the details - check your connection.");
    };
    waiting.current = save;
    clearTimeout(timer.current);
    timer.current = setTimeout(save, 1200);
  };
  return (
    <div className="border-t border-border bg-surface">
      {content && <DetailFields content={content} set={change} room={false} savedOnly ageFixed={ageFixed} />}
      {note && <p role="status" className="px-[max(1.5rem,12px)] pb-2 text-caption text-ink-2">{note}</p>}
    </div>
  );
}

function GreenBox({ box, setBox, put }: { box: Box; setBox: (b: Box) => void; put: (b: Box | null) => void }) {
  // Clicked, the box is picked: Escape or Delete takes it off (QA 11 Dec 2026), "undo"
  // in the chat brings it back. A click anywhere else lets go.
  const [picked, setPicked] = useState(false);
  // Double-click to write in the box itself, in its own look (QA 11 Dec 2026: when the
  // chat gets a detail wrong, the TA fixes it by hand). Leaving it, or Ctrl+Enter, keeps
  // the words; Escape puts them back.
  const [editing, setEditing] = useState(false);
  const el = useRef<HTMLDivElement>(null);
  const done = useRef(false);
  useEffect(() => {
    if (!editing) return;
    done.current = false;
    el.current?.focus();
  }, [editing]);
  const keep = (from: HTMLElement) => {
    if (done.current) return;
    done.current = true;
    setEditing(false);
    put({ ...box, content: tidyNotes(fromLines(from.innerText, box.content)) });
  };
  useEffect(() => {
    if (!picked || editing) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== "Escape" && e.key !== "Delete" && e.key !== "Backspace") return;
      if (e.target instanceof Element && e.target.closest("input,textarea,[contenteditable=true]")) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      setPicked(false);
      put(null);
    };
    const away = (e: PointerEvent) => {
      if (!el.current?.contains(e.target as Node)) setPicked(false);
    };
    addEventListener("keydown", key, true);
    addEventListener("pointerdown", away, true);
    return () => {
      removeEventListener("keydown", key, true);
      removeEventListener("pointerdown", away, true);
    };
  }, [picked, editing, put]);
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (editing) return;
    setPicked(true);
    const page = e.currentTarget.parentElement!.getBoundingClientRect();
    const from = { px: e.clientX, py: e.clientY, x: box.x, y: box.y };
    const move = (m: PointerEvent) =>
      setBox({
        ...box,
        x: Math.min(98 - box.w, Math.max(2, from.x + ((m.clientX - from.px) / page.width) * 100)),
        y: Math.min(90, Math.max(1, from.y + ((m.clientY - from.py) / page.height) * 100)),
      });
    const up = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
    };
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  };
  return (
    <div className="pointer-events-none absolute inset-0 [container-type:inline-size]">
      <div
        data-greenbox
        onPointerDown={drag}
        ref={el}
        onDoubleClick={() => setEditing(true)}
        contentEditable={editing}
        suppressContentEditableWarning
        onBlur={(e) => editing && keep(e.currentTarget)}
        onKeyDown={(e) => {
          if (!editing) return;
          if (e.key === "Escape") {
            e.stopPropagation();
            done.current = true;
            setEditing(false);
          }
          if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) keep(e.currentTarget);
        }}
        title={editing ? "Type here. Click away to keep it, Escape to undo" : "Drag to move, double-click to edit, Delete or Escape to take it off"}
        key={editing ? "edit" : JSON.stringify(box.content)}
        style={{ left: `${box.x}%`, top: `${box.y}%`, width: `${box.w}%` }}
        className={"pointer-events-auto absolute touch-none border-[0.25cqw] outline-none " + (editing ? "cursor-text ring-2 ring-brand/40 " : picked ? "cursor-grab ring-2 ring-brand/60 active:cursor-grabbing " : "cursor-grab active:cursor-grabbing ") + " border-paper-ink bg-paper p-[1.35cqw] font-[Arial,Helvetica,sans-serif] text-paper-ink shadow-card"}
      >
        {boxLines(box.content).map((l, i) => (
          <p key={i} className={i === 0 || l === "NOTE:-" ? "text-[1.6cqw] font-bold leading-[2.1cqw]" : "text-[1.43cqw] leading-[2.1cqw]"}>
            {l}
          </p>
        ))}
      </div>
    </div>
  );
}

/** AURA on the CV: say what to do (the green box) or ask about the CV. */
function CvAgent({
  open,
  onClose,
  src,
  start,
  box,
  setBox,
  onUndo,
  sampleText,
  ai,
  note,
  reading,
}: {
  open: boolean;
  onClose: () => void;
  src?: string;
  start: BoxContent;
  box: Box | null;
  setBox: (b: Box | null) => void;
  /** Puts the box back as it was before the last change; false when there is nothing. */
  onUndo?: () => boolean;
  sampleText: string;
  /** Signed in on a real application: what the word rules cannot read goes to AURA (Haiku). */
  ai?: boolean;
  /** The last save of the box's details, as the TA System answered it. */
  note?: string;
  /** The candidate's record is still being read: no box yet, or it would start blank
   *  and save those blanks over the record. */
  reading?: boolean;
}) {
  const ask = useDoorAction(door.cvAsk);
  const [draft, setDraft] = useState("");
  const [talk, setTalk] = useState<{ me: string; aura: string }[]>([]);
  const list = useRef<HTMLDivElement>(null);
  // Closed to the type bar by default, so the whole CV shows (1 Dec 2026, owner: the
  // chat shrank the CV). Maximised, the talk opens over it; minimised, the bar again.
  const [big, setBig] = useState(false);
  // AURA's latest words, and the ones last seen: a dot on Maximise says there are new ones.
  const latest = [talk.length, talk.at(-1)?.aura, note].join("|");
  const [seen, setSeen] = useState(latest);
  const unseen = !big && latest !== seen && talk.at(-1)?.aura !== "…";
  // With the chat closed to its bar, the TA still sees AURA working and what it did
  // (QA 11 Dec 2026: no sign the box was being changed, or that it was done).
  const last = talk.at(-1);
  const busy = last?.aura === "…";
  // The last line hides itself 6 s after AURA answers.
  const [hidden, setHidden] = useState<typeof last>(undefined);
  const quiet = hidden === last;
  useEffect(() => {
    if (!last || last.aura === "…") return;
    const t = setTimeout(() => setHidden(last), 6000);
    return () => clearTimeout(t);
  }, [last]);
  useEffect(() => {
    list.current?.scrollTo({ top: list.current.scrollHeight });
  }, [talk, big]);
  const send = async (words: string) => {
    // No closing full stop (voice typing adds one): it would be written into the box on the CV.
    const t = words.trim().replace(/\.$/, "");
    if (!t) return;
    setDraft("");
    if (/^(undo|undo that|go back|bring (?:it|them|that|the \w+|.*) back|get (?:it|them|that|.*) back|restore|put (?:it|them|that) back)\b/i.test(t)) {
      const ok = onUndo?.();
      setTalk((x) => [...x, { me: t, aura: ok ? "Done - the green box is back as it was before the last change." : "There is nothing to undo yet." }]);
      return;
    }
    const text = src ? await cvText(src).catch(() => "") : sampleText;
    const r = runAgent(t, box, start, text);
    if (reading && r.box !== box) {
      setTalk((x) => [...x, { me: t, aura: "The saved details are still loading - try again in a second. If it says it could not load them, press Try again above." }]);
      return;
    }
    if (!(r.asked && ai)) {
      setBox(r.box);
      setTalk((x) => [...x, { me: t, aura: r.reply }]);
      return;
    }
    // Not a command the rules know: AURA reads it - a change to the box in the TA's
    // own words, or a question answered from the CV's text (ui/cvAgent:ask).
    const n = talk.length;
    setTalk((x) => [...x, { me: t, aura: "…" }]);
    const say = (aura: string) => setTalk((x) => x.map((m, i) => (i === n ? { ...m, aura } : m)));
    const d = (await (ask({ said: t, box: box ? toText(box.content) : null, cvText: text.slice(0, 12000) }) as Promise<CvReply | undefined>).catch(() => undefined));
    if (!d) return say(r.reply);
    if (!d.ok) return say(d.message);
    if (d.kind === "answer") return say(d.say);
    if (reading) return say("I could not read this candidate's record yet. Try again in a moment, or reopen the CV.");
    // AURA is never sent age, gender, education or added fields, so its answer must not drop them.
    const { age, gender, extra, education } = box?.content ?? start;
    const content = tidyNotes({ ...fromRecord(d.content), age, gender, extra, education });
    setBox(box ? { ...box, content } : runAgent("add the green box", null, content, "").box);
    say(d.reply);
  };
  const tries = box
    ? ["Move it to the top left", "Make it wider", "What are their skills?"]
    : ["Add the green box", "What are their skills?", "How many years of experience?"];
  if (!open) return null;
  // The same chat as the Database board (DESIGN.md: the AURA chat bar): AURA's lines
  // beside its mark, the person's in a soft bubble, one-tap chips, the rounded bar.
  const close = (
    <button type="button" onClick={onClose} aria-label="Close AURA" title="Close AURA" className={ROUND}>
      <ChatIcon d="M6 6l12 12M18 6 6 18" />
    </button>
  );
  return (
    <div className={"absolute inset-x-0 bottom-0 z-10 flex flex-col " + (big ? "max-h-[min(85%,640px)] rounded-t-lg bg-surface shadow-float" : "")}>
      {big && (
      <>
      <div className="flex items-center gap-3 px-[max(1.5rem,14px)] pt-[max(1rem,10px)]">
        <Image src="/aura-mark.png" alt="AURA" width={40} height={40} className="size-[max(2.75rem,34px)] rounded-full bg-black" />
        <p className="text-body font-medium text-ink">Tell me what to do on this CV, or ask about it</p>
        <button type="button" onClick={() => (setSeen(latest), setBig(false))} aria-label="Minimise the chat" title="Minimise the chat" aria-expanded className={ROUND + " ml-auto"}>
          <ChatIcon d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7" />
        </button>
        {close}
      </div>
      <div ref={list} className="min-h-0 flex-1 space-y-[max(1rem,10px)] overflow-y-auto px-[max(1.5rem,14px)] py-[max(1rem,10px)] [scrollbar-width:thin]">
        {!talk.length && (
          <p className="text-body text-ink-2">I can add the green box with their details, move it, size it and change what it says - or answer anything from the CV.</p>
        )}
        {note && <p role="status" className="text-caption text-ink-3">{note}</p>}
        {talk.map((m, i) => (
          <div key={i} className="flex flex-col gap-[max(0.6rem,6px)]">
            <p className="max-w-[80%] self-end whitespace-pre-line rounded-lg rounded-br-xs bg-surface-2 px-[max(1.1rem,12px)] py-[max(0.6rem,7px)] text-body text-ink">{m.me}</p>
            <div className="flex items-start gap-[max(0.75rem,8px)]">
              <Image src="/aura-mark.png" alt="" width={40} height={40} className="size-[max(2.25rem,30px)] shrink-0 rounded-full bg-black" />
              {m.aura === "…" ? (
                <p className="flex items-center gap-2 pt-1 text-body text-ink-2"><span aria-hidden="true" className="size-3.5 animate-spin rounded-full border-2 border-brand/25 border-t-brand" />Updating the box…</p>
              ) : (
                <p className="whitespace-pre-line pt-1 text-body text-ink">{m.aura}</p>
              )}
            </div>
          </div>
        ))}
      </div>
      <div className="flex flex-wrap gap-2 px-[max(1.5rem,14px)] pb-[max(0.75rem,8px)]">
        {tries.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => send(t)}
            className="rounded-full border border-border px-3.5 py-1.5 text-small text-ink-2 hover:border-border-strong hover:bg-surface-2 hover:text-ink"
          >
            {t}
          </button>
        ))}
      </div>
      </>
      )}
      {!big && last && !quiet && (
        <p role="status" className="mx-[max(1.5rem,14px)] mb-2 flex items-center gap-2 self-start rounded-full bg-surface px-3 py-1.5 text-small text-ink shadow-float">
          {busy ? <span aria-hidden="true" className="size-3.5 animate-spin rounded-full border-2 border-brand/25 border-t-brand" /> : <span aria-hidden="true" className="size-2 rounded-full bg-brand" />}
          <span className="line-clamp-2">{busy ? "AURA is updating the box…" : last.aura}</span>
        </p>
      )}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          send(draft);
        }}
        className="mx-[max(1.5rem,14px)] mb-[max(1rem,10px)] flex items-center gap-[max(0.75rem,8px)] rounded-xl bg-surface p-2 shadow-float ring-1 ring-border/60 transition-shadow focus-within:ring-2 focus-within:ring-brand/30"
      >
        <textarea
          autoFocus
          rows={1}
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter" || e.shiftKey || e.nativeEvent.isComposing) return;
            e.preventDefault();
            send(draft);
          }}
          placeholder="e.g. add the green box with expected salary 550k"
          aria-label="Tell AURA what to do on this CV (Shift+Enter for a new line)"
          className="max-h-32 min-w-0 flex-1 resize-none bg-transparent px-3 text-body text-ink outline-none [field-sizing:content] placeholder:text-ink-3"
        />
        <MicButton value={draft} onChange={setDraft} />
        {!big && (
          <>
            <button type="button" onClick={() => setBig(true)} aria-label={unseen ? "Maximise the chat - AURA has replied" : "Maximise the chat"} title="Maximise the chat" aria-expanded={false} className={ROUND + " relative"}>
              <ChatIcon d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7" />
              {unseen && <span aria-hidden="true" className="absolute right-0.5 top-0.5 size-2.5 rounded-full bg-brand" />}
            </button>
            {close}
          </>
        )}
        <button
          disabled={!draft.trim() || busy}
          aria-label={busy ? "AURA is working" : "Send"}
          className="flex size-[max(2.5rem,34px)] shrink-0 items-center justify-center rounded-full bg-brand text-white hover:bg-brand-strong disabled:opacity-40"
        >
          {busy ? (
            <span aria-hidden="true" className="size-[45%] animate-spin rounded-full border-2 border-white/40 border-t-white" />
          ) : (
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" className="size-[45%]" aria-hidden="true">
              <path d="M12 19V5M6 11l6-6 6 6" />
            </svg>
          )}
        </button>
      </form>
    </div>
  );
}

/** The round buttons beside the CV, the AURA button's size and look, named under each. */
function RoundButton({ label, onClick, disabled, aura, children }: { label: string; onClick: () => void; disabled?: boolean; aura?: boolean; children: React.ReactNode }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled} title={label} className="group flex flex-col items-center gap-1 disabled:opacity-70">
      <span className={"flex size-[max(4.5rem,54px)] items-center justify-center overflow-hidden rounded-full bg-black text-white shadow-float ring-2 ring-white/15 transition-transform group-hover:scale-105 " + (aura ? "" : "group-hover:bg-ink")}>
        {children}
      </span>
      <span className="rounded-full bg-white px-2 py-0.5 text-caption font-medium text-ink shadow-float">{label}</span>
    </button>
  );
}
const RoundIcon = ({ d }: { d: string }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-[42%]" aria-hidden="true">
    <path d={d} />
  </svg>
);

const ROUND = "flex size-[max(2.25rem,30px)] shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-surface-2 hover:text-ink";
function ChatIcon({ d }: { d: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-1/2" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/** The box as /api/ui/cv-box and ui/cvAgent:ask send it: every field, empty = none. */
type RecordBox = { designation: string; company: string; currentSalary: string; expectedSalary: string; notice: string; notes: string[]; gender?: string; age?: string; education?: string };
type CvReply = { ok: true; kind: "answer"; say: string } | { ok: true; kind: "box"; content: RecordBox; reply: string } | { ok: false; message: string };
const fromRecord = (c: RecordBox): BoxContent => ({
  ...(c.designation ? { designation: c.designation } : {}),
  ...(c.company ? { company: c.company } : {}),
  ...(c.currentSalary ? { currentSalary: c.currentSalary } : {}),
  ...(c.expectedSalary ? { expectedSalary: c.expectedSalary } : {}),
  ...(c.notice ? { notice: c.notice } : {}),
  ...(c.age ? { age: c.age } : {}),
  ...(c.education ? { education: c.education } : {}),
  ...(c.gender ? { gender: c.gender } : {}),
  notes: c.notes,
});
/** What /api/ui/cv-box is sent. Notes, gender and age only when they changed, so the
 *  record's note marks are kept and nothing is cleared by a screen that never had it. */
const boxBody = (appId: string, openingId: string, c: BoxContent, was: BoxContent) => ({
  appId, openingId,
  designation: c.designation ?? "", company: c.company ?? "", currentSalary: c.currentSalary ?? "",
  expectedSalary: c.expectedSalary ?? "", notice: c.notice ?? "",
  ...(JSON.stringify(c.notes) !== JSON.stringify(was.notes) ? { notes: c.notes } : {}),
  ...(c.gender !== was.gender ? { gender: c.gender ?? "" } : {}),
  ...(c.education !== was.education ? { education: c.education ?? "" } : {}),
  // A half-typed age (one digit, or out of range) waits for the rest of it.
  ...(c.age !== was.age && (!c.age || (+c.age >= 16 && +c.age <= 75)) ? { age: c.age ?? "" } : {}),
});
const toText = (c: BoxContent): RecordBox => ({
  designation: c.designation ?? "", company: c.company ?? "", currentSalary: c.currentSalary ?? "",
  expectedSalary: c.expectedSalary ?? "", notice: c.notice ?? "", notes: c.notes,
});

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="mx-[max(3.6rem,22px)] mt-[max(2.2rem,18px)] text-[max(1.3rem,13px)] leading-[1.6]">
      <h3 className="border-y-2 border-info px-[0.75rem] py-[max(0.45rem,4px)] text-[max(1.55rem,14px)] font-bold uppercase text-info">
        {title}
      </h3>
      <div className="px-[0.75rem] pt-[max(1.6rem,12px)]">{children}</div>
    </section>
  );
}

function Contact({ icon, children }: { icon: "phone" | "mail" | "in" | "web"; children: React.ReactNode }) {
  return (
    <span className="flex items-center gap-[max(0.9rem,8px)]">
      <span className="flex size-[max(2.2rem,22px)] shrink-0 items-center justify-center rounded-full bg-ink text-white">
        {icon === "in" ? (
          <span className="text-[0.7em] font-bold">in</span>
        ) : (
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-1/2" aria-hidden="true">
            {icon === "phone" && (
              <path d="M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.1 4.2 2 2 0 0 1 4.1 2h3a2 2 0 0 1 2 1.7c.1.9.4 1.8.7 2.7a2 2 0 0 1-.5 2.1L8 9.8a16 16 0 0 0 6 6l1.3-1.3a2 2 0 0 1 2.1-.4c.9.3 1.8.6 2.7.7a2 2 0 0 1 1.7 2Z" />
            )}
            {icon === "mail" && (
              <>
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <path d="m3 7 9 6 9-6" />
              </>
            )}
            {icon === "web" && (
              <>
                <circle cx="12" cy="12" r="9" />
                <path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18" />
              </>
            )}
          </svg>
        )}
      </span>
      {children}
    </span>
  );
}
