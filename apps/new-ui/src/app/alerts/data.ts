// The bell's alerts (owner's design G1, 14 Nov 2026): "Needs you" (something to do)
// above "Updates" (good to know). Old system: the person's latest notifications, each a
// link to where the work is, unread ones marked, "Mark all read".
// ponytail: sample alerts in memory; with the backend, the notifications table.

import { useSyncExternalStore } from "react";

export type Icon = "task" | "chat" | "person" | "bell";
/** `href` null = nothing to open (a system problem an admin only needs to read): pressing it just marks it read. */
export type Alert = { id: string; icon: Icon; title: string; body: string; href: string | null; needs: boolean; unread: boolean; /** A new Scoop: Today shows its red dot. */ scoop?: boolean; /** Someone else's: the admin's bell only. */ team?: boolean };

// Signed in, nothing shows until the person's own arrive (1 Dec 2026: everyone saw the
// same four sample alerts while theirs loaded, or when the read failed).
const SIGNED_IN = !!(process.env.NEXT_PUBLIC_CONVEX_URL && process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);
const SAMPLE: Alert[] = [
  { id: "a1", icon: "task", title: "Rashmi gave you strategies", body: "Finance Manager · accept to start", href: "/openings/demo", needs: true, unread: true },
  { id: "a2", icon: "chat", title: "Director replied on the SAP set", body: "2 shortlisted — book interviews", href: "/openings/demo", needs: true, unread: true },
  { id: "a3", icon: "person", title: "You were added to HR Business Partner", body: "Dialog Axiata · by Rashmi", href: "/openings/demo", needs: false, unread: false },
  { id: "a4", icon: "bell", title: "Kasun Perera replied on WhatsApp", body: "Salary and notice read by AI", href: "/openings/demo", needs: false, unread: false },
  { id: "t1", icon: "task", title: "End-of-day email not sent", body: "Dilini Ranasinghe · Senior Accountant", href: "/openings/demo", needs: false, unread: false, team: true },
  { id: "t2", icon: "chat", title: "Nimal Silva replied on WhatsApp", body: "Chathura Sampath · Brand Manager", href: "/openings/demo", needs: false, unread: false, team: true },
];
let alerts: Alert[] = SIGNED_IN ? [] : SAMPLE;

const listeners = new Set<() => void>();
const subscribe = (f: () => void) => {
  listeners.add(f);
  return () => void listeners.delete(f);
};
export const useAlerts = () => useSyncExternalStore(subscribe, () => alerts, () => alerts);
function set(next: Alert[]) {
  alerts = next;
  listeners.forEach((f) => f());
}
// Signed in (19 Nov, D4): the bell is the person's real notifications, put here by
// backend.tsx (LiveBell) from ui/day:bell; reading one also saves it there.
let saveRead: ((id?: string) => void) | null = null;
export function setLiveAlerts(next: Alert[], save: (id?: string) => void) {
  saveRead = save;
  set(next);
}
export const markRead = (id?: string) => {
  saveRead?.(id);
  set(alerts.map((a) => (!id || a.id === id ? { ...a, unread: false } : a)));
};
/** A new update rings the bell (newest first). */
export const pushAlert = (a: Omit<Alert, "id" | "unread">) => set([{ ...a, id: `a${Date.now()}`, unread: true }, ...alerts]);
