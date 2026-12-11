"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { DUR, EASE, gsap, motionOK, useSwap } from "@/lib/gsap";
import Count from "../../Count";
import { door, jobFromAddress, useDoorMutation, useDoorQuery, useLive, type Answer } from "@/lib/backend";
import { useMe } from "@/lib/role";
import { liveRows, ta, useRows, type State } from "../../strategy/data";

// Under the opening's ATS / Headhunting lists, reached by scrolling (owner's two
// designs, 18 Nov 2026). The rings say how far each target is - done / target, the
// done number big in the middle (owner, 18 Nov: "the / with how many completed, make
// the middle numbers bigger") - and they draw in and count up when they come into view
// (they sit below the fold, so an animation on load was never seen). The Strategies
// card is this opening's own strategies from the Strategy Planner (owner, 18 Nov: "the
// strategies section content needs to change"). Sample numbers until the backend.

/** The opening the page shows (the planner's job id for PGP Glass). */
const JOB = "j1";

/** target null = none set (old AURA: "no target set"); the ring shows the count only. */
type RingData = { label: string; done: number; target: number | null; stroke: string; none?: string };
const RINGS: RingData[] = [
  { label: "CVs Today", done: 4, target: 5, stroke: "stroke-brand-strong" },
  { label: "Position CVs", done: 14, target: 20, stroke: "stroke-warn" },
  { label: "LinkedIn Target", done: 11, target: 15, stroke: "stroke-info" },
];
const pct = (r: RingData) => (r.target ? Math.min(100, Math.round((r.done / r.target) * 100)) : 0);

/** One ring: a thick arc on a faint track, done / target in the middle, the label and
 *  how many are left beside it. */
function Ring({ r }: { r: RingData }) {
  const left = r.target === null ? 0 : Math.max(0, r.target - r.done);
  return (
    <div className="flex min-w-0 items-center gap-[max(2rem,14px)]">
      <span className="relative grid size-[max(13.8rem,104px)] shrink-0 place-items-center">
        <svg viewBox="0 0 120 120" className="absolute inset-0 size-full" aria-hidden="true">
          <circle cx="60" cy="60" r="54" fill="none" strokeWidth="9.5" className="stroke-surface-2" />
          <circle
            data-arc
            data-to={pct(r)}
            cx="60"
            cy="60"
            r="54"
            fill="none"
            strokeWidth="9.5"
            strokeLinecap="round"
            className={r.stroke}
            pathLength={100}
            strokeDasharray={`${pct(r)} 100`}
            transform="rotate(-90 60 60)"
          />
        </svg>
        <span className="relative flex items-baseline gap-[max(0.3rem,2px)] tabular-nums">
          <span data-count={r.done} className="text-[max(3.4rem,26px)] font-semibold leading-none text-ink">
            {r.done}
          </span>
          {r.target !== null && <span className="text-[max(1.35rem,13px)] font-medium text-ink-3">/ {r.target}</span>}
        </span>
      </span>
      <div className="min-w-0">
        <p className="truncate text-h3 font-semibold text-ink">{r.label}</p>
        {r.target === null ? (
          <p className="mt-1 truncate text-small text-ink-3">{r.none ?? "No target set"}</p>
        ) : (
          <>
            <p className="mt-1 truncate text-small text-ink-2">
              {r.done} of {r.target} done
            </p>
            <p className={"truncate text-small " + (left ? "text-ink-3" : "font-medium text-brand-strong")}>
              {left ? `${left} to go` : "Target reached"}
            </p>
          </>
        )}
      </div>
    </div>
  );
}

type Status = Exclude<State, "na"> | "assigned";
const STATUS: Record<Status, { text: string; dot: string }> = {
  done: { text: "Submitted", dot: "bg-brand" },
  working: { text: "In progress", dot: "bg-info" },
  waiting: { text: "Waiting to accept", dot: "bg-warn" },
  assigned: { text: "Assigned", dot: "bg-warn" },
  open: { text: "Not started", dot: "bg-ink-3/60" },
};

/** One strategy card, from the sample planner or from ui/opening:strategies. */
type Card = { key: string; name: string; when: string; state: Status; who: string };

type DoorStrategy = { id: string; name: string; assignedTo: string[]; doneAt: number | null; submittedAt: number | null };
type Summary = Answer<{ opening: { team: { id: string; name: string }[] } }>;
type TargetRow = { userId: string; name: string; cvsPerDay: number | null; linksPerDay: number | null; cvsToday: number; linksToday: number };

// Signed out: the team's targets on the sample opening, kept for the visit so Set targets
// can be tried (11 Dec 2026). The first is the sample TA (Chathura).
let sampleTargets: TargetRow[] = [
  { userId: "s1", name: "Chathura Sampath", cvsPerDay: 3, linksPerDay: 10, cvsToday: 3, linksToday: 6 },
  { userId: "s2", name: "Sanduni Perera", cvsPerDay: 2, linksPerDay: 5, cvsToday: 1, linksToday: 5 },
  { userId: "s3", name: "Sameera Silva", cvsPerDay: null, linksPerDay: null, cvsToday: 0, linksToday: 0 },
];
const sampleSubs = new Set<() => void>();
const setSampleTargets = (rows: TargetRow[]) => ((sampleTargets = rows), sampleSubs.forEach((f) => f()));

/** The opening's targets, live or sample: every TA a lead may see (a TA: own), and who may set them. */
export function useTargets() {
  const live = useLive();
  const me = useMe();
  const job = live ? jobFromAddress() : null;
  const goals = useDoorQuery(door.openingTargets, job ? { openingId: job } : "skip") as Answer<{ rows: TargetRow[]; canSet?: boolean }> | undefined;
  const sample = useSyncExternalStore(
    (f) => (sampleSubs.add(f), () => void sampleSubs.delete(f)),
    () => sampleTargets,
    () => sampleTargets,
  );
  const lead = me.role === "Lead" || me.role === "Admin";
  if (!live) return { live, job, ready: true, rows: lead ? sample : sample.slice(0, 1), canSet: lead };
  return { live, job, ready: !!goals?.ok, rows: goals?.ok ? goals.rows : [], canSet: goals?.ok ? !!goals.canSet : false };
}
const sumOf = (xs: (number | null)[]) => (xs.some((x) => x !== null) ? xs.reduce<number>((n, x) => n + (x ?? 0), 0) : null);
/** All the rows added up, for the rings and the pill. */
const totals = (rows: TargetRow[]) => ({
  cvs: rows.reduce((n, r) => n + r.cvsToday, 0),
  cvsTarget: sumOf(rows.map((r) => r.cvsPerDay)),
  links: rows.reduce((n, r) => n + r.linksToday, 0),
  linksTarget: sumOf(rows.map((r) => r.linksPerDay)),
});

/** The pill at the foot of the lists: today's totals and an arrow down to the targets,
 *  which sit below the fold (owner, 11 Dec 2026: "they only see the first screen"). */
export function TargetsHint() {
  const t = useTargets();
  const btn = useRef<HTMLButtonElement>(null);
  // Owner, 11 Dec 2026: "they can't see the parts under this, they miss it". So the pill
  // is the green action, its arrow bobs every few seconds, and it goes away while the
  // targets are on screen. Once a person has reached them, the bob stops for good.
  const [away, setAway] = useState(false);
  useEffect(() => {
    // A scroll check (capture catches the lists' own scroll box), read on each scroll.
    const check = () => {
      const goal = document.getElementById("opening-targets");
      const shown = !!goal && goal.getBoundingClientRect().top < window.innerHeight * 0.75;
      setAway(shown);
      if (shown) localStorage.setItem("ta-ui:targets-seen", "1");
    };
    check();
    document.addEventListener("scroll", check, { capture: true, passive: true });
    return () => document.removeEventListener("scroll", check, { capture: true });
  }, [t.ready]);
  useEffect(() => {
    const arrow = btn.current?.querySelector("[data-bob]");
    if (!arrow || away || !motionOK() || localStorage.getItem("ta-ui:targets-seen")) return;
    const tl = gsap.timeline({ repeat: -1, repeatDelay: 2.4, delay: 1 });
    tl.to(arrow, { y: 5, duration: DUR.base, ease: EASE.out, yoyo: true, repeat: 3 });
    return () => { tl.kill(); gsap.set(arrow, { y: 0 }); };
  }, [away, t.ready]);
  if (!t.ready) return null;
  const s = totals(t.rows);
  const none = s.cvsTarget === null && s.linksTarget === null;
  return (
    <button
      type="button"
      ref={btn}
      aria-hidden={away}
      tabIndex={away ? -1 : 0}
      onClick={() => document.getElementById("opening-targets")?.scrollIntoView({ behavior: "smooth", block: "start" })}
      className={
        "absolute bottom-[max(0.9rem,10px)] left-1/2 z-10 flex -translate-x-1/2 items-center gap-2 whitespace-nowrap rounded-full px-[max(1.1rem,12px)] py-[max(0.5rem,6px)] text-small shadow-float transition-opacity duration-300 " +
        (away ? "pointer-events-none opacity-0 " : "") +
        (none ? "bg-warn-soft text-warn" : "bg-brand text-white/80 hover:bg-brand-strong")
      }
    >
      {none ? (
        <span className="font-medium">{t.canSet ? "No targets set yet · set them" : "No targets set yet"}</span>
      ) : (
        <>
          <span className="font-medium text-white">Targets today · scroll down</span>
          <span>CVs {s.cvs}/{s.cvsTarget ?? "-"}</span>
          <span aria-hidden="true" className="h-3 w-px bg-white/40" />
          <span>LinkedIn {s.links}/{s.linksTarget ?? "-"}</span>
        </>
      )}
      <svg data-bob viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" className="size-[max(1rem,13px)]" aria-hidden="true">
        <path d="M12 5v14M6 13l6 6 6-6" />
      </svg>
    </button>
  );
}

/** One target as a line: the name, done / target, and a bar that draws in. */
function Meter({ label, done, target }: { label: string; done: number; target: number | null }) {
  return (
    <div className="flex flex-col gap-[max(0.4rem,4px)]">
      <div className="flex items-baseline justify-between gap-2 text-small">
        <span className="text-ink-2">{label}</span>
        {target === null ? (
          <span className="text-ink-3">No target</span>
        ) : (
          <span className="tabular-nums text-ink-3">
            <Count n={done} className="font-medium text-ink" /> / {target}
          </span>
        )}
      </div>
      <span className="h-[max(0.45rem,5px)] overflow-hidden rounded-full bg-surface-3">
        <span className="block h-full rounded-full bg-brand transition-[width] duration-500" style={{ width: `${target ? Math.min(100, Math.round((done / target) * 100)) : 0}%` }} />
      </span>
    </div>
  );
}

/** Where a TA stands today, as a word (guideline 4: show the answer, not the table). */
const standing = (r: TargetRow) =>
  r.cvsPerDay === null && r.linksPerDay === null
    ? { text: "No target", cls: "bg-surface-3 text-ink-3" }
    : r.cvsToday >= (r.cvsPerDay ?? 0) && r.linksToday >= (r.linksPerDay ?? 0)
      ? { text: "Target reached", cls: "bg-success-soft text-success" }
      : { text: "In progress", cls: "bg-info-soft text-info" };

/** Each TA's targets under the rings, one small card each; a lead or admin edits them in
 *  the same cards (Set targets), so nothing moves when the boxes appear. */
function TeamTargets() {
  const t = useTargets();
  const save = useDoorMutation(door.setTargets);
  const [edit, setEdit] = useState<Record<string, { cvs: string; links: string }> | null>(null);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLUListElement>(null);
  useSwap(box, edit ? "edit" : "view");
  if (!t.rows.length) return null;
  const start = () => {
    setSaid(null);
    setEdit(Object.fromEntries(t.rows.map((r) => [r.userId, { cvs: r.cvsPerDay?.toString() ?? "", links: r.linksPerDay?.toString() ?? "" }])));
  };
  const ok = (x: string) => /^\d{1,4}$/.test(x.trim()) && Number(x) <= 1000;
  const submit = async () => {
    if (!edit) return;
    const rows = t.rows.filter((r) => edit[r.userId].cvs.trim() || edit[r.userId].links.trim());
    if (rows.some((r) => !ok(edit[r.userId].cvs) || !ok(edit[r.userId].links))) return setSaid({ ok: false, text: "Type both numbers for each person you set, from 0 to 1000." });
    const out = rows.map((r) => ({ userId: r.userId, cvsPerDay: Number(edit[r.userId].cvs), linksPerDay: Number(edit[r.userId].links) }));
    if (!t.live) {
      setSampleTargets(sampleTargets.map((r) => {
        const n = out.find((x) => x.userId === r.userId);
        return n ? { ...r, cvsPerDay: n.cvsPerDay, linksPerDay: n.linksPerDay } : r;
      }));
      setEdit(null);
      return setSaid({ ok: true, text: "Targets saved (sample). They apply every day until you change them." });
    }
    setBusy(true);
    const r = await (save({ openingId: t.job!, rows: out }) as Promise<{ ok: boolean; message: string }>).catch(() => ({ ok: false, message: "Could not reach the TA System. Try again." }));
    setBusy(false);
    setSaid({ ok: r.ok, text: r.message });
    if (r.ok) setEdit(null);
  };
  const field = (r: TargetRow, k: "cvs" | "links", label: string) => (
    <label className="flex items-center justify-between gap-3 text-small text-ink-2">
      {label}
      <input
        inputMode="numeric"
        aria-label={`${label} for ${r.name}`}
        value={edit![r.userId][k]}
        onChange={(e) => setEdit({ ...edit!, [r.userId]: { ...edit![r.userId], [k]: e.target.value } })}
        onKeyDown={(e) => e.key === "Enter" && void submit()}
        placeholder="-"
        className="h-[max(2.4rem,30px)] w-[max(5.5rem,64px)] rounded-sm border border-border bg-surface px-3 text-right text-body tabular-nums text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
      />
    </label>
  );
  return (
    <div className="col-span-full border-t border-border pt-[max(1.8rem,16px)]">
      <div className="mb-[max(1rem,10px)] flex items-center gap-3">
        <p className="flex-1 text-caption font-medium uppercase text-ink-3">{t.canSet ? "Each TA today" : "Your targets today"}</p>
        {t.canSet && !edit && (
          <button type="button" onClick={start} className="rounded-full bg-surface-2 px-[max(1.1rem,12px)] py-[max(0.45rem,5px)] text-small font-medium text-ink hover:bg-surface-3">
            Set targets
          </button>
        )}
      </div>
      <ul ref={box} className="grid grid-cols-1 gap-[max(0.9rem,8px)] sm:grid-cols-2 xl:grid-cols-3">
        {t.rows.map((r) => {
          const st = standing(r);
          return (
            <li key={r.userId} className="flex flex-col gap-[max(0.9rem,8px)] rounded-md bg-surface-2 px-[max(1.25rem,12px)] py-[max(1.1rem,10px)]">
              <div className="flex items-center gap-2">
                <span className="min-w-0 flex-1 truncate text-body font-medium text-ink">{r.name}</span>
                {!edit && <span className={"shrink-0 rounded-full px-2.5 py-0.5 text-caption font-medium " + st.cls}>{st.text}</span>}
              </div>
              {edit ? (
                <>
                  {field(r, "cvs", "CVs per day")}
                  {field(r, "links", "LinkedIn per day")}
                </>
              ) : (
                <>
                  <Meter label="CVs" done={r.cvsToday} target={r.cvsPerDay} />
                  <Meter label="LinkedIn" done={r.linksToday} target={r.linksPerDay} />
                </>
              )}
            </li>
          );
        })}
      </ul>
      <div className="mt-[max(1rem,10px)] flex min-h-[max(2.6rem,32px)] items-center gap-3">
        {said && <p className={"flex-1 text-small " + (said.ok ? "text-ink-2" : "text-danger")}>{said.text}</p>}
        {edit && (
          <div className="ml-auto flex gap-2">
            <button type="button" onClick={() => (setEdit(null), setSaid(null))} className="rounded-full px-[max(1.1rem,12px)] py-[max(0.5rem,6px)] text-small text-ink-2 hover:bg-surface-2 hover:text-ink">
              Cancel
            </button>
            <button type="button" disabled={busy} onClick={() => void submit()} className="rounded-full bg-brand px-[max(1.4rem,14px)] py-[max(0.5rem,6px)] text-small font-medium text-white hover:bg-brand-strong disabled:opacity-50">
              {busy ? "Saving…" : "Save targets"}
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

const dayOf = (ms: number) => new Date(ms).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

export default function OpeningCards() {
  const ref = useRef<HTMLDivElement>(null);
  const live = useLive();
  const job = live ? jobFromAddress() : null;
  const sum = useDoorQuery(door.summary, job ? { openingId: job } : "skip") as Summary | undefined;
  const real = useDoorQuery(door.strategies, job ? { openingId: job } : "skip") as Answer<{ rows: DoorStrategy[] }> | undefined;
  const tg = useTargets();
  const sample = liveRows(useRows(), JOB);
  // Signed in (R5, 21 Nov): the old Overview's targets - today's shortlisted CVs and added
  // LinkedIn links against the daily targets of the TAs this person may see (a TA: own) -
  // Position CVs has no old read or target, so it is not shown signed in.
  const tt = totals(tg.rows);
  const cvRing: RingData = { label: "CVs Today", done: tt.cvs, target: tt.cvsTarget, stroke: "stroke-brand-strong" };
  const liRing: RingData = { label: "LinkedIn Target", done: tt.links, target: tt.linksTarget, stroke: "stroke-info" };
  // Signed out the rings follow the sample team's targets, so Set targets shows its effect.
  const rings: RingData[] | null = !live ? [cvRing, RINGS[1], liRing] : tg.ready && sum?.ok ? [cvRing, liRing] : null;
  const team = new Map((sum?.ok ? sum.opening.team : []).map((t) => [t.id, t.name.split(" ")[0]]));
  const rows: Card[] = live
    ? (real?.ok ? real.rows : []).map((r) => ({
        key: r.id,
        name: r.name,
        when: r.doneAt ? `Done ${dayOf(r.doneAt)}` : "No day set",
        state: r.submittedAt ? "done" : r.doneAt ? "working" : r.assignedTo.length ? "assigned" : "open",
        who: r.assignedTo.length ? r.assignedTo.map((id) => team.get(id) ?? "a teammate").join(", ") : "No one yet",
      }))
    : sample.map((x) => ({
        key: x.name,
        name: x.name,
        when: x.state === "done" && x.done ? `Done ${x.done}` : x.when ? `Due ${x.when}` : "No day set",
        state: x.state as Exclude<State, "na">,
        who: (x.ta && ta(x.ta)?.first) || "No one yet",
      }));
  const submitted = rows.filter((x) => x.state === "done").length;
  // The cards can arrive after the first draw (the live read): set up again when they change.
  const sig = rows.map((r) => r.key + r.state).join("|") + "|" + (rings ?? []).map((r) => `${r.done}/${r.target}`).join(",");

  // Draw in when the cards come into view, once: arcs from nothing, numbers counting
  // up, strategy cards rising one after another. Start states set first, then tweened
  // (no useGSAP - the 14 Nov rule).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const arcs = el.querySelectorAll<SVGElement>("[data-arc]");
    const nums = el.querySelectorAll<HTMLElement>("[data-count]");
    const cards = el.querySelectorAll<HTMLElement>("[data-strategy]");
    gsap.set(arcs, { attr: { "stroke-dasharray": "0 100" } });
    nums.forEach((n) => (n.textContent = "0"));
    gsap.set(cards, { opacity: 0, y: 14 });
    const tl = gsap.timeline({ paused: true, defaults: { ease: EASE.out } });
    arcs.forEach((a, i) => tl.to(a, { attr: { "stroke-dasharray": `${a.dataset.to} 100` }, duration: 1.1, ease: "power2.out" }, i * 0.08));
    nums.forEach((n, i) => {
      const box = { v: 0 };
      tl.to(box, { v: Number(n.dataset.count), duration: 1.1, ease: "power2.out", onUpdate: () => void (n.textContent = String(Math.round(box.v))) }, i * 0.08);
    });
    tl.to(cards, { opacity: 1, y: 0, duration: DUR.slow, stagger: 0.06 }, 0.25);
    const seen = new IntersectionObserver((es) => es.some((e) => e.isIntersecting) && tl.play(), { threshold: 0.3 });
    seen.observe(el);
    return () => {
      seen.disconnect();
      // Never left at zero or hidden.
      tl.progress(1).kill();
    };
  }, [sig, live]);

  return (
    <div ref={ref} className="mt-[max(1rem,10px)] flex shrink-0 flex-col gap-[max(1rem,10px)]">
      {/* Signed in the rings wait for the real read (ui/opening:targets + the summary). */}
      {rings && <section id="opening-targets" aria-label="Targets" className={"grid scroll-mt-4 grid-cols-1 gap-6 rounded-lg bg-white px-[max(4rem,20px)] py-[max(5rem,22px)] " + (rings.length === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3")}>
        {rings.map((r) => (
          <Ring key={r.label} r={r} />
        ))}
        <TeamTargets />
      </section>}
      <section aria-labelledby="opening-strategies" className="rounded-lg bg-white px-[max(2.25rem,16px)] pb-[max(3.4rem,20px)] pt-[max(3.6rem,20px)]">
        <div className="flex items-baseline justify-between gap-4">
          <h2 id="opening-strategies" className="text-h3 font-semibold text-ink">
            Strategies
          </h2>
          {rows.length > 0 && (
            <p className="text-small text-ink-2">
              <b className="font-semibold text-ink">{submitted}</b> of {rows.length} submitted
            </p>
          )}
        </div>
        {rows.length ? (
          <div className="mt-[max(2.3rem,14px)] grid grid-cols-1 gap-[max(1.45rem,10px)] sm:grid-cols-2 md:grid-cols-4">
            {rows.map((x) => {
              const s = STATUS[x.state];
              return (
                <article key={x.key} data-strategy className="flex min-w-0 flex-col rounded-lg border border-border bg-white px-[max(1.6rem,14px)] py-[max(1.4rem,12px)]">
                  <p className="truncate text-small text-ink-3">{x.when}</p>
                  <h3 className="mt-[max(1rem,8px)] line-clamp-2 text-body font-semibold text-ink">{x.name}</h3>
                  <div className="mt-auto flex items-center justify-between gap-3 pt-[max(1.6rem,12px)] text-small">
                    <span className="flex min-w-0 items-center gap-2 text-ink-2">
                      <span className={"size-2 shrink-0 rounded-full " + s.dot} aria-hidden="true" />
                      <span className="truncate">{s.text}</span>
                    </span>
                    <span className="shrink-0 truncate text-ink-3">{x.who}</span>
                  </div>
                </article>
              );
            })}
          </div>
        ) : live && !real ? (
          <div className="shimmer mt-4 h-[max(6rem,60px)] rounded-lg" />
        ) : (
          <p className="mt-4 text-small text-ink-3">No strategies planned for this job yet. A TA Lead plans them in the Strategy Planner.</p>
        )}
      </section>
    </div>
  );
}
