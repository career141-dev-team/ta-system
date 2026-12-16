// convex/ui/planRules.ts
//
// The plain rules of AURA's day plan (owner 19 Nov 2026, docs/AURA-DAY-AGENT.md in
// ta-system-ui): what a task may hold, which state may follow which, and how a plan
// is summed up. No database here, so tests/uidoor.test.ts holds them.
// Phase 1: draft -> approved -> closed; a task is planned, doing, done, skipped or
// carried; nothing is ever deleted and every change is written to the task's history.

export const PLAN_KINDS = ["cv_review", "sourcing", "strategy", "follow_up", "director_review", "midday_email", "eod_email", "interview", "other"] as const;
export type PlanKind = (typeof PLAN_KINDS)[number];
export const PRIORITIES = ["high", "normal", "low"] as const;
export type TaskState = "planned" | "doing" | "done" | "skipped" | "carried";
export type PlanState = "draft" | "approved" | "closed";

export const MAX_TASKS = 40;
export const DEFAULT_FINISH = 17 * 60; // 17:00, owner 19 Nov (Decision 5)

/** One task as the screen sends it while planning. */
export type DraftTask = {
  key: string;
  title: string;
  detail?: string;
  kind: string;
  jobId?: string;
  startMin: number;
  minutes: number;
  priority: string;
  dependsOn?: string;
};

/** Why a draft cannot be saved, in plain words; null when it can. */
export function draftRefusal(tasks: DraftTask[], finishMin: number, myJobs: Set<string>): string | null {
  if (tasks.length > MAX_TASKS) return `A day plan holds at most ${MAX_TASKS} tasks.`;
  if (!Number.isInteger(finishMin) || finishMin < 6 * 60 || finishMin > 23 * 60 + 59) return "The finish time must be between 6:00 and 23:59.";
  const keys = new Set<string>();
  for (const t of tasks) {
    const name = t.title.trim();
    if (!name) return "Every task needs a name.";
    if (name.length > 120) return `“${name.slice(0, 40)}…” is too long a name (120 characters at most).`;
    if ((t.detail ?? "").length > 500) return `The note on “${name}” is too long (500 characters at most).`;
    if (!t.key || keys.has(t.key)) return "Two tasks share one id. Reload the page.";
    keys.add(t.key);
    if (!(PLAN_KINDS as readonly string[]).includes(t.kind)) return `“${name}” has a kind the plan does not know.`;
    if (!(PRIORITIES as readonly string[]).includes(t.priority)) return `“${name}” has a priority the plan does not know.`;
    if (!Number.isInteger(t.startMin) || t.startMin < 0 || t.startMin > 23 * 60 + 59) return `“${name}” starts at a time that does not exist.`;
    if (!Number.isInteger(t.minutes) || t.minutes < 5 || t.minutes > 8 * 60) return `“${name}” must take between 5 minutes and 8 hours.`;
    if (t.jobId && !myJobs.has(t.jobId)) return `“${name}” is on a position you are not assigned to.`;
  }
  for (const t of tasks) if (t.dependsOn && !keys.has(t.dependsOn)) return `“${t.title.trim()}” waits on a task that is not in the plan.`;
  return null;
}

/** Which task states may follow which, by the TA's own hand. */
const NEXT: Record<TaskState, TaskState[]> = {
  planned: ["doing", "done", "skipped"],
  doing: ["planned", "done", "skipped"],
  done: ["planned"], // undo a tick
  skipped: ["planned"], // bring it back
  carried: [],
};
export function taskMoveRefusal(from: TaskState, to: TaskState, plan: PlanState, reason?: string): string | null {
  if (plan === "closed") return "Today's plan is closed.";
  if (!NEXT[from].includes(to)) return from === to ? "It is already like that." : "That task cannot change like that.";
  if (to === "skipped" && !(reason ?? "").trim()) return "Say why it is skipped.";
  return null;
}

/** 545 -> "9:05 AM", 900 -> "3 PM", 0 -> "12 AM" (3 Dec 2026, owner: 12-hour times
 *  everywhere, never 13:00). The plan keeps minutes after the TA's own midnight. */
export const hm = (min: number) => {
  const h = Math.floor(min / 60) % 24;
  const m = min % 60;
  const ap = h < 12 ? "AM" : "PM";
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${ap}`;
};

// ----- Time zones (3 Dec 2026, owner): each TA's day runs midnight to midnight where
// they are (Asia/Colombo, Asia/Karachi, Asia/Kolkata...). Times are stored in UTC ms;
// only the plan's minutes and the day's start are read in the TA's zone. -----
export const HOME_ZONE = "Asia/Colombo";

/** True for a zone name this runtime knows ("Asia/Karachi"). */
export function validZone(tz: string): boolean {
  if (!tz || tz.length > 64) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}
/** The zone to read a time in: the person's own, else Colombo. */
export const zoneName = (tz?: string | null) => (tz && validZone(tz) ? tz : HOME_ZONE);
const zoneOf = zoneName;

/** How far the zone's clock is ahead of UTC at that moment, in ms (+5:30 = 19800000). */
export function zoneOffsetMs(tz: string | undefined, at: number): number {
  const p = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone: zoneOf(tz), hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour, +p.minute, +p.second) - Math.floor(at / 1000) * 1000;
}

/** The date ("2026-12-03") it is now in that zone. */
export const dateIn = (now: number, tz?: string) => new Date(now + zoneOffsetMs(tz, now)).toISOString().slice(0, 10);

/** Minutes after midnight in that zone. */
export const minuteIn = (now: number, tz?: string) => Math.floor(((now + zoneOffsetMs(tz, now)) % 86_400_000) / 60_000);

/** The plan in numbers: done of all (skipped tasks are not counted), and what is open. */
export function planTally(tasks: { state: TaskState }[]): { done: number; of: number; open: number } {
  const counted = tasks.filter((t) => t.state !== "skipped");
  const done = counted.filter((t) => t.state === "done").length;
  return { done, of: counted.length, open: counted.filter((t) => t.state === "planned" || t.state === "doing").length };
}

/** A line for a task's history. */
export type HistoryLine = { at: number; by: string; what: string };
export const historyOf = (history: HistoryLine[] | undefined, line: HistoryLine): HistoryLine[] => [...(history ?? []), line].slice(-50);

// ----- Phase 2: reminders (docs/AURA-DAY-AGENT.md section 6) -----
// For each open task, at most four moments, each sent once: starting, nearly due,
// overdue, still pending. One reminder reaches the TA at a time; a moment more than
// 15 minutes old when it is first looked at is marked and never sent (no burst of old
// reminders after approving mid-day). Snoozed tasks and a quiet plan wait.

export type Moment = "start" | "near" | "over" | "still";
export type RemTask = { key: string; title: string; kind: string; startMin: number; minutes: number; state: TaskState; snoozedUntil?: number; reminded?: string[] };
const MIN = 60_000;
export const FRESH_MS = 15 * MIN;
const RANK: Record<Moment, number> = { over: 0, still: 1, near: 2, start: 3 };

/** Midnight of a plan's date in the TA's zone (Colombo when unset), in ms. */
export const dayStartOf = (date: string, tz?: string) => {
  const utc = Date.parse(`${date}T00:00:00Z`);
  return utc - zoneOffsetMs(tz, utc + 12 * 3_600_000);
};

/** When each reminder of one task falls. */
export function momentsOf(t: RemTask, dayStart: number): { moment: Moment; at: number }[] {
  if (t.state !== "planned" && t.state !== "doing") return [];
  const start = dayStart + t.startMin * MIN;
  const end = start + t.minutes * MIN;
  const out: { moment: Moment; at: number }[] = [];
  // 11 Dec 2026 (owner: "every approved plan time, the pet shakes and says you should
  // complete this, hurry"): a word when a task starts, 10 minutes before it ends (tasks of
  // 20 minutes or more), when it ran over, and once more if still open 35 minutes later.
  // (3 Dec had cut it to ran-over only; the owner wants AURA keeping the TA on time.)
  if (t.state === "planned") out.push({ moment: "start", at: start });
  if (t.minutes >= 20) out.push({ moment: "near", at: end - 10 * MIN });
  out.push({ moment: "over", at: end + 5 * MIN }, { moment: "still", at: end + 35 * MIN });
  return out;
}

/** The words of a reminder: short, about this task only. */
export function reminderText(t: RemTask, moment: Moment, now: number, dayStart: number): string {
  const left = Math.max(1, Math.round((dayStart + (t.startMin + t.minutes) * MIN - now) / MIN));
  if (moment === "start") {
    if (t.kind === "midday_email") return "Time for the Midday email.";
    if (t.kind === "eod_email") return "Time to prepare your end-of-day email.";
    return `Time for ${t.title} - ${t.minutes} min. Let's go!`;
  }
  if (moment === "near") return `${left} min left on ${t.title}. You're on it - hurry!`;
  if (moment === "over") return `${t.title} ran over. Done, or need more time?`;
  return `${t.title} is still open. Finish it, or move it?`;
}

const id = (key: string, m: Moment) => `${key}:${m}`;

/** What to send now (at most one) and which moments to mark as handled. */
export function dueNow(tasks: RemTask[], dayStart: number, now: number, quietUntil?: number): { deliver: { key: string; moment: Moment; text: string } | null; mark: Map<string, Moment[]> } {
  const mark = new Map<string, Moment[]>();
  if (quietUntil && now < quietUntil) return { deliver: null, mark };
  const due = tasks
    .flatMap((t) => momentsOf(t, dayStart).map((m) => ({ t, ...m })))
    .filter((d) => d.at <= now && !(d.t.reminded ?? []).includes(id(d.t.key, d.moment)) && !(d.t.snoozedUntil && now < d.t.snoozedUntil));
  const fresh = due.filter((d) => now - d.at <= FRESH_MS).sort((a, b) => RANK[a.moment] - RANK[b.moment] || a.at - b.at);
  const add = (key: string, m: Moment) => mark.set(key, [...(mark.get(key) ?? []), m]);
  for (const d of due) if (now - d.at > FRESH_MS) add(d.t.key, d.moment);
  const first = fresh[0];
  if (!first) return { deliver: null, mark };
  add(first.t.key, first.moment);
  // A task that ran over does not also get its older "nearly due" or "starting".
  for (const d of fresh) if (d.t.key === first.t.key && RANK[d.moment] > RANK[first.moment]) add(d.t.key, d.moment);
  return { deliver: { key: first.t.key, moment: first.moment, text: reminderText(first.t, first.moment, now, dayStart) }, mark };
}

/** When the plan should next wake: the earliest unsent moment still ahead (or one
 *  more fresh one waiting its turn, two minutes on), after any snooze or quiet. */
export function nextWake(tasks: RemTask[], dayStart: number, now: number, quietUntil?: number): number | null {
  let best: number | null = null;
  for (const t of tasks)
    for (const m of momentsOf(t, dayStart)) {
      if ((t.reminded ?? []).includes(id(t.key, m.moment))) continue;
      if (now - m.at > FRESH_MS) continue;
      let at = Math.max(m.at, t.snoozedUntil ?? 0, quietUntil ?? 0);
      if (at <= now) at = now + 2 * MIN;
      if (best === null || at < best) best = at;
    }
  return best;
}

// ----- Evening checks (3 Dec 2026, owner): the day has no fixed close - a TA may work
// till 11 PM and send the EOD whenever they finish. So instead of a 6 PM cut-off, three
// gentle checks at 6, 8 and 9 PM in the TA's own time, each said at most once and only
// when something is still open: planned tasks, or an EOD not sent. -----
export const EVENING_HOURS = [18, 20, 21] as const;
const HOUR = 60 * MIN;

/** The evening check to say now (the latest fresh one) and every passed one to mark. */
export function eveningDue(dayStart: number, now: number, handled: string[] = []): { say: number | null; mark: string[] } {
  const due = EVENING_HOURS.filter((h) => !handled.includes(String(h)) && dayStart + h * HOUR <= now);
  const fresh = due.filter((h) => now - (dayStart + h * HOUR) <= FRESH_MS);
  return { say: fresh.at(-1) ?? null, mark: due.map(String) };
}

/** When the next evening check falls, or null when none is left today. */
export function nextEvening(dayStart: number, now: number, handled: string[] = [], quietUntil?: number): number | null {
  for (const h of EVENING_HOURS) {
    let at = dayStart + h * HOUR;
    if (handled.includes(String(h)) || now - at > FRESH_MS) continue;
    at = Math.max(at, quietUntil ?? 0);
    // Already due but waiting its turn (another reminder went first): two minutes on.
    return at <= now ? now + 2 * MIN : at;
  }
  return null;
}

/** The words of an evening check, or null when nothing is open (then it stays quiet). */
export function eveningText(hour: number, open: string[], eodOpen: string[]): string | null {
  if (!open.length && !eodOpen.length) return null;
  const list = (xs: string[], n: number) => xs.slice(0, n).join(", ") + (xs.length > n ? ` and ${xs.length - n} more` : "");
  const parts: string[] = [];
  if (open.length) parts.push(`${open.length} planned ${open.length === 1 ? "task is" : "tasks are"} still open (${list(open, 2)})`);
  if (eodOpen.length) parts.push(`the EOD for ${list(eodOpen, 2)} is not sent yet`);
  const what = parts.join(", and ");
  return `It's ${hm(hour * 60)}. ${what[0].toUpperCase()}${what.slice(1)}. Tick what is done, move what is left, or send the EOD when you finish.`;
}

/** "Close my day", "I'm done for today", "close anyway" (3 Dec 2026, owner): closing
 *  through the chat. A time in it ("finish my day at 9") is a new finish, not a close. */
export function closeWish(text: string): "close" | "anyway" | null {
  const low = text.toLowerCase();
  if (/\bclose (it )?anyway\b|\byes,? close\b/.test(low)) return "anyway";
  if (timeOf(text) !== null) return null;
  return /\b(close|end|wrap up|finish)\s+(?:up\s+)?(my|the|today.?s)\s+(day|workday|plan)\b|\b(done|finished) for (the day|today)\b|\bcall it a day\b/.test(low) ? "close" : null;
}

/** Before closing: what is still open, said once, so the TA can tick, skip or move it -
 *  never a block (a task that genuinely cannot be done carries to tomorrow). Null = close. */
export function closeCheck(open: { title: string; kind?: string }[], checks: string[] = []): { ask: string; options: string[] } | null {
  if (!open.length && !checks.length) return null;
  const eod = open.some((t) => t.kind === "eod_email");
  const list = (xs: string[]) => xs.slice(0, 3).join(", ") + (xs.length > 3 ? ` and ${xs.length - 3} more` : "");
  const parts = [
    open.length ? `${open.length} plan ${open.length === 1 ? "task is" : "tasks are"} still open (${list(open.map((t) => t.title))}).` : "",
    // Live AURA's required checks (workday skill): done, or "Couldn't do it" with a reason.
    checks.length ? `Today's Checks not done: ${list(checks)} - finish them, or use "Couldn't do it" with a reason where it allows.` : "",
    eod ? "Your EOD is not sent yet - sending it closes the day by itself." : "",
  ].filter(Boolean);
  return {
    ask: `Before you close: ${parts.join(" ")} If you close now, open tasks carry to tomorrow.`,
    options: ["Close anyway", "Keep working"],
  };
}

/** The "plan not approved yet" nudge: one hour after the workday started. */
export const NUDGE_AFTER_MS = 60 * MIN;

// ----- Phase 3: changing the plan by talking (docs/AURA-DAY-AGENT.md section 7) -----
// The TA's sentence becomes ONE change. Plain rules read the common sentences; the
// model is asked only when they cannot (ui/planTalk). All times, the slide of the
// tasks after, and the clashes are worked out here, so the same request always gives
// the same plan. A task AURA cannot pick for sure is asked about, never guessed.

export type ChangeOp = "extend" | "move" | "set_end" | "snooze" | "shift_pending" | "add" | "skip" | "set_finish" | "done" | "swap" | "tomorrow" | "undo";
export type Change = { op: ChangeOp; key?: string; minutes?: number; atMin?: number; title?: string; reason?: string; all?: boolean; /** swap: the other task. */ with?: string };
export type TalkTask = { key: string; title: string; startMin: number; minutes: number; state: TaskState; kind?: string };
export type Read = { change: Change } | { ask: string; options?: string[] } | null;

const OPEN = (t: { state: TaskState }) => t.state === "planned" || t.state === "doing";

/** "2:30", "2.30pm", "14:30", "at 3", "by 4pm" -> minutes after midnight. The day runs
 *  7:00-19:00, so a bare 1-6 is the afternoon. The last time in the text wins. */
export function timeOf(text: string): number | null {
  const all = [...text.matchAll(/\b(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm)?\b/gi)].filter(
    (x) => x[2] || x[3] || /\b(?:at|to|by|till|until)\s+$/i.test(text.slice(0, x.index)),
  );
  const x = all.at(-1);
  if (!x) return null;
  let h = Number(x[1]);
  const m = Number(x[2] ?? 0);
  if (h > 23 || m > 59) return null;
  const ap = x[3]?.toLowerCase();
  if (ap === "pm" && h < 12) h += 12;
  else if (ap === "am" && h === 12) h = 0;
  else if (!ap && h >= 1 && h <= 6) h += 12;
  else if (!ap && h < 12 && /\b(tonight|evening|night)\b/i.test(text)) h += 12;
  return h * 60 + m;
}

/** "15 minutes", "half an hour", "an hour", "1.5 hours" -> minutes. */
export function minutesOf(text: string): number | null {
  if (/\bhalf an hour\b/i.test(text)) return 30;
  if (/\ban hour\b/i.test(text)) return 60;
  const h = text.match(/\b(\d+(?:\.\d+)?)\s*(?:more\s+|extra\s+)?(?:h|hr|hrs|hours?)\b/i);
  if (h) return Math.round(Number(h[1]) * 60);
  const m = text.match(/\b(\d{1,3})\s*(?:more\s+|extra\s+)?(?:m|min|mins|minutes?)\b/i);
  return m ? Number(m[1]) : null;
}

const STOP = new Set(["the", "a", "an", "to", "my", "this", "that", "task", "it", "for", "on", "and", "with", "move", "by", "at", "of", "me", "i", "please", "done", "skip", "need", "more", "another", "minutes", "minute", "finish", "finished", "complete", "will"]);
const words = (s: string) => s.toLowerCase().match(/[a-z0-9]+/g)?.filter((w) => w.length > 2 && !STOP.has(w)) ?? [];

/** The task the sentence is about: one named by its words, else "this" = the task in
 *  hand (doing, else the open one whose time covers now, else the next open one). */
export function pickTask(text: string, tasks: TalkTask[], nowMin: number): { task: TalkTask } | { ask: string; options: string[] } | null {
  const open = tasks.filter(OPEN);
  const said = new Set(words(text));
  const scored = open
    .map((t) => ({ t, n: words(t.title).filter((w) => said.has(w)).length }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n);
  if (scored.length && (scored.length === 1 || scored[0].n > scored[1].n)) return { task: scored[0].t };
  if (scored.length > 1) {
    const options = scored.slice(0, 3).map((x) => x.t.title);
    return { ask: `Which one: ${options.join(", or ")}?`, options };
  }
  const inHand =
    open.find((t) => t.state === "doing") ??
    open.find((t) => t.startMin <= nowMin && nowMin < t.startMin + t.minutes) ??
    open.filter((t) => t.startMin >= nowMin).sort((a, b) => a.startMin - b.startMin)[0];
  return inHand ? { task: inHand } : null;
}

/** A task named by its words only (no "task in hand" fallback); null when unclear. */
function named(text: string, tasks: TalkTask[]): TalkTask | null {
  const said = new Set(words(text));
  const scored = tasks.filter(OPEN).map((t) => ({ t, n: words(t.title).filter((w) => said.has(w)).length })).filter((x) => x.n > 0).sort((a, b) => b.n - a.n);
  return scored.length && (scored.length === 1 || scored[0].n > scored[1].n) ? scored[0].t : null;
}

/** "1 to 2", "12:30-1:15", "from 3 till 4pm" -> start and length in minutes. */
export function rangeOf(text: string): { atMin: number; minutes: number } | null {
  const x = text.match(/\b(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?)\s*(?:-|–|to|till|until)\s*(\d{1,2}(?:[:.]\d{2})?\s*(?:am|pm)?)\b/i);
  if (!x) return null;
  const a = timeOf(`at ${x[1]}`);
  let b = timeOf(`at ${x[2]}`);
  if (a === null || b === null) return null;
  if (b <= a && b + 12 * 60 > a) b += 12 * 60;
  return b > a ? { atMin: a, minutes: b - a } : null;
}

const EMAIL = (t: { kind?: string }) => t.kind === "midday_email" || t.kind === "eod_email";

/** The common sentences, read with no model. Null = ask the model. */
export function readChange(text: string, tasks: TalkTask[], nowMin: number): Read {
  const t = text.trim();
  const low = t.toLowerCase();
  const mins = minutesOf(t);
  const at = timeOf(t);
  const withTask = (f: (task: TalkTask) => Change): Read => {
    const p = pickTask(t, tasks, nowMin);
    if (!p) return { ask: "Which task do you mean?" };
    return "ask" in p ? p : { change: f(p.task) };
  };

  // 3 Dec 2026: undo the last change (or drop the last suggestion still waiting).
  if (/^\s*(undo|revert)\b|\b(undo|take back|revert) (that|it|the last( change)?)\b/.test(low)) return { change: { op: "undo" } };
  if (/\b(stop|pause|quiet|no)\s+(?:all\s+|the\s+|my\s+|any\s+)*(reminding|reminders?)\b|\bdon.?t remind\b/.test(low)) {
    if (/\b(all|everything|the plan|any)\b/.test(low)) return { change: { op: "snooze", minutes: mins ?? 30, all: true } };
    return withTask((task) => ({ op: "snooze", key: task.key, minutes: mins ?? 30 }));
  }
  if (/\b(work|working|stay|leave)\b.*\b(till|until|at|to)\b/.test(low) && at !== null) return { change: { op: "set_finish", atMin: at } };
  if (/\b(finish|end) (my|the) (day|work)\b/.test(low) && at !== null) return { change: { op: "set_finish", atMin: at } };
  // "I have to leave early", "I'm sick, going home": the finish moves; with no time, ask for it.
  if (/\b(leave|leaving|go(?:ing)? home|sick|half.?day)\b/.test(low) && !/\bleave\b.*\b(email|message|note)\b/.test(low))
    return at !== null ? { change: { op: "set_finish", atMin: at } } : { ask: "What time will you finish today?", options: ["3 PM", "4 PM", "4:30 PM"] };
  if (/\b(pending|remaining|rest of|all my)\b/.test(low) && /\b(afternoon|after lunch)\b/.test(low)) return { change: { op: "shift_pending", atMin: 13 * 60 } };
  if (/\b(pending|remaining|rest of)\b/.test(low) && at !== null) return { change: { op: "shift_pending", atMin: at } };
  if ((/\b(another|more|extra|additional)\b/.test(low) || /\bneed\b.*\bmore\b/.test(low)) && mins) return withTask((task) => ({ op: "extend", key: task.key, minutes: mins }));
  // "Push LinkedIn to tomorrow" moves that task; "plan tomorrow" is not a change to today
  // (11 Dec 2026: it used to push the task in hand to tomorrow). Only a named task, or
  // "this/it", moves; anything else goes to AURA.
  if (/\btomorrow\b/.test(low) && !/\bplan\b/.test(low)) {
    const task = named(t, tasks) ?? (/\b(this|it|current)\b/.test(low) ? (() => { const p = pickTask("", tasks, nowMin); return p && "task" in p ? p.task : null; })() : null);
    if (task) return { change: { op: "tomorrow", key: task.key } };
  }
  if (/\b(skip|drop|cancel)\b|\bwon.?t do\b/.test(low)) {
    const reason = t.match(/\b(?:because|as|since)\b\s*(.+)$/i)?.[1]?.trim();
    return withTask((task) => ({ op: "skip", key: task.key, reason: reason || "Changed in chat" }));
  }
  if (/\b(complete|finish|done)\b.*\bby\b/.test(low) && at !== null) return withTask((task) => ({ op: "set_end", key: task.key, atMin: at }));
  if (/\b(done|finished|completed)\b/.test(low)) return withTask((task) => ({ op: "done", key: task.key }));
  // "Add the mid day email at 12:00" (30 Nov 2026, owner): every plan already holds the
  // Midday and End of day emails, so naming one with a time moves it - adding made a second.
  const email = /\bmid\s*-?\s*day\b/.test(low) ? "midday_email" : /\b(eod|end\s+of\s+(the\s+)?day)\b/.test(low) ? "eod_email" : null;
  const emailTask = email && at !== null ? tasks.find((x) => x.kind === email && OPEN(x)) : undefined;
  if (emailTask && at !== null) return { change: { op: "move", key: emailTask.key, atMin: at } };
  // "swap the InMail and the suggestions": two tasks named by their own words.
  if (/\b(swap|switch)\b/.test(low)) {
    const [a, b] = t.replace(/^.*?\b(?:swap|switch)\b/i, "").split(/\band\b|\bwith\b|,/i);
    const x = a ? named(a, tasks) : null;
    const y = b ? named(b, tasks) : null;
    return x && y && x.key !== y.key ? { change: { op: "swap", key: x.key, with: y.key } } : { ask: "Which two tasks should swap?" };
  }
  if (/^(please\s+)?add\b|\burgent\b|\bcame up\b/.test(low)) {
    const title = /^(please\s+)?add\b/.test(low)
      ? t.replace(/^(please\s+)?add\s+(a|an)?\s*/i, "").replace(/\s+(at|for|by)\s+\d.*$/i, "").trim()
      : `Urgent: ${t.replace(/\b(an?|i have|i've got|there is|there's|urgent(ly)?|came up|just|has|have)\b/gi, " ").replace(/\s+/g, " ").trim() || "work"}`;
    return { change: { op: "add", title: title.slice(0, 120) || "New task", atMin: at ?? nowMin, minutes: mins ?? 30 } };
  }
  // Lunch or a break, with its time ("lunch 1 to 2"); lunch 13:00 for an hour by default.
  const moving = /\b(move|shift|push|reschedule|change|put)\b/.test(low);
  // "Push the director review to after lunch": a move, at 14:00.
  if (moving && /\bafter lunch\b/.test(low) && at === null) return withTask((task) => ({ op: "move", key: task.key, atMin: 14 * 60 }));
  const rest = moving ? null : /\blunch\b/.test(low) ? "Lunch" : /\b(break|tea)\b/.test(low) ? "Break" : null;
  if (rest) {
    const r = rangeOf(t);
    return { change: { op: "add", title: rest, atMin: r?.atMin ?? at ?? (rest === "Lunch" ? 13 * 60 : nowMin), minutes: r?.minutes ?? mins ?? (rest === "Lunch" ? 60 : 15) } };
  }
  // "I have an interview at 2", "client meeting 3 to 4": a new task at that time.
  const thing = low.match(/\b(interview|meeting|call)\b/)?.[1];
  if (thing && (at !== null || rangeOf(t)) && !/\b(move|shift|push|reschedule|change|put)\b/.test(low)) {
    const r = rangeOf(t);
    return { change: { op: "add", title: thing[0].toUpperCase() + thing.slice(1), atMin: r?.atMin ?? at!, minutes: r?.minutes ?? mins ?? (thing === "interview" ? 60 : 30) } };
  }
  // "Finance first": that task moves to where the first not-started work task is.
  if (/\bfirst\b/.test(low) && !/\bwhat\b/.test(low)) {
    const before = t.replace(/\bfirst\b.*$/i, "");
    const task = named(before, tasks);
    const unsure = task ? null : pickTask(before, tasks, nowMin);
    if (unsure && "ask" in unsure) return unsure;
    const firstAt = Math.min(...tasks.filter((x) => x.state === "planned" && !EMAIL(x)).map((x) => x.startMin));
    if (task && Number.isFinite(firstAt) && task.startMin > firstAt) return { change: { op: "move", key: task.key, atMin: Math.max(firstAt, nowMin) } };
  }
  if (/\b(move|shift|push|reschedule|change|put)\b/.test(low) && at !== null) return withTask((task) => ({ op: "move", key: task.key, atMin: at }));
  return null;
}

export type AppliedTask = { key: string; startMin: number; minutes: number; state: TaskState; title: string; snoozeMin?: number; reason?: string; added?: boolean; kind?: string };
export type Applied = { tasks: AppliedTask[]; finishMin: number; say: string; clashes: string[]; changed: string[] };

const endOf = (t: { startMin: number; minutes: number }) => t.startMin + t.minutes;

/** Push open tasks that now overlap later, keeping their length (the Midday and EOD never move). The task just changed
 *  (`first`) keeps the time asked for (3 Dec 2026: "move the InMail to 3" landed at 3:30,
 *  and a task added now went behind the one in hand); anything it lands on moves after it. */
function slide(list: AppliedTask[], first: string): string[] {
  const moved: string[] = [];
  const anchor = list.find((t) => t.key === first && OPEN(t));
  // The Midday and EOD keep their times too (3 Dec 2026, owner): work slides around them.
  const placed: AppliedTask[] = [...(anchor ? [anchor] : []), ...list.filter((x) => OPEN(x) && EMAIL(x) && x !== anchor)];
  for (const t of list.filter((x) => OPEN(x) && !placed.includes(x)).sort((a, b) => a.startMin - b.startMin)) {
    const was = t.startMin;
    for (let hit = placed.filter((p) => t.startMin < endOf(p) && p.startMin < endOf(t)); hit.length; hit = placed.filter((p) => t.startMin < endOf(p) && p.startMin < endOf(t)))
      t.startMin = Math.max(...hit.map(endOf));
    placed.push(t);
    if (t.startMin !== was) moved.push(t.key);
  }
  return moved;
}

/** Apply one change to a copy of the plan (section 7, steps 1-3); saving is the caller's. */
export function applyChange(tasks: TalkTask[], change: Change, finishMin: number, nowMin: number): Applied | { refused: string } {
  const list: AppliedTask[] = tasks.map((t) => ({ key: t.key, title: t.title, startMin: t.startMin, minutes: t.minutes, state: t.state, kind: t.kind }));
  const task = change.key ? list.find((t) => t.key === change.key) : undefined;
  if (change.key && (!task || !OPEN(task))) return { refused: "That task is not open any more." };
  let finish = finishMin;
  let say = "";
  let changed: string[] = [];

  switch (change.op) {
    case "extend": {
      const m = change.minutes ?? 0;
      if (!task || m < 5 || m > 240) return { refused: "Add between 5 minutes and 4 hours." };
      task.minutes = Math.min(480, task.minutes + m);
      changed = [task.key, ...slide(list, task.key)];
      say = `${task.title} now ends at ${hm(endOf(task))}.`;
      break;
    }
    case "move": {
      if (!task || change.atMin === undefined) return { refused: "Say the time to move it to." };
      task.startMin = change.atMin;
      changed = [task.key, ...slide(list, task.key)];
      say = `${task.title} moved to ${hm(task.startMin)}–${hm(endOf(task))}.`;
      break;
    }
    case "set_end": {
      if (!task || change.atMin === undefined) return { refused: "Say when it will be finished." };
      if (change.atMin <= task.startMin) return { refused: `That is before ${task.title} starts (${hm(task.startMin)}).` };
      task.minutes = Math.min(480, change.atMin - task.startMin);
      changed = [task.key, ...slide(list, task.key)];
      say = `${task.title} now ends at ${hm(endOf(task))}.`;
      break;
    }
    case "snooze": {
      const m = change.minutes ?? 30;
      if (m < 5 || m > 240) return { refused: "Quiet reminders for 5 minutes to 4 hours." };
      if (task) {
        task.snoozeMin = m;
        changed = [task.key];
      }
      say = task ? `No reminders about ${task.title} for ${m} minutes. The task stays.` : `No reminders for ${m} minutes.`;
      break;
    }
    case "shift_pending": {
      const from = Math.max(change.atMin ?? 13 * 60, nowMin);
      let at = from;
      // The Midday and EOD keep their own times (3 Dec 2026: "pending to the afternoon" moved the Midday too).
      for (const t of list.filter((x) => x.state === "planned" && x.kind !== "midday_email" && x.kind !== "eod_email").sort((a, b) => a.startMin - b.startMin)) {
        if (t.startMin >= from) continue;
        t.startMin = at;
        at = endOf(t);
        changed.push(t.key);
      }
      const shifted = changed.length;
      if (shifted) changed.push(...slide(list, changed[0]));
      say = shifted ? `${shifted} pending ${shifted === 1 ? "task moves" : "tasks move"} to start from ${hm(from)}.` : "Nothing pending was before then.";
      break;
    }
    case "add": {
      const at = change.atMin ?? nowMin;
      const m = change.minutes ?? 30;
      if (m < 5 || m > 480) return { refused: "A task takes between 5 minutes and 8 hours." };
      const title = (change.title || "New task").slice(0, 120);
      const key = `c${at}${title.length}${list.length}`;
      list.push({ key, title, startMin: at, minutes: m, state: "planned", added: true });
      changed = [key, ...slide(list, key)];
      say = `Added ${title.slice(0, 60)} at ${hm(at)} for ${m} minutes.`;
      break;
    }
    case "skip": {
      if (!task) return { refused: "Which task should be skipped?" };
      task.state = "skipped";
      task.reason = (change.reason ?? "Changed in chat").slice(0, 300);
      changed = [task.key];
      say = `Skipped ${task.title}.`;
      break;
    }
    case "done": {
      if (!task) return { refused: "Which task is done?" };
      task.state = "done";
      changed = [task.key];
      say = `${task.title} done.`;
      break;
    }
    case "swap": {
      const other = change.with ? list.find((t) => t.key === change.with) : undefined;
      if (!task || !other || !OPEN(other) || other === task) return { refused: "Say which two open tasks should swap." };
      [task.startMin, other.startMin] = [other.startMin, task.startMin];
      const [early, late] = task.startMin <= other.startMin ? [task, other] : [other, task];
      changed = [early.key, late.key, ...slide(list, early.key)];
      say = `Swapped: ${early.title} at ${hm(early.startMin)}, ${late.title} at ${hm(late.startMin)}.`;
      break;
    }
    case "tomorrow": {
      if (!task) return { refused: "Which task moves to tomorrow?" };
      task.state = "carried";
      task.reason = "Moved to tomorrow";
      changed = [task.key];
      say = `${task.title} moves to tomorrow's plan.`;
      break;
    }
    case "undo":
      return { refused: "Undo is handled by the plan itself." };
    case "set_finish": {
      if (change.atMin === undefined || change.atMin < 6 * 60 || change.atMin > 23 * 60 + 59) return { refused: "The finish time must be between 6:00 and 23:59." };
      finish = change.atMin;
      say = `Your day now finishes at ${hm(finish)}.`;
      // The EOD keeps its place before the finish (phase 4, docs section 9).
      for (const t of list)
        if (t.kind === "eod_email" && OPEN(t)) {
          t.startMin = Math.max(0, finish - 30);
          t.minutes = 30;
          changed.push(t.key);
          say += ` The EOD moves to ${hm(t.startMin)}.`;
        }
      break;
    }
  }

  // Clashes, said plainly: past the planned finish, or two open tasks at once.
  const open = list.filter(OPEN).sort((a, b) => a.startMin - b.startMin);
  const clashes: string[] = [];
  for (const t of open) if (endOf(t) > finish) clashes.push(`${t.title} now ends after your finish (${hm(finish)}).`);
  for (let i = 1; i < open.length; i++) if (open[i].startMin < endOf(open[i - 1])) clashes.push(`${open[i - 1].title} and ${open[i].title} overlap.`);
  const slid = changed.slice(1).map((k) => list.find((t) => t.key === k)!).filter(Boolean);
  if (slid.length && change.op !== "shift_pending" && change.op !== "swap") say += ` ${slid.map((t) => `${t.title} moves to ${hm(t.startMin)}`).join("; ")}.`;
  return { tasks: list, finishMin: finish, say, clashes: clashes.slice(0, 3), changed: [...new Set(changed)] };
}

// ----- Phase 4: Midday and EOD as tasks, done from evidence (docs/AURA-DAY-AGENT.md
// sections 5, 8, 9; owner's Decisions 1 and 5) -----
// Every plan carries the two emails: Midday 12:30-13:00 and the EOD in the 30 minutes
// before the planned finish, which moves when the finish moves. Both tick themselves
// when the email is accepted (lib/dailyEmail finalizeDailyEmail -> ui/planEvidence).

export const MIDDAY_START = 12 * 60 + 30; // owner 19 Nov (Decision 5)
export const EMAIL_MINUTES = 30;
/** The lead hears about a missing EOD this long after the TA's planned finish - the same
 *  half hour the old 18:00 EOD and 18:30 digest kept apart. */
export const LEAD_AFTER_MIN = 30;

export const eodStart = (finishMin: number) => Math.max(0, finishMin - EMAIL_MINUTES);

/** The draft with the Midday and EOD tasks in it: added when missing, the EOD placed
 *  before the finish. Times the TA gave the Midday are kept. */
export function withDayEmails(tasks: DraftTask[], finishMin: number): DraftTask[] {
  const keys = new Set(tasks.map((t) => t.key));
  const free = (base: string) => {
    let k = base;
    for (let i = 2; keys.has(k); i++) k = `${base}-${i}`;
    keys.add(k);
    return k;
  };
  const out = tasks.map((t) => (t.kind === "eod_email" ? { ...t, startMin: eodStart(finishMin), minutes: EMAIL_MINUTES } : t));
  if (!out.some((t) => t.kind === "midday_email") && MIDDAY_START + EMAIL_MINUTES <= finishMin)
    out.push({ key: free("midday"), title: "Send the Midday email", kind: "midday_email", startMin: MIDDAY_START, minutes: EMAIL_MINUTES, priority: "high" });
  if (!out.some((t) => t.kind === "eod_email"))
    out.push({ key: free("eod"), title: "Send the end-of-day email", kind: "eod_email", startMin: eodStart(finishMin), minutes: EMAIL_MINUTES, priority: "high" });
  return out.sort((a, b) => a.startMin - b.startMin);
}

/** A fresh plan over an approved one (16 Dec 2026, owner: a position added mid-day, then
 *  "plan my day" again). What is done, skipped or carried stays as it is; the new tasks
 *  replace what was still open. A Midday or EOD already done is not planned again, and a
 *  new key that an old task holds gets its own (with its dependsOn following). */
export function replanTasks(kept: { key: string; kind: string }[], input: DraftTask[], finishMin: number): DraftTask[] {
  const doneKinds = new Set<string>(kept.map((t) => t.kind).filter((k) => k === "midday_email" || k === "eod_email"));
  const taken = new Set(kept.map((t) => t.key));
  const fresh = withDayEmails(input, finishMin).filter((t) => !doneKinds.has(t.kind));
  const renamed = new Map<string, string>();
  for (const t of fresh) {
    let k = t.key;
    for (let i = 2; taken.has(k); i++) k = `${t.key}-r${i}`;
    taken.add(k);
    if (k !== t.key) renamed.set(t.key, k);
  }
  return fresh.map((t) => ({ ...t, key: renamed.get(t.key) ?? t.key, ...(t.dependsOn ? { dependsOn: renamed.get(t.dependsOn) ?? t.dependsOn } : {}) }));
}

/** Which open tasks an accepted email ticks: its kind, on that position or on none. */
export function ticksFor(tasks: { key: string; kind: string; jobId?: string | null; state: TaskState }[], kind: "midday_email" | "eod_email", jobId: string): string[] {
  return tasks.filter((t) => t.kind === kind && OPEN(t) && (!t.jobId || t.jobId === jobId)).map((t) => t.key);
}

/** The EOD "ready check" said before the EOD: how many checks are done and what is open. */
/** A plan task done by a check turning green (3 Dec 2026, owner): the task's own words
 *  name the check, on the same position. Only these; anything less clear stays manual. */
const CHECK_WORDS: [RegExp, string][] = [
  [/suggestion/i, "suggestions"],
  [/\bjd\b|job description/i, "jd_review"],
  [/linkedin post|post on linkedin|\bpost\b/i, "linkedin_post"],
  [/excel|profiles?\b/i, "excel_profiles"],
  [/chatgpt/i, "chatgpt"],
];
export function checkTicks(tasks: { key: string; title: string; kind: string; jobId?: string | null; state: TaskState }[], jobId: string, complete: Set<string>): string[] {
  return tasks
    .filter((t) => OPEN(t) && t.jobId === jobId && !EMAIL(t))
    .filter((t) => CHECK_WORDS.some(([re, key]) => re.test(t.title) && complete.has(key)))
    .map((t) => t.key);
}

export function readyText(checks: { label: string; done: boolean }[]): string {
  if (!checks.length) return "Time to prepare your end-of-day email.";
  const open = checks.filter((c) => !c.done);
  if (!open.length) return `All ${checks.length} checks done. Ready for the EOD?`;
  const names = open.slice(0, 2).map((c) => c.label.toLowerCase());
  const more = open.length > 2 ? ` and ${open.length - 2} more` : "";
  return `${checks.length - open.length} of ${checks.length} checks done; still open: ${names.join(", ")}${more}. Ready for the EOD?`;
}

// ----- Phase 5: the summary, carry-over and close (docs/AURA-DAY-AGENT.md section 10) -----
// The summary is plain counting over the plan's own tasks and history - no model, so it
// is always true. Open work is carried, never marked done.

export type SumTask = { title: string; state: TaskState; doneBy?: string | null; reason?: string | null; history?: { what: string }[] };

export function summaryOf(tasks: SumTask[]): string {
  const counted = tasks.filter((t) => t.state !== "skipped");
  const done = counted.filter((t) => t.state === "done");
  const byAura = done.filter((t) => t.doneBy === "system").length;
  const skipped = tasks.filter((t) => t.state === "skipped");
  const carried = tasks.filter((t) => t.state === "carried" || OPEN(t));
  const moved = tasks.filter((t) => (t.history ?? []).some((h) => h.what.includes("→"))).length;
  const names = (list: SumTask[], why = false) =>
    list.slice(0, 3).map((t) => (why && t.reason ? `${t.title} (${t.reason})` : t.title)).join(", ") + (list.length > 3 ? ` and ${list.length - 3} more` : "");
  const parts = [`${done.length} of ${counted.length} done${byAura ? ` (${byAura} ticked by AURA)` : ""}.`];
  if (skipped.length) parts.push(`Skipped: ${names(skipped, true)}.`);
  if (moved) parts.push(`${moved} moved during the day.`);
  parts.push(carried.length ? `Carried to tomorrow: ${names(carried)}.` : "Nothing carried to tomorrow.");
  return parts.join(" ");
}

/** What the plan would look like with the suggested changes applied in order, in words.
 *  A change that no longer fits (its task was finished) is left out. */
export function preview(tasks: TalkTask[], changes: Change[], finishMin: number, nowMin: number): { lines: string[]; tasks: TalkTask[]; finishMin: number } {
  let list = tasks;
  let finish = finishMin;
  const lines: string[] = [];
  for (const c of changes) {
    const r = applyChange(list, c, finish, nowMin);
    if ("refused" in r) continue;
    lines.push([r.say, ...r.clashes].join(" "));
    list = r.tasks;
    finish = r.finishMin;
  }
  return { lines, tasks: list, finishMin: finish };
}

const OPS: ChangeOp[] = ["extend", "move", "set_end", "snooze", "shift_pending", "add", "skip", "set_finish", "done", "swap", "tomorrow", "undo"];
/** A change named by the model, checked: only a known op, a real open task key, sane numbers.
 *  null = not a change; { ask } = the model asked which task. */
export function checkChange(raw: unknown, keys: Set<string>): Change | { ask: string } | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  if (typeof r.ask === "string" && r.ask.trim()) return { ask: r.ask.trim().slice(0, 200) };
  if (!OPS.includes(r.op as ChangeOp)) return null;
  const num = (x: unknown) => (typeof x === "number" && Number.isFinite(x) ? Math.round(x) : undefined);
  const key = typeof r.key === "string" && keys.has(r.key) ? r.key : undefined;
  if (typeof r.key === "string" && !key) return null;
  const other = typeof r.with === "string" && keys.has(r.with) ? r.with : undefined;
  if (typeof r.with === "string" && !other) return null;
  return {
    op: r.op as ChangeOp,
    key,
    minutes: num(r.minutes),
    atMin: num(r.atMin),
    title: typeof r.title === "string" ? r.title.slice(0, 120) : undefined,
    reason: typeof r.reason === "string" ? r.reason.slice(0, 300) : undefined,
    all: r.all === true ? true : undefined,
    with: other,
  };
}
