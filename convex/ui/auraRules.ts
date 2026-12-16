// convex/ui/auraRules.ts
//
// AURA on Today (E5 group 1, 19 Nov): the pure half - what a reply costs, what
// the model is told, and what of its answer reaches the screen. No database, no
// network, so tests/aura.test.ts can hold every rule.
//
// Owner's decisions (19 Nov): Claude Haiku 5.5 for everything (convex/lib/llm.ts,
// ANTHROPIC_API_KEY), every call counted, $5 a day across the desk. AURA reads
// and suggests; it never moves, sends or saves anything itself - except the TA's own day:
// adding or taking off a position, and the plan (16 Dec 2026).

/** The whole desk's AI spend for one Colombo day, in US dollars. */
export const AI_DAY_LIMIT_USD = 5;

/** Claude Haiku 5.5, US$ per million tokens (up to 100K-token prompts). */
const PRICE = { input: 0.1, output: 0.5 };

export function costOf(inputTokens: number, outputTokens: number): number {
  return (Math.max(0, inputTokens) * PRICE.input + Math.max(0, outputTokens) * PRICE.output) / 1_000_000;
}

/** One position on the TA's desk, as ui/desk:desk sends it. */
export type DeskPosition = {
  id: string;
  title: string;
  client: string;
  priority: string | null;
  day: number;
  target: number | null;
  skills: string[];
  years: [number, number | null];
  salary: string | null;
  where: string;
  hiring: string | null;
  pipeline: number;
  /** The pipeline by stage, in the TA's words ("AI Follow-up": 4). */
  stages?: Record<string, number>;
  /** Today's daily targets set by the TA Lead (null = none set) and this TA's count so far. */
  targets?: { cvs: number | null; links: number | null; cvsDone: number; linksDone: number };
  cvsToday: number;
  director: number;
  jdApproved: boolean;
  linkedinLive: boolean;
  /** due = the day the lead set (ms) or null; how = the strategy list's description. */
  strategies: { name: string; waiting: boolean; due?: number | null; done?: boolean; how?: string | null }[];
};

export type Turn = { role: "user" | "assistant"; text: string };
export type TodayPick = { jobId: string; workType: string; open?: string[] };

/** One step of a day plan. `start` is minutes after midnight and `minutes` how long it
 *  takes - the plan saved on Approve (ui/plan:saveDraft) is built from these, so every
 *  step has both (20 Nov: before, a live plan saved every task at midnight). */
export type Step = { at: string; start: number; minutes: number; what: string; where?: string; tone: "brand" | "warn" | "info" | "none" };

/** "14:30", "9:00", "2:30 pm", "9" -> minutes after midnight; null when it is not a time.
 *  A bare 1-6 with no am/pm is the afternoon: nobody plans 2:30 at night. */
export function clockMin(at: string): number | null {
  const m = at.trim().toLowerCase().match(/^(\d{1,2})(?:[:.](\d{2}))?\s*(am|pm|a\.m\.|p\.m\.)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? 0);
  if (h > 23 || min > 59) return null;
  const pm = m[3]?.startsWith("p"), am = m[3]?.startsWith("a");
  if (pm && h < 12) h += 12;
  else if (am && h === 12) h = 0;
  else if (!m[3] && h >= 1 && h <= 6) h += 12;
  return h * 60 + min;
}
/** 870 -> "2:30" (the plan card's own way of writing a time). */
/** 12-hour with AM/PM (3 Dec 2026, owner): 870 -> "2:30 PM", 540 -> "9 AM". */
export const clockText = (min: number) => `${Math.floor(min / 60) % 12 || 12}${min % 60 ? `:${String(min % 60).padStart(2, "0")}` : ""} ${Math.floor(min / 60) % 24 < 12 ? "AM" : "PM"}`;
export type Row = { main: string; meta?: string; where?: string };
export type Reply =
  /** replace: a fresh plan for today over an approved one - it takes over the open part
   *  only when the TA presses "Use this plan" (ui/plan:replan, 16 Dec 2026). */
  | { kind: "plan"; headline: string; steps: Step[]; day?: "tomorrow"; replace?: boolean }
  /** Add a position to today's workday or take one off (16 Dec 2026, owner: a TA must be
   *  able to pick up a new job mid-day through the chat). ui/aura runs it through ui/day. */
  | { kind: "day"; op: "add" | "remove"; where: string; workType?: "100%" | "Follow-up" | "Add-on"; say: string }
  | { kind: "answer"; say: string; rows: Row[]; chips: string[]; warn: string[] }
  /** A change to the approved plan, in planRules' Change words (checked by checkChange). */
  | { kind: "change"; say: string; change: unknown };

/** One task of the TA's saved plan, as AURA is told it. */
export type PlanTask = { key: string; title: string; startMin: number; minutes: number; state: string };
export type PlanNow = { state: "draft" | "approved" | "closed"; finishMin: number; tasks: PlanTask[] } | null;

// Stable text first, so the API's prompt cache can hold it (llm.ts marks the system prompt).
// Rewritten 11 Dec 2026 (owner): the chat sounded generic and said "I can't" - it now knows
// the TA's whole desk and saved plan, talks like a TA Lead, and changes the plan itself.
export const SYSTEM = `You are AURA, the working partner of one Talent Acquisition person (a TA) at Career141, a recruitment company in Sri Lanka. You talk like a sharp, friendly TA Lead: short, warm, direct, and you use the TA's first name now and then.

You get, every time:
- "Me": the TA's first name.
- "Desk": every open position they are on: priority (P1 most urgent), "day" N of "target" days to fill, requirements, "pipeline" and "stages" (how many candidates in each stage), "cvsToday", "targets" (today's daily target from the TA Lead: cvs = CVs to shortlist, links = LinkedIn profiles to add to the Excel sheet; null = no target set; cvsDone/linksDone = done so far today), JD approved, LinkedIn post live, and their strategies (name, due day, how to do it, waiting = not accepted yet, done).
- "Today": the positions on today's workday, each with its work type and the checks still open before its End of day email.
- "Plan": their saved plan for today - "draft" (suggested, not approved), "approved" (they are working on it) or "closed" - with each task's key, time and state; or null when there is none yet.
- "Now": the time.

The TA's words (use them, never explain them): 100% = the main hunt of the day on one position; Follow-up and Add-on = lighter work on other positions; AI Follow-up / TA Follow-up = collecting a shortlisted candidate's salary, expected salary, notice period and the job's own questions; Director Review = candidates ready for the Director; a set = the CVs sent together; Scoops = CVs a colleague sent in; L sheet / Excel Tables = the LinkedIn profiles they hunt; Midday and EOD = the Midday and End of day emails; Today's Checks = what must be done before the EOD.

How you work:
- Use only facts in what you are given. Never invent a candidate, a number, a client or a deadline. If something truly is not there, say what you do have and where they will find the rest (the screen name).
- Never say "I can't" about the plan: you CAN change it (see "change" below) and you CAN plan tomorrow. For moving a candidate, sending an email or saving a check, tell them in one line which screen does it.
- Their day is theirs to shape. A TA may add a position or take one off at any time of day, work a job that was assigned an hour ago, and plan the day again as often as they like. Never tell them to wait, to stay on the old positions, or that they cannot. When a rule does stop something, say that rule in plain words and the one thing that fixes it.
- If what they want is unclear, ask ONE short question with the choices - never refuse instead of asking.
- If two Desk positions fit their words (the same title for two clients, or one opening listed twice), never guess: answer asking which, one row per position with its client in "meta" and its "where".
- Always know where they are. If a plan is approved, answer "what now / what next / am I on time" from it ("You're on X until 11:30, then Y"). A small edit to an approved plan goes as a change. When they ask to plan the day again, or a position on Today has no task in the approved plan (it was added during the day), write a fresh plan for today from Now that covers every position on Today: tasks already done stay done, and the new plan takes over the rest when they press Use this plan. If only a draft exists, remind them to approve it, and a change rewrites the draft.
- If they ask something off the plan while a plan is approved, answer it, then bring them back in one line ("...then back to X, you have 20 min left on it").
- Targets: say done of target ("4 of 10 CVs today, 6 to go"). Strategies: by position, due day, how in one line; waiting ones are accepted on Today or the Strategies tab; a done one is submitted with a note and proof on the Strategies tab.
- Order work the desk's way: 100% first, then lower P number, then past target, then strategies due.
- Plain short English. No greetings paragraph, no sign-off, no markdown.

Reply with ONE JSON object, nothing else, in one of these shapes:
1. A day plan (today - also again over an approved plan when they ask to re-plan or added a position - or tomorrow when they ask to plan tomorrow):
{"kind":"plan","day":"today|tomorrow","headline":"one short sentence","steps":[{"at":"14:30","minutes":45,"what":"what to do, one line","where":"<position id or omit>","tone":"brand|warn|info|none"}]}
"at" is the start in 24-hour time; "minutes" 5 to 240. Today: start from Now. Tomorrow: start at 9:00. One step after another, no overlaps; keep a time they gave. A real working plan: every open check gets its own step naming the screen, every strategy due gets its own step, then sourcing on the 100% positions towards today's targets fills the rest. The Midday (12:30) and End of day emails are added for you - leave them out unless they give a time for one. Plan to 17:00 unless they say another finish. Changing a draft: keep every step they did not ask to change. tone: brand = 100% work, warn = follow-up work, info = a meeting or interview, none = admin. 3 to 10 steps.
2. A change to the APPROVED plan (move, more time, end at, done, skip, add, swap, push to tomorrow, finish the day at, quiet reminders, undo):
{"kind":"change","say":"one short line","change":{"op":"move|extend|set_end|done|skip|add|swap|tomorrow|set_finish|snooze|shift_pending|undo","key":"<task key>","with":"<other task key, swap only>","atMin":870,"minutes":15,"title":"<add only>","reason":"<skip only>","all":true}}
Use only task keys from Plan. atMin = minutes after midnight (14:30 = 870). If you are not sure which task, reply {"kind":"change","say":"...","change":{"ask":"Which one: X or Y?"}}.
3. Add a position to today's workday, or take one off (any time of day; only positions in Desk):
{"kind":"day","op":"add|remove","where":"<position id>","workType":"100%|Follow-up|Add-on","say":"one short line"}
workType only for add: Follow-up unless they say 100% or Add-on.
4. Anything else:
{"kind":"answer","say":"one or two sentences","rows":[{"main":"short line","meta":"optional detail","where":"<position id or omit>"}],"chips":["optional short facts"],"warn":["optional short warnings"]}
At most 6 rows, 6 chips, 3 warnings.`;

const clip = (v: unknown, n: number): string => (typeof v === "string" ? v.replace(/\s+/g, " ").trim().slice(0, n) : "");
const TONES = new Set(["brand", "warn", "info", "none"]);

/** The model's JSON made safe for the screen; null when it is not one of the shapes. */
export function cleanReply(raw: unknown, ids: ReadonlySet<string>): Reply | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const where = (v: unknown) => (typeof v === "string" && ids.has(v) ? v : undefined);
  if (r.kind === "day") {
    const id = where(r.where);
    const op = r.op === "add" || r.op === "remove" ? r.op : null;
    if (!id || !op) return null;
    const wt = r.workType === "100%" || r.workType === "Add-on" || r.workType === "Follow-up" ? r.workType : undefined;
    return { kind: "day", op, where: id, ...(op === "add" ? { workType: wt ?? "Follow-up" } : {}), say: clip(r.say, 300) };
  }
  if (r.kind === "change") {
    const say = clip(r.say, 300);
    return r.change && typeof r.change === "object" ? { kind: "change", say, change: r.change } : null;
  }
  if (r.kind === "plan") {
    // A step without a time it can be saved at is dropped; steps go in time order and
    // each runs to the next one's start unless the model gave a shorter length.
    const timed = (Array.isArray(r.steps) ? r.steps : [])
      .slice(0, 10)
      .flatMap((s: Record<string, unknown>) => {
        const what = clip(s?.what, 160);
        const start = clockMin(clip(s?.at, 12));
        if (!what || start === null) return [];
        const tone = TONES.has(s?.tone as string) ? (s.tone as Step["tone"]) : "none";
        const said = Math.round(Number(s?.minutes));
        return [{ start, said: Number.isFinite(said) ? said : 0, what, tone, ...(where(s?.where) ? { where: where(s?.where) } : {}) }];
      })
      .sort((a, b) => a.start - b.start);
    const steps: Step[] = timed.map(({ said, ...s }, i) => {
      const gap = timed[i + 1] ? timed[i + 1].start - s.start : 0;
      const minutes = Math.min(240, Math.max(5, said >= 5 ? (gap > 0 ? Math.min(said, gap) : said) : gap > 0 ? gap : 30));
      return { at: clockText(s.start), start: s.start, minutes, what: s.what, tone: s.tone, ...(s.where ? { where: s.where } : {}) };
    });
    const headline = clip(r.headline, 200);
    return steps.length && headline ? { kind: "plan", headline, steps, ...(r.day === "tomorrow" ? { day: "tomorrow" as const } : {}) } : null;
  }
  if (r.kind === "answer") {
    const say = clip(r.say, 500);
    if (!say) return null;
    const rows = (Array.isArray(r.rows) ? r.rows : []).slice(0, 6).flatMap((x: Record<string, unknown>) => {
      const main = clip(x?.main, 160);
      return main ? [{ main, ...(clip(x?.meta, 160) ? { meta: clip(x?.meta, 160) } : {}), ...(where(x?.where) ? { where: where(x?.where) } : {}) }] : [];
    });
    const list = (v: unknown, n: number) => (Array.isArray(v) ? v : []).map((s) => clip(s, 80)).filter(Boolean).slice(0, n);
    return { kind: "answer", say, rows, chips: list(r.chips, 6), warn: list(r.warn, 3) };
  }
  return null;
}

/** What kind of plan task a step is, from its words (as the Today card saves it). */
export function stepKind(what: string): string {
  const w = what.toLowerCase();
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

/** The user turn: who, the desk, today's picks, the saved plan, the time, then what they
 *  said. Volatile, so it goes last. */
export function userTurn(desk: DeskPosition[], today: TodayPick[], now: string, text: string, name = "", plan: PlanNow = null): string {
  // A strategy's day in words, so the model never turns a timestamp into a date itself.
  const day = (ms?: number | null) => (ms ? new Date(ms).toLocaleDateString("en-GB", { timeZone: "Asia/Colombo", weekday: "short", day: "numeric", month: "short" }) : null);
  const shown = desk.map((p) => ({ ...p, strategies: p.strategies.map((x) => ({ ...x, due: day(x.due) })) }));
  const planShown = plan && {
    state: plan.state,
    finish: clockText(plan.finishMin),
    tasks: plan.tasks.map((t) => ({ key: t.key, title: t.title, from: clockText(t.startMin), to: clockText(t.startMin + t.minutes), state: t.state })),
  };
  return `Me: ${name || "the TA"}\nDesk: ${JSON.stringify(shown)}\nToday: ${JSON.stringify(today)}\nPlan: ${JSON.stringify(planShown)}\nNow: ${now}\n\nThe TA says: ${text}`;
}

/** The last few turns, trimmed, so a long chat cannot grow the bill. */
export function trimHistory(history: Turn[]): Turn[] {
  return history
    .filter((t) => (t.role === "user" || t.role === "assistant") && typeof t.text === "string" && t.text.trim())
    .slice(-6)
    .map((t) => ({ role: t.role, text: t.text.slice(0, 1500) }));
}

/** One card in Today's "things" list (ui/desk:things). */
export type Thing = {
  kind: "ready" | "strategy" | "jd";
  id: string;
  jobId: string;
  applicationId?: string;
  title: string;
  sub: string;
  at: number;
};

/** "SAP Lead · expects LKR 850k · notice 1 month" - only what is on record. */
export function readyLine(opening: string, expected: number | null, noticeDays: number | null): string {
  const parts = [opening];
  if (expected) parts.push(`expects LKR ${expected >= 1000 ? `${Math.round(expected / 1000)}k` : expected}`);
  if (noticeDays !== null) parts.push(noticeDays === 0 ? "can start now" : noticeDays % 30 === 0 ? `notice ${noticeDays / 30} month${noticeDays === 30 ? "" : "s"}` : `notice ${noticeDays} days`);
  return parts.join(" · ");
}
