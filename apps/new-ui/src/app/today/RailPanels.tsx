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
const MORE = 5;

function Group({ title, count, children }: { title: string; count?: number; children: ReactNode }) {
  return (
    <section className="px-[max(0.75rem,8px)]">
      <h2 className="flex items-center gap-2 border-b border-border pb-[max(0.375rem,5px)] pt-[max(0.875rem,6px)] text-[13.5px] font-medium uppercase tracking-[0.06em] text-ink-3">
        {title}
        {count ? <span className="ml-auto text-[12px] tracking-normal text-brand">{count}</span> : null}
      </h2>
      <div className="mt-[max(0.5rem,5px)] flex flex-col gap-1">{children}</div>
    </section>
  );
}

/** One notification: the spark box, the title, "new". A Scoop's box is red. */
function Row({ a }: { a: Alert }) {
  const words = (
    <>
      <span aria-hidden="true" className={"flex size-[max(1.25rem,16px)] shrink-0 items-center justify-center rounded-full " + (a.scoop ? "bg-danger-soft text-danger" : "bg-violet-soft text-violet")}>
        <svg viewBox="0 0 24 24" fill="currentColor" className="size-1/2"><path d="M12 2l2.4 7.6L22 12l-7.6 2.4L12 22l-2.4-7.6L2 12l7.6-2.4z" /></svg>
      </span>
      <span className="min-w-0 flex-1">
        <span className={"block truncate text-[13.5px] " + (a.unread ? "text-ink" : "text-ink-2")}>{a.title}</span>
        {/* Which position it is about (the alert's own line, e.g. "Finance Manager · accept to start"). */}
        {a.body && <span className="block truncate text-[12px] text-ink-3">{a.body}</span>}
      </span>
      {a.unread && <span className="shrink-0 text-[12px] text-violet">new</span>}
    </>
  );
  const look = "-mx-[max(0.75rem,8px)] flex items-center gap-[max(0.75rem,8px)] rounded-[max(0.875rem,10px)] px-[max(0.75rem,8px)] py-[max(0.6875rem,7px)] text-left transition-colors hover:bg-surface-2";
  return a.href ? (
    <Link href={a.href} title={a.body} onClick={() => markRead(a.id)} className={look}>{words}</Link>
  ) : (
    <button type="button" title={a.body} onClick={() => markRead(a.id)} className={look}>{words}</button>
  );
}

export default function RailPanels() {
  // Recent notifications, not only unread ones (3 Dec 2026, owner: read ones vanished
  // and there was no way to see more): new first (Scoops on top), then the read ones.
  const mine = useAlerts().filter((a) => !a.team);
  const unread = mine.filter((a) => a.unread);
  const [limit, setLimit] = useState(SHOWN);
  const recent = [...mine].sort((a, b) => Number(b.unread) - Number(a.unread) || Number(!!b.scoop) - Number(!!a.scoop));
  const shown = recent.slice(0, limit);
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
  if (!mine.length && !running) return null;
  return (
    <div className="flex flex-col gap-[max(1.25rem,12px)] max-md:gap-3">
      {update.length > 0 && (
        <div className="rounded-md bg-violet-soft px-3 py-3">
          <Group title="Suggested update" count={update.length}>
            <ul className="space-y-1">
              {update.map((line, i) => (
                <li key={i} className="text-[12.5px] text-ink">{line}</li>
              ))}
            </ul>
            <p className="text-[12px] text-ink-2">Your approved plan stays until you approve this.</p>
            <div className="mt-1 flex flex-wrap gap-2">
              <button type="button" disabled={busy} onClick={() => void answer(true)} className="rounded-full bg-brand px-3.5 py-1.5 text-[12.5px] font-medium text-white hover:bg-brand-strong disabled:opacity-50">
                Approve
              </button>
              <button type="button" disabled={busy} onClick={() => void answer(false)} className="rounded-full px-3 py-1.5 text-[12.5px] text-ink-2 hover:text-ink disabled:opacity-50">
                Keep my plan
              </button>
            </div>
          </Group>
        </div>
      )}
      {mine.length > 0 && (
        <Group title="Notifications" count={unread.length}>
          {shown.map((a) => <Row key={a.id} a={a} />)}
          {recent.length > limit && (
            <button type="button" onClick={() => setLimit((n) => n + MORE)} className="self-start px-2 py-1 text-[12.5px] font-medium text-brand hover:underline">
              Show {Math.min(MORE, recent.length - limit)} more
            </button>
          )}
        </Group>
      )}
      {running && (
        <Group title="Current plan">
          <p className="px-2 text-[13.5px] text-ink">{running.tally.done} of {running.tally.of} done</p>
          {next && <p className="truncate px-2 text-[12.5px] text-ink-3">Next {hm(next.startMin)} · {next.title}</p>}
        </Group>
      )}
    </div>
  );
}
