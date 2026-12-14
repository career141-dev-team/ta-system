"use client";

// AURA's day-plan reminders on screen, phase 2 (owner 19 Nov 2026, docs/AURA-DAY-AGENT.md
// section 6). The backend decides when a reminder is due (ui/planRemind) and writes it
// to the bell and to `lastReminder` on the TA's plan. This watcher, on every page, turns
// each new one into the pet's words - and, when the AURA tab is in the background and
// the TA allowed it, a browser pop-up (owner's Decision 3: app + browser, no WhatsApp).
// A reminder up to 15 minutes old when the page opens is still said (11 Dec 2026: the
// backend sends nothing older, and a TA who reloads should not miss "10 min left").
// A task reminder shakes the pet and speaks in a cloud, by name, with Done / +15 min /
// Open Today (owner 11 Dec 2026).

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";
import { door, useDoorAction, useDoorMutation, useDoorQuery } from "@/lib/backend";
import { useSignedInPerson } from "@/lib/role";
import { petSay, type PetMood } from "@/lib/pet";

type Reminder = { at: number; text: string; key?: string; moment: string };
type Read = { ok: true; plan: { lastReminder: Reminder | null; tasks: { key: string; title: string; state: string }[] } | null } | { ok: false } | undefined;

const MOOD: Record<string, PetMood> = { start: "remind", near: "remind", over: "remind", still: "remind", approve: "waiting", done: "done", evening: "waiting" };
const SEEN = "ta-ui:aura-reminder-seen";

/** Ask once, from a press (browsers only allow it then): may AURA pop up when the tab is hidden? */
export function askForPopups() {
  try {
    if (typeof Notification !== "undefined" && Notification.permission === "default") void Notification.requestPermission();
  } catch {
    // Some browsers have no Notification at all: the pet and the bell still work.
  }
}

export default function PlanReminders() {
  const signed = useSignedInPerson() !== null;
  const read = useDoorQuery(door.planToday, signed ? {} : "skip") as Read;
  const last = read && read.ok ? read.plan?.lastReminder ?? null : null;
  const first = useRef(true);
  const router = useRouter();
  const snooze = useDoorMutation(door.planSnooze);
  const setTask = useDoorMutation(door.planSetTask);
  const change = useDoorAction(door.planChange);
  // Read inside the effect through a ref: the effect must run once per new reminder only.
  const tasks = useRef<{ key: string; title: string; state: string }[]>([]);
  const planTasks = read && read.ok ? read.plan?.tasks : undefined;
  useEffect(() => {
    tasks.current = planTasks ?? [];
  }, [planTasks]);

  useEffect(() => {
    if (!last) return;
    let seen = 0;
    try {
      seen = Number(localStorage.getItem(SEEN) ?? 0);
    } catch {}
    if (last.at <= seen) return;
    try {
      localStorage.setItem(SEEN, String(last.at));
    } catch {}
    // On opening a page, an older reminder is history, not news.
    const stale = first.current && Date.now() - last.at > 15 * 60_000;
    first.current = false;
    if (stale) return;
    // A reminder can be acknowledged, quietened or acted on (3 Dec 2026, owner); news
    // (done, the day's summary) is only said.
    const asks = !["done", "summary"].includes(last.moment);
    const task = last.key ? tasks.current.find((t) => t.key === last.key && (t.state === "planned" || t.state === "doing")) : undefined;
    const open = { label: "Open Today", run: () => router.push("/today") };
    petSay(
      MOOD[last.moment] ?? "waiting",
      last.text,
      !asks
        ? undefined
        : task
          ? [
              { label: "Done", run: () => void setTask({ key: task.key, state: "done" }) },
              // "+15 min" through the plan's own rules: the task named by its title.
              ...(last.moment === "over" || last.moment === "still" || last.moment === "near"
                ? [{ label: "+15 min", run: () => void change({ text: `I need 15 more minutes on ${task.title}` }) }]
                : []),
              open,
            ]
          : [
              open,
              ...(last.moment === "approve"
                ? []
                : [
                    {
                      label: "Quiet 1 hour",
                      run: () => {
                        void snooze({ minutes: 60 })
                          .then((a) => {
                            const r = a as { ok?: boolean; message?: string } | undefined;
                            if (r?.message) petSay(r.ok ? "done" : "failed", r.message);
                          })
                          .catch(() => petSay("failed", "Could not pause reminders. Try again."));
                      },
                    },
                  ]),
              { label: "Got it" },
            ],
    );
    try {
      if (document.hidden && typeof Notification !== "undefined" && Notification.permission === "granted") {
        const n = new Notification("AURA", { body: last.text, tag: `aura-${last.key ?? last.moment}`, icon: "/aura-mark.png" });
        n.onclick = () => {
          window.focus();
          n.close();
        };
      }
    } catch {
      // A pop-up that cannot be shown is not a failure: the bell keeps it.
    }
  }, [last, router, snooze, setTask, change]);

  useEffect(() => {
    if (read && read.ok && !read.plan?.lastReminder) first.current = false;
  }, [read]);

  return null;
}
