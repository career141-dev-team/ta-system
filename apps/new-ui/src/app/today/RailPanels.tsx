"use client";

// Today's rail, above the checks (1 Dec 2026, meeting 1.6): what is new, in four
// quiet groups - Scoops (a red dot), notifications, the current plan and the update
// AURA suggests to it. A group with nothing to say is not drawn.
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { markRead, useAlerts, type Alert } from "../alerts/data";
import { petSay } from "@/lib/pet";
import { hm, useDayPlan } from "./PlanApproval";

const SHOWN = 3;

function Group({ title, count, red, children }: { title: string; count?: number; red?: boolean; children: ReactNode }) {
  return (
    <section>
      <h2 className="flex items-center gap-2 text-[max(0.75rem,11px)] font-medium uppercase tracking-[0.06em] text-ink-3">
        {red && <span aria-hidden="true" className="size-2 shrink-0 rounded-full bg-danger" />}
        {title}
        {count ? <span className="rounded-full bg-surface-2 px-1.5 text-ink-2">{count}</span> : null}
      </h2>
      <div className="mt-2 flex flex-col gap-1.5">{children}</div>
    </section>
  );
}

function Row({ a }: { a: Alert }) {
  const words = (
    <>
      <span className="block truncate text-[max(0.875rem,12px)] text-ink">{a.title}</span>
      <span className="block truncate text-[max(0.8125rem,11px)] text-ink-3">{a.body}</span>
    </>
  );
  const look = "block rounded-sm px-2 py-1 text-left transition-colors hover:bg-surface-2";
  return a.href ? (
    <Link href={a.href} onClick={() => markRead(a.id)} className={look}>{words}</Link>
  ) : (
    <button type="button" onClick={() => markRead(a.id)} className={look}>{words}</button>
  );
}

export default function RailPanels() {
  const unread = useAlerts().filter((a) => a.unread);
  const scoops = unread.filter((a) => a.scoop);
  const others = unread.filter((a) => !a.scoop);
  const { plan, decide } = useDayPlan();
  const [busy, setBusy] = useState(false);
  const running = plan && plan.state === "approved" ? plan : null;
  const next = running?.tasks.filter((t) => t.state === "planned" || t.state === "doing").sort((a, b) => a.startMin - b.startMin)[0];
  const update = running?.pending ?? [];
  const answer = async (take: boolean) => {
    setBusy(true);
    const r = await decide(take).catch(() => ({ ok: false, message: "Could not save. Try again." }));
    setBusy(false);
    petSay(r.ok ? "done" : "failed", r.message);
  };
  if (!scoops.length && !others.length && !running) return null;
  return (
    <div className="flex flex-col gap-[max(1.25rem,12px)] max-md:gap-3">
      {update.length > 0 && (
        <div className="rounded-md bg-violet-soft px-3 py-3">
          <Group title="Suggested update" count={update.length}>
            <ul className="space-y-1">
              {update.map((line, i) => (
                <li key={i} className="text-[max(0.8125rem,11.5px)] text-ink">{line}</li>
              ))}
            </ul>
            <p className="text-[max(0.75rem,11px)] text-ink-2">Your approved plan stays until you approve this.</p>
            <div className="mt-1 flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => void answer(true)} className="rounded-full bg-brand px-3.5 py-1.5 text-[max(0.8125rem,11.5px)] font-medium text-white hover:bg-brand-strong disabled:opacity-50">
                Approve
              </button>
              <button type="button" disabled={busy} onClick={() => void answer(false)} className="rounded-full px-3 py-1.5 text-[max(0.8125rem,11.5px)] text-ink-2 hover:text-ink disabled:opacity-50">
                Keep my plan
              </button>
            </div>
          </Group>
        </div>
      )}
      {scoops.length > 0 && (
        <Group title="New Scoops" count={scoops.length} red>
          {scoops.slice(0, SHOWN).map((a) => <Row key={a.id} a={a} />)}
        </Group>
      )}
      {others.length > 0 && (
        <Group title="Notifications" count={others.length}>
          {others.slice(0, SHOWN).map((a) => <Row key={a.id} a={a} />)}
        </Group>
      )}
      {running && (
        <Group title="Current plan">
          <p className="px-2 text-[max(0.875rem,12px)] text-ink">{running.tally.done} of {running.tally.of} done</p>
          {next && <p className="truncate px-2 text-[max(0.8125rem,11px)] text-ink-3">Next {hm(next.startMin)} · {next.title}</p>}
        </Group>
      )}
    </div>
  );
}
