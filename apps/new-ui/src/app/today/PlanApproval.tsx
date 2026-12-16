"use client";

// AURA's day plan, phase 1 (owner 19 Nov 2026, docs/AURA-DAY-AGENT.md): under AURA's
// latest plan card the TA presses "Approve this plan"; from then the plan is the
// day's plan - each task ticked off here, skipped with a reason, and the day closed
// with what is open carried to tomorrow (never marked done).
// Signed in, the plan lives in the backend (ui/plan) and approving is refused until
// Start workday (Decision 2). Signed out (the sample), the same flow runs in this tab.
// Reminders come in phase 2, changing the plan by chat in phase 3.

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { door, useDoorAction, useDoorMutation, useDoorQuery } from "@/lib/backend";
import { useSignedInPerson } from "@/lib/role";
import { petSay } from "@/lib/pet";
import { DUR, EASE, gsap } from "@/lib/gsap";
import { short, type DayPosition, type Plan, type Step } from "./plan";
import { askForPopups } from "../PlanReminders";
import MicButton from "../MicButton";

type TaskState = "planned" | "doing" | "done" | "skipped" | "carried";
type Task = { key: string; title: string; kind: string; jobId: string | null; startMin: number; minutes: number; priority: string; state: TaskState; reason: string | null; doneBy?: "system" | "ta" | null };
type DayPlanView = { state: "draft" | "approved" | "closed"; finishMin: number; tasks: Task[]; tally: { done: number; of: number; open: number }; summary?: string | null; pending?: string[]; canUndo?: boolean };
/** What the last plan left open (phase 5), offered first in today's draft. */
type Carried = { key: string; title: string; detail: string | null; kind: string; jobId: string | null; minutes: number; priority: string; when?: string };
// Signed out: the two tasks the design shows as still pending.
const SAMPLE_CARRIED: { from: string | null; tasks: Carried[] } = {
  from: null,
  tasks: [
    { key: "p1", title: "Follow up on candidate availability", detail: null, kind: "follow_up", jobId: null, minutes: 30, priority: "normal", when: "Yesterday" },
    { key: "p2", title: "Confirm interview feedback", detail: null, kind: "interview", jobId: null, minutes: 30, priority: "normal", when: "2 days ago" },
  ],
};
type Answer = { ok: true; message: string } | { ok: false; message: string };

/** Minutes after the TA's midnight as 12-hour time (3 Dec 2026, owner): 545 -> "9:05 AM", 900 -> "3 PM". */
export const hm = (min: number) => `${Math.floor(min / 60) % 12 || 12}${min % 60 ? `:${String(min % 60).padStart(2, "0")}` : ""} ${Math.floor(min / 60) % 24 < 12 ? "AM" : "PM"}`;
/** AURA's plan writes "2:30" for half past two in the afternoon; the day runs 7:00-19:00. */
const minutesOf = (at: string) => {
  const [h, m] = at.split(":").map(Number);
  return ((h < 7 ? h + 12 : h) * 60 + (m || 0)) | 0;
};
/** What kind of work a step is, from its words (the plan's own wording, plan.ts). */
function kindOf(s: Step): string {
  const w = s.what.toLowerCase();
  if (/\beod\b|end of day/.test(w)) return "eod_email";
  if (/midday/.test(w)) return "midday_email";
  if (/interview/.test(w)) return "interview";
  if (/director review/.test(w)) return "director_review";
  if (/strateg/.test(w)) return "strategy";
  if (/chase|follow/.test(w)) return "follow_up";
  if (/review|suggestion|cv/.test(w)) return "cv_review";
  if (/sourc|search|linkedin/.test(w)) return "sourcing";
  return "other";
}
/** AURA's plan as tasks, in order; each step runs until the next one starts (the
 *  last one, the EOD, 30 minutes). A step's `minutes` is its start (plan.ts). */
export function toTasks(plan: Plan, positions: DayPosition[], live: boolean) {
  const starts = plan.steps.map((s) => (Number.isFinite(s.minutes) ? s.minutes : minutesOf(s.at)));
  return plan.steps.map((s, i) => {
    const pos = s.where ? positions.find((p) => short(p) === s.where || p.title === s.where) : undefined;
    const next = starts[i + 1];
    const gap = next !== undefined && next > starts[i] ? next - starts[i] : 30;
    const minutes = Math.min(480, Math.max(5, s.length && s.length > 0 ? Math.min(s.length, gap) : gap));
    return {
      key: `t${i + 1}`,
      title: s.what.slice(0, 120),
      kind: kindOf(s),
      // Sample positions have sample ids the backend does not know.
      jobId: live && pos ? pos.id : undefined,
      startMin: starts[i],
      minutes,
      priority: s.tone === "brand" ? "high" : "normal",
    };
  });
}

// Signed out: the sample plan, for this tab only.
let sample: DayPlanView | null = null;
const subs = new Set<() => void>();
const setSample = (p: DayPlanView | null) => {
  sample = p;
  subs.forEach((f) => f());
};
const tallyOf = (tasks: Task[]) => {
  const counted = tasks.filter((t) => t.state !== "skipped");
  return { done: counted.filter((t) => t.state === "done").length, of: counted.length, open: counted.filter((t) => t.state === "planned" || t.state === "doing").length };
};

export function useDayPlan() {
  const live = useSignedInPerson() !== null;
  const read = useDoorQuery(door.planToday, live ? {} : "skip") as { ok: true; plan: DayPlanView | null; carried?: { from: string | null; tasks: Carried[] } } | { ok: false; message: string } | undefined;
  const local = useSyncExternalStore(
    (f) => {
      subs.add(f);
      return () => void subs.delete(f);
    },
    () => sample,
    () => null,
  );
  const saveDraft = useDoorMutation(door.planSaveDraft);
  const approveIt = useDoorMutation(door.planApprove);
  const replanIt = useDoorMutation(door.planReplan);
  const setTaskIt = useDoorMutation(door.planSetTask);
  const closeIt = useDoorMutation(door.planClose);
  const snoozeIt = useDoorMutation(door.planSnooze);
  const approveUpdate = useDoorMutation(door.planApproveChanges);
  const keepIt = useDoorMutation(door.planKeep);
  const undoIt = useDoorMutation(door.planUndo);
  const undo = async (): Promise<Answer> => (live ? ((await undoIt({})) as Answer) : { ok: false, message: "Undo works when you are signed in." });
  const decide = async (take: boolean): Promise<Answer> => (await (take ? approveUpdate({}) : keepIt({}))) as Answer;
  const plan = live ? (read?.ok ? read.plan : null) : local;

  const carried = !live ? SAMPLE_CARRIED : read?.ok ? read.carried ?? null : null;
  const approve = async (planned: ReturnType<typeof toTasks>, keep: Carried[] = []): Promise<Answer> => {
    // Kept leftovers go after the last task that is not an email, one after another.
    const work = planned.filter((t) => t.kind !== "midday_email" && t.kind !== "eod_email");
    let at = work.length ? Math.max(...work.map((t) => t.startMin + t.minutes)) : 9 * 60;
    const extra = keep.map((c, i) => {
      const t = { key: `c${i + 1}`, title: c.title, detail: c.detail ?? undefined, kind: c.kind, jobId: c.jobId ?? undefined, startMin: Math.min(at, 23 * 60), minutes: c.minutes, priority: c.priority };
      at += c.minutes;
      return t;
    });
    const tasks = [...planned, ...extra].sort((a, b) => a.startMin - b.startMin);
    if (!live) {
      const t: Task[] = tasks.map((x) => ({ ...x, jobId: null, state: "planned", reason: null }));
      setSample({ state: "approved", finishMin: 17 * 60, tasks: t, tally: tallyOf(t) });
      return { ok: true, message: "Plan approved. AURA will keep you on it." };
    }
    const saved = (await saveDraft({ tasks })) as Answer;
    if (!saved.ok) return saved;
    return (await approveIt({})) as Answer;
  };
  // A fresh plan over today's approved one (16 Dec 2026): done tasks stay, the open ones
  // are replaced, the plan stays approved (ui/plan:replan).
  const replan = async (planned: ReturnType<typeof toTasks>): Promise<Answer> => {
    if (!live) {
      const done = (sample?.tasks ?? []).filter((x) => x.state !== "planned" && x.state !== "doing");
      const t: Task[] = [...done, ...planned.map((x) => ({ ...x, key: `r-${x.key}`, jobId: null, state: "planned" as const, reason: null }))].sort((a, b) => a.startMin - b.startMin);
      setSample({ state: "approved", finishMin: sample?.finishMin ?? 17 * 60, tasks: t, tally: tallyOf(t) });
      return { ok: true, message: "Plan updated for the rest of today." };
    }
    return (await replanIt({ tasks: planned })) as Answer;
  };
  const setTask = async (key: string, state: TaskState, reason?: string): Promise<Answer> => {
    if (!live) {
      if (!sample) return { ok: false, message: "There is no plan for today." };
      const t = sample.tasks.map((x) => (x.key === key ? { ...x, state, reason: state === "skipped" ? reason ?? null : null } : x));
      setSample({ ...sample, tasks: t, tally: tallyOf(t) });
      return { ok: true, message: "Saved." };
    }
    return (await setTaskIt({ key, state, reason })) as Answer;
  };
  const close = async (): Promise<Answer> => {
    if (!live) {
      if (!sample) return { ok: false, message: "There is no plan for today." };
      const open = sample.tasks.filter((x) => x.state === "planned" || x.state === "doing").length;
      const t = sample.tasks.map((x) => (x.state === "planned" || x.state === "doing" ? { ...x, state: "carried" as const } : x));
      const done = t.filter((x) => x.state === "done").length;
      const summary = `${done} of ${t.filter((x) => x.state !== "skipped").length} done. ${open ? `${open} carried to tomorrow.` : "Nothing carried to tomorrow."}`;
      setSample({ ...sample, state: "closed", tasks: t, tally: tallyOf(t), summary });
      return { ok: true, message: open ? `Plan closed. ${open} open ${open === 1 ? "task carries" : "tasks carry"} to tomorrow.` : "Plan closed. Everything is done." };
    }
    return (await closeIt({})) as Answer;
  };
  // Reminders run in the backend, so quieting them is for a signed-in plan only.
  const snooze = async (key: string | undefined, minutes: number): Promise<Answer> =>
    live ? ((await snoozeIt({ key, minutes })) as Answer) : { ok: true, message: "Reminders run when you are signed in." };
  // AURA's plan kept as today's draft as soon as it is shown (3 Dec 2026): before, nothing
  // was saved until Approve, so the "not approved yet" nudge an hour after Start never came
  // and a reload lost the plan. Only while there is no approved plan; never overwrites one.
  const keepDraft = async (planned: ReturnType<typeof toTasks>) => {
    if (live && (!plan || plan.state === "draft")) await saveDraft({ tasks: planned }).catch(() => undefined);
  };
  return { live, plan, carried, loading: live && read === undefined, approve, replan, setTask, close, snooze, decide, keepDraft, undo };
}

const BTN_DARK = "flex h-[max(2.75rem,36px)] items-center gap-2 rounded-full bg-ink px-[max(1.25rem,14px)] text-[14.5px] font-medium text-white transition-colors hover:bg-black disabled:opacity-50";
const BTN_LINE = "flex h-[max(2.75rem,36px)] items-center rounded-full border border-border-strong px-[max(1.25rem,14px)] text-[14.5px] font-medium text-ink transition-colors hover:bg-surface-2";

/** How long ago the last plan was, in the pending card's words. */
function ago(from: string | null | undefined) {
  const days = Math.round((Date.parse(new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Colombo" })) - Date.parse(from ?? "")) / 86_400_000);
  return days === 1 ? "Yesterday" : days > 1 ? `${days} days ago` : "Earlier";
}
const SECTIONS = [["Morning", 0], ["Midday", 12 * 60], ["Afternoon", 14 * 60]] as const;
const ampm = (min: number) => `${Math.floor(min / 60) % 12 || 12}:${String(min % 60).padStart(2, "0")} ${min < 12 * 60 ? "am" : "pm"}`;
const ACT = "flex items-center rounded-full px-[max(0.946rem,12px)] py-[max(0.526rem,6px)] text-[11.5px] font-medium leading-[1.5] transition-colors disabled:opacity-50";

/** AURA's latest plan as the "One-day planner" (owner's Figma T3, 1739:197): what is
 *  still pending, the day in three parts, Approve / Change something. Once approved,
 *  the ticking card takes its place. Sizes are the 1920 frame's px in rem. */
export default function PlanApproval({ plan, positions, latest, onChange, onUsed }: { plan: Plan; positions: DayPosition[]; latest: boolean; onChange: () => void; onUsed?: () => void }) {
  const { live, plan: day, carried, loading, approve, replan, keepDraft } = useDayPlan();
  const [busy, setBusy] = useState(false);
  // The latest plan AURA wrote is saved as the draft once, when it first shows.
  const kept = useRef(false);
  const draftable = latest && live && !loading && (!day || day.state === "draft");
  useEffect(() => {
    if (!draftable || kept.current) return;
    kept.current = true;
    void keepDraft(toTasks(plan, positions, true));
  }, [draftable, keepDraft, plan, positions]);
  const [said, setSaid] = useState<string | null>(null);
  const [dropped, setDropped] = useState<Set<string>>(() => new Set());
  const [flipped, setFlipped] = useState<Set<string>>(() => new Set());
  if (loading) return null;
  // A re-plan over today's approved plan shows as a plan to use; anything else once approved is the ticking card.
  const replacing = !!plan.replace && !!day && day.state !== "draft";
  if (latest && day && day.state !== "draft" && !replacing) return <DayPlanCard />;
  const left = latest && !replacing ? carried?.tasks ?? [] : [];
  const steps = plan.steps.map((s) => ({ ...s, start: Number.isFinite(s.minutes) ? s.minutes : minutesOf(s.at) }));
  const parts = SECTIONS.map(([name, from], i) => ({ name, rows: steps.filter((s) => s.start >= from && s.start < (SECTIONS[i + 1]?.[1] ?? Infinity)) })).filter((p) => p.rows.length);
  return (
    <div className={"rounded-[max(1.625rem,18px)] border border-border bg-surface px-[max(1.5rem,12px)] py-[max(1.25rem,12px)] " + (latest ? "" : "opacity-60")}>
      <div className="flex flex-wrap items-center gap-x-3 pb-[max(0.5rem,6px)]">
        <div className="flex min-w-0 flex-1 flex-col gap-[max(0.25rem,3px)]">
          <h2 className="text-[17px] font-medium leading-[1.444] tracking-[-0.006em] text-ink">One-day planner</h2>
          <p className="text-[13.5px] leading-[1.5] text-ink-3">Pending tasks and today&rsquo;s activities, together.</p>
        </div>
        <p className="text-[12.5px] leading-[1.615] text-ink">
          {left.length ? `${left.length} pending · ` : ""}{steps.length} planned
        </p>
      </div>

      {left.length > 0 && (
        <div className="mb-[max(1.1875rem,12px)] rounded-md bg-pending px-[max(1.25rem,12px)] pb-[max(1.0625rem,10px)] pt-[max(0.8125rem,9px)]">
          <div className="flex items-center justify-between gap-3 leading-[1.4]">
            <p className="text-[13.5px] font-semibold text-warn">Pending from previous days</p>
            <p className="text-[12px] font-medium text-ink">{left.length} {left.length === 1 ? "task" : "tasks"}</p>
          </div>
          <ul className="mt-[max(0.75rem,8px)] grid grid-cols-2 gap-[max(1.5625rem,10px)] max-md:grid-cols-1">
            {left.map((c) => {
              const on = !dropped.has(c.key);
              return (
                <li key={c.key}>
                  <button
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    title={on ? "Kept in today's plan. Press to leave it out." : "Left out. Press to keep it."}
                    onClick={() => setDropped((d) => { const n = new Set(d); if (on) n.add(c.key); else n.delete(c.key); return n; })}
                    className={"flex h-full w-full items-start gap-[max(0.8125rem,9px)] rounded-[max(0.6875rem,9px)] border-[0.5px] border-warn px-[max(0.75rem,8px)] py-[max(0.4375rem,6px)] text-left leading-[1.4] " + (on ? "" : "opacity-50")}
                  >
                    <span aria-hidden="true" className="mt-[max(0.44rem,5px)] size-[max(0.625rem,8px)] shrink-0 rounded-full border-[1.5px] border-warn" />
                    <span className="min-w-0">
                      <span className={"block text-[13.5px] font-medium text-ink " + (on ? "" : "line-through")}>{c.title}</span>
                      <span className="block text-[12px] text-warn">{c.when ?? ago(carried?.from)}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      <div className="rounded-md border border-border bg-planner px-[max(1.75rem,12px)] py-[max(1rem,10px)]">
        {parts.map((p) => {
          const open = !flipped.has(p.name);
          return (
            <section key={p.name}>
              <button
                type="button"
                aria-expanded={open}
                onClick={() => setFlipped((f) => { const n = new Set(f); if (!n.delete(p.name)) n.add(p.name); return n; })}
                className="flex w-full items-center gap-[max(1rem,10px)] py-[max(0.75rem,8px)] text-left"
              >
                <span aria-hidden="true" className="flex size-[max(1.375rem,18px)] shrink-0 items-center justify-center rounded-full bg-brand text-white">
                  <svg {...ICON} className="size-1/2"><path d="m5 12.5 4.5 4.5L19 7.5" /></svg>
                </span>
                <span className="min-w-[86px] shrink-0 text-[14.5px] font-medium text-ink">{p.name}</span>
                <span aria-hidden="true" className="h-px flex-1 bg-border" />
                <span aria-hidden="true" className="ml-[max(0.5rem,4px)] flex size-[max(1.9375rem,24px)] shrink-0 items-center justify-center rounded-full border border-border bg-surface text-ink-2">
                  <svg {...ICON} className={"size-[45%] " + (open ? "rotate-180" : "")}><path d="m6 9 6 6 6-6" /></svg>
                </span>
              </button>
              {open && (
                <ol className="pl-[max(2.375rem,24px)] pr-[max(1.5rem,0px)] max-md:pl-0">
                  {p.rows.map((s) => {
                    const row = (
                      <>
                        <span className="min-w-0 flex-1">{s.what}</span>
                        {left.some((c) => c.title === s.what) && (
                          <span className="shrink-0 rounded-full bg-success-soft px-[max(0.704rem,8px)] py-[max(0.293rem,3px)] text-[12px] font-medium text-success">Yesterday Pending</span>
                        )}
                        <span className="shrink-0 text-[13.5px] tabular-nums text-ink-3">{ampm(s.start)}</span>
                      </>
                    );
                    const cls = "flex items-center gap-3 py-[max(0.625rem,7px)] text-[14.5px] leading-[1.5] text-ink";
                    return (
                      <li key={s.at + s.what} data-step className="border-b border-border">
                        {s.href ? (
                          <Link href={s.href} title={s.where ? `Open ${s.where}` : undefined} className={cls + " hover:text-brand"}>{row}</Link>
                        ) : (
                          <div className={cls}>{row}</div>
                        )}
                      </li>
                    );
                  })}
                </ol>
              )}
            </section>
          );
        })}
      </div>

      {latest && (
        <div data-plan-act className="mt-[max(0.875rem,10px)] flex flex-wrap items-center justify-end gap-[max(0.526rem,6px)]">
          {said && <p role="status" className="mr-auto text-[12.5px] text-warn">{said}</p>}
          <button
            type="button"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              askForPopups();
              const a = replacing ? await replan(toTasks(plan, positions, live)) : await approve(toTasks(plan, positions, live), left.filter((c) => !dropped.has(c.key)));
              setBusy(false);
              setSaid(a.ok ? null : a.message);
              petSay(a.ok ? "done" : "failed", a.message);
              if (a.ok && replacing) onUsed?.();
            }}
            className={ACT + " border border-ink bg-ink text-surface"}
          >
            {busy ? (replacing ? "Updating…" : "Approving…") : replacing ? "Use this plan for the rest of today" : "Approve this plan"}
          </button>
          <button type="button" onClick={onChange} className={ACT + " border border-border-strong text-ink hover:bg-surface-2"}>
            Change something
          </button>
        </div>
      )}
    </div>
  );
}

const ICON = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2.4, strokeLinecap: "round", strokeLinejoin: "round" } as const;

/** The approved plan: tick, skip with a reason, close the day. */
/** Today's approved plan on its own (30 Nov 2026, owner: back on Today the plan was
 *  gone and AURA asked to plan the day again) - shown when no chat card carries it. */
export function TodaysPlan() {
  const { plan: day, loading } = useDayPlan();
  if (loading || !day || day.state === "draft") return null;
  return <DayPlanCard />;
}

function DayPlanCard() {
  const { live, plan: day, setTask, close, snooze, undo, decide } = useDayPlan();
  const [skipping, setSkipping] = useState<string | null>(null);
  const [why, setWhy] = useState("");
  const [closing, setClosing] = useState(false);
  // The row whose extra buttons (quiet, skip) are open; one at a time, so rows stay plain.
  const [more, setMore] = useState<string | null>(null);
  const card = useRef<HTMLDivElement>(null);
  if (!day) return null;
  const now = new Date();
  const nowMin = now.getHours() * 60 + now.getMinutes();
  const closed = day.state === "closed";
  // Every task ticked (by hand or by the system): the to-do shows itself complete. It
  // stays open, so a task can still be unticked until the EOD closes the day.
  const allDone = !closed && day.tally.of > 0 && day.tally.open === 0;

  const flip = async (t: Task) => {
    const a = await setTask(t.key, t.state === "done" ? "planned" : "done");
    if (!a.ok) petSay("failed", a.message);
    else if (t.state !== "done") {
      petSay("done", `“${t.title}” done.`);
      const row = card.current?.querySelector(`[data-task="${t.key}"]`);
      if (row) gsap.fromTo(row, { scale: 0.985 }, { scale: 1, duration: DUR.base, ease: EASE.pop });
    }
  };

  return (
    <div ref={card} className="rounded-lg border border-border bg-white px-[max(1.5rem,14px)] py-[max(1.25rem,12px)]">
      <div className="mb-[max(0.5rem,6px)] flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className={"rounded-full px-[max(0.625rem,7px)] py-0.5 text-[12.5px] font-medium " + (closed ? "bg-surface-2 text-ink-2" : allDone ? "bg-success-soft text-success" : "bg-brand-soft text-brand")}>
          {closed ? "Day closed" : allDone ? "All done" : "Approved"}
        </span>
        <span className="text-[13.5px] text-ink-3">
          {day.tally.done} of {day.tally.of} done{day.tally.open ? ` · ${day.tally.open} open` : ""}
        </span>
        {closed && day.summary && <p className="w-full text-[14.5px] text-ink-2">{day.summary}</p>}
        {!closed && live && (
          <button
            type="button"
            onClick={async () => {
              const a = await snooze(undefined, 60);
              petSay(a.ok ? "done" : "failed", a.message);
            }}
            className="ml-auto text-[12.5px] text-ink-3 hover:text-ink"
          >
            Pause reminders 1 h
          </button>
        )}
      </div>
      <ol className="flex flex-col divide-y divide-border">
        {day.tasks.map((t) => {
          const end = t.startMin + t.minutes;
          const late = !closed && (t.state === "planned" || t.state === "doing") && nowMin > end;
          const done = t.state === "done";
          const gone = t.state === "skipped" || t.state === "carried";
          return (
            <li key={t.key} data-task={t.key} className="py-[max(0.6rem,7px)]">
              <div className="flex items-center gap-[max(1rem,10px)]">
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={done}
                  aria-label={done ? `Undo “${t.title}”` : `Mark “${t.title}” done`}
                  disabled={closed || gone}
                  onClick={() => flip(t)}
                  className={"flex size-[max(1.5rem,20px)] shrink-0 items-center justify-center rounded-full border transition-colors disabled:opacity-40 " + (done ? "border-brand bg-brand text-white" : "border-border-strong hover:border-brand")}
                >
                  {done && (
                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="size-3">
                      <path d="m5 12 5 5 9-10" />
                    </svg>
                  )}
                </button>
                <span className="w-[max(5.5rem,74px)] shrink-0 text-[12.5px] tabular-nums text-ink-3">
                  {hm(t.startMin)}–{hm(end)}
                </span>
                {t.jobId ? (
                  <Link href={`/openings/demo?job=${t.jobId}`} title="Open the position" className={"min-w-0 flex-1 text-[14.5px] hover:text-brand " + (done || gone ? "text-ink-3 line-through" : "text-ink")}>{t.title}</Link>
                ) : (
                  <span className={"min-w-0 flex-1 text-[14.5px] " + (done || gone ? "text-ink-3 line-through" : "text-ink")}>{t.title}</span>
                )}
                {t.state === "doing" && !late && <span className="shrink-0 rounded-full bg-info-soft px-2 py-0.5 text-[12px] font-medium text-info">Doing</span>}
                {late && <span className="shrink-0 rounded-full bg-warn-soft px-2 py-0.5 text-[12px] font-medium text-warn">Running over</span>}
                {done && t.doneBy === "system" && <span className="shrink-0 rounded-full bg-brand-soft px-2 py-0.5 text-[12px] font-medium text-brand-strong">Sent</span>}
                {t.state === "carried" && <span className="shrink-0 rounded-full bg-surface-2 px-2 py-0.5 text-[12px] font-medium text-ink-2">Tomorrow</span>}
                {t.state === "skipped" && !closed && (
                  <button type="button" onClick={() => setTask(t.key, "planned")} className="shrink-0 text-[12.5px] text-ink-3 hover:text-ink">
                    Bring back
                  </button>
                )}
                {!closed && !gone && !done && (
                  <button type="button" onClick={() => setMore(more === t.key ? null : t.key)} aria-expanded={more === t.key} aria-label={`More for “${t.title}”`} title="Quiet or skip" className="flex size-6 shrink-0 items-center justify-center rounded-full text-ink-3 hover:bg-surface-2 hover:text-ink">
                    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" className="size-4"><circle cx="5" cy="12" r="1.8" /><circle cx="12" cy="12" r="1.8" /><circle cx="19" cy="12" r="1.8" /></svg>
                  </button>
                )}
              </div>
              {more === t.key && !closed && !gone && !done && skipping !== t.key && (
                <div className="ml-[max(2.5rem,30px)] mt-1 flex flex-wrap gap-x-4 gap-y-1 text-[12.5px]">
                  {t.state === "planned" && (
                    <button type="button" onClick={async () => { setMore(null); const a = await setTask(t.key, "doing"); if (!a.ok) petSay("failed", a.message); }} className="font-medium text-brand hover:underline">
                      Start
                    </button>
                  )}
                  {live && (
                    <button type="button" onClick={async () => (setMore(null), petSay("done", (await snooze(t.key, 30)).message))} title="No reminders for this task for 30 minutes" className="text-ink-3 hover:text-ink">
                      Quiet 30 min
                    </button>
                  )}
                  {t.state === "doing" && (
                    <button type="button" onClick={async () => { setMore(null); await setTask(t.key, "planned"); }} className="text-ink-3 hover:text-ink">
                      Not started
                    </button>
                  )}
                  <button type="button" onClick={() => (setSkipping(t.key), setWhy(""))} className="text-ink-3 hover:text-ink">
                    Skip
                  </button>
                </div>
              )}
              {t.state === "skipped" && t.reason && <p className="ml-[max(2.5rem,30px)] mt-0.5 text-[12.5px] text-ink-3">Skipped: {t.reason}</p>}
              {skipping === t.key && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    const a = await setTask(t.key, "skipped", why);
                    if (!a.ok) return petSay("failed", a.message);
                    setSkipping(null);
                    setMore(null);
                  }}
                  className="ml-[max(2.5rem,30px)] mt-2 flex items-center gap-2"
                >
                  <input autoFocus value={why} onChange={(e) => setWhy(e.target.value)} placeholder="Why skip it?" aria-label="Why skip it?" maxLength={300} className="min-w-0 flex-1 rounded-full border border-border bg-surface px-3.5 py-1.5 text-[13.5px] text-ink outline-none focus:border-brand" />
                  <button type="submit" disabled={!why.trim()} className="rounded-full bg-ink px-3.5 py-1.5 text-[12.5px] font-medium text-white disabled:opacity-40">
                    Skip it
                  </button>
                </form>
              )}
            </li>
          );
        })}
      </ol>
      {/* A change asked for after approval waits here until the TA approves it (11 Dec 2026,
          QA 9 Dec: the backend said "Approve it under Suggested update", which was never shown). */}
      {!closed && !!day.pending?.length && (
        <div className="mt-[max(0.9rem,10px)] rounded-md bg-pending px-[max(1.25rem,12px)] py-[max(0.8rem,9px)]">
          <p className="text-[13.5px] font-medium text-ink">Suggested update</p>
          <ul className="mt-1 space-y-0.5 text-[13.5px] text-ink-2">
            {day.pending.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
          <div className="mt-2 flex gap-2">
            <button type="button" onClick={async () => { const a = await decide(true); petSay(a.ok ? "done" : "failed", a.message); }} className="rounded-full bg-ink px-3.5 py-1.5 text-[12.5px] font-medium text-white hover:bg-marker">
              Approve update
            </button>
            <button type="button" onClick={async () => { const a = await decide(false); petSay(a.ok ? "done" : "failed", a.message); }} className="rounded-full border border-border bg-surface px-3.5 py-1.5 text-[12.5px] text-ink hover:bg-surface-2">
              Keep my plan
            </button>
          </div>
        </div>
      )}
      {!closed && <TalkBox live={live} />}
      {!closed && day.canUndo && (
        <button type="button" onClick={async () => { const a = await undo(); petSay(a.ok ? "done" : "failed", a.message); }} className="mt-2 text-[12.5px] text-ink-3 hover:text-ink">
          Undo last change
        </button>
      )}
      {!closed && (
        <div className="mt-[max(0.9rem,10px)] flex flex-wrap items-center gap-[max(0.75rem,8px)]">
          <button
            type="button"
            onClick={async () => {
              if (!closing) return setClosing(true);
              const a = await close();
              setClosing(false);
              petSay(a.ok ? "done" : "failed", a.message);
            }}
            className={closing ? BTN_DARK : BTN_LINE}
          >
            {closing ? `Close the day${day.tally.open ? ` — ${day.tally.open} open carry to tomorrow` : ""}` : "Close my day"}
          </button>
          {closing && (
            <button type="button" onClick={() => setClosing(false)} className="text-[13.5px] text-ink-3 hover:text-ink">
              Cancel
            </button>
          )}
        </div>
      )}
    </div>
  );
}

/** Phase 3 (19 Nov): tell AURA what changed, in words. The backend reads it into one
 *  change (ui/planTalk:change: plain rules first, the model only when they cannot),
 *  applies it and says what moved; when it is not sure which task, it asks. */
const TRY = ["I need another 15 minutes", "Move this to 2:30", "Stop reminding me for 30 minutes", "I'll work till 7 tonight"];
function TalkBox({ live }: { live: boolean }) {
  const talk = useDoorAction(door.planChange);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [focus, setFocus] = useState(false);
  const [said, setSaid] = useState<{ text: string; ok: boolean; options?: string[]; asked?: string } | null>(null);
  const send = async (words: string) => {
    const t = words.trim();
    if (!t || busy) return;
    if (!live) return setSaid({ text: "Changing the plan by talking works when you are signed in.", ok: false });
    setBusy(true);
    petSay("working", "Changing your plan…");
    try {
      const a = (await talk({ text: t })) as { ok: boolean; message: string; ask?: boolean; options?: string[] };
      setSaid({ text: a.message, ok: a.ok, options: a.ask ? a.options : undefined, asked: a.ask ? t : undefined });
      petSay(a.ok ? (a.ask ? "waiting" : "done") : "failed", a.message);
      if (a.ok && !a.ask) setText("");
    } catch {
      setSaid({ text: "AURA could not change the plan just now. Try again.", ok: false });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="mt-[max(0.9rem,10px)] border-t border-border pt-[max(0.9rem,10px)]">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void send(text);
        }}
        className="flex items-center gap-2 rounded-full border border-border bg-surface py-1 pl-4 pr-1 focus-within:ring-2 focus-within:ring-brand/30"
      >
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => setFocus(true)}
          onBlur={() => setTimeout(() => setFocus(false), 150)}
          placeholder="Tell AURA what changed — “I need another 15 minutes”"
          aria-label="Tell AURA what changed in your plan"
          maxLength={500}
          className="min-w-0 flex-1 bg-transparent py-1.5 text-[14.5px] text-ink outline-none placeholder:text-ink-3"
        />
        <MicButton value={text} onChange={setText} max={500} />
        <button type="submit" disabled={busy || !text.trim()} className="rounded-full bg-ink px-3.5 py-1.5 text-[12.5px] font-medium text-white transition-opacity disabled:opacity-40">
          {busy ? "Changing…" : "Change"}
        </button>
      </form>
      {!said && focus && !text && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {TRY.map((t) => (
            <button key={t} type="button" onClick={() => setText(t)} className="rounded-full bg-surface-2 px-3 py-1 text-[12.5px] text-ink-2 transition-colors hover:bg-surface-3 hover:text-ink">
              {t}
            </button>
          ))}
        </div>
      )}
      {said && (
        <div role="status" className="mt-2 flex flex-wrap items-center gap-2">
          <span className={"size-2 shrink-0 rounded-full " + (said.ok ? "bg-brand" : "bg-warn")} aria-hidden="true" />
          <span className="text-[13.5px] text-ink-2">{said.text}</span>
          {said.options?.map((o) => (
            <button key={o} type="button" onClick={() => void send(`${said.asked ?? ""} — ${o}`)} className="rounded-full border border-border px-3 py-1 text-[12.5px] text-ink hover:bg-surface-2">
              {o}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
