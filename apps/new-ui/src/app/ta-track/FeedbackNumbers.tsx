"use client";

import { useEffect, useState } from "react";
import { door, queryOnce, useLive } from "@/lib/backend";
import { getViewed } from "@/lib/viewAs";
import { colomboDay } from "./data";

// Profile Feedback numbers (meeting, 30 Nov 2026): one TA, one month, per position -
// eye-marked profiles, feedback taken and sets sent. A TA sees their own; a lead opens
// any TA (owner, 30 Nov). Read once when shown and when the month or person changes.

type Counts = { eyeMarked: number; feedback: number; positive: number; notSuccessful: number; sets: number; cvs: number };
type Position = Counts & { openingId: string; title: string; client: string };
type Got = { key: string; positions?: Position[]; message?: string };

const COLUMNS: [keyof Counts, string][] = [
  ["eyeMarked", "Eye-marked"],
  ["feedback", "Feedback taken"],
  ["positive", "Positive"],
  ["notSuccessful", "Not successful"],
  ["sets", "Sets sent"],
  ["cvs", "CVs in sets"],
];

const SAMPLE: Position[] = [
  { openingId: "1", title: "Finance Manager", client: "Sample client", eyeMarked: 6, feedback: 4, positive: 3, notSuccessful: 1, sets: 2, cvs: 9 },
  { openingId: "2", title: "HR Executive", client: "Sample client", eyeMarked: 3, feedback: 1, positive: 0, notSuccessful: 1, sets: 1, cvs: 5 },
  { openingId: "3", title: "Sales Manager", client: "Sample client", eyeMarked: 0, feedback: 0, positive: 0, notSuccessful: 0, sets: 0, cvs: 0 },
];

/** This Colombo month and the five before it, newest first. */
function months(): [string, string][] {
  const [y, m] = colomboDay().split("-").map(Number);
  return Array.from({ length: 6 }, (_, i) => {
    const d = new Date(Date.UTC(y, m - 1 - i, 15));
    return [d.toISOString().slice(0, 7), new Intl.DateTimeFormat("en-GB", { month: "long", year: "numeric", timeZone: "UTC" }).format(d)];
  });
}

/** `userId` = the TA a lead has open; without it, the signed-in person's own. */
export default function FeedbackNumbers({ userId, title = "Profile Feedback numbers" }: { userId?: string; title?: string }) {
  const live = useLive();
  const [options] = useState(months);
  const [month, setMonth] = useState(options[0][0]);
  const [got, setGot] = useState<Got>();
  const key = `${userId ?? "me"}|${month}`;

  useEffect(() => {
    if (!live) return;
    let gone = false;
    void (async () => {
      const as = getViewed()?.id;
      const r = (await queryOnce(door.feedbackNumbers, { month, ...(userId ? { userId } : {}), ...(as ? { as } : {}) }).catch(() => undefined)) as
        | { ok: true; positions: Position[] }
        | { ok: false; message: string }
        | undefined;
      if (gone) return;
      if (!r) setGot({ key, message: "Could not reach the TA System. Reload the page in a minute." });
      else setGot(r.ok ? { key, positions: r.positions } : { key, message: r.message });
    })();
    return () => {
      gone = true;
    };
  }, [live, month, userId, key]);

  const positions = live ? (got?.key === key ? got.positions : undefined) : SAMPLE;
  const message = live && got?.key === key ? got.message : undefined;
  const total = (k: keyof Counts) => (positions ?? []).reduce((n, p) => n + p[k], 0);

  return (
    <section className="col-span-full flex min-w-0 flex-col rounded-lg bg-surface px-[max(1.75rem,16px)] py-[max(1.5rem,16px)] shadow-card">
      <header className="mb-[max(1.25rem,12px)] flex flex-wrap items-start gap-3">
        <span className="min-w-0 flex-1">
          <h2 className="text-h3 font-medium text-ink">{title}</h2>
          <p className="text-small text-ink-3">Per position, from eye-marks, Profile Feedback and the emails sent to the Director</p>
        </span>
        <select
          aria-label="Month"
          value={month}
          onChange={(e) => setMonth(e.target.value)}
          className="rounded-full bg-surface-2 px-4 py-2 text-small text-ink outline-none focus-visible:ring-2 focus-visible:ring-brand/30"
        >
          {options.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </header>
      {message ? (
        <p role="alert" className="text-small text-warn">{message}</p>
      ) : !positions ? (
        <p role="status" className="text-small text-ink-3">Counting…</p>
      ) : !positions.length ? (
        <p className="text-small text-ink-3">Nothing recorded this month.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full min-w-[34rem] text-small">
            <thead>
              <tr className="border-b border-border text-left text-caption text-ink-3">
                <th scope="col" className="py-2 pr-3 font-medium">Position</th>
                {COLUMNS.map(([k, l]) => (
                  <th key={k} scope="col" className="px-2 py-2 text-right font-medium">{l}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {positions.map((p) => (
                <tr key={p.openingId} className="border-b border-border">
                  <th scope="row" className="py-2.5 pr-3 text-left font-normal text-ink">
                    {p.title}
                    {p.client && <span className="block text-caption text-ink-3">{p.client}</span>}
                  </th>
                  {COLUMNS.map(([k]) => (
                    <td key={k} className={"px-2 py-2.5 text-right tabular-nums " + (p[k] ? "text-ink" : "text-ink-3")}>{p[k]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="font-medium text-ink">
                <th scope="row" className="py-2.5 pr-3 text-left">Total</th>
                {COLUMNS.map(([k]) => (
                  <td key={k} className="px-2 py-2.5 text-right tabular-nums">{total(k)}</td>
                ))}
              </tr>
            </tfoot>
          </table>
        </div>
      )}
    </section>
  );
}
