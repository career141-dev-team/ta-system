"use client";

import { useState, type ReactNode } from "react";
import { candidateCall, door, exportPeople, useDoorQuery, useLive, type DoorOpenings } from "@/lib/backend";
import { xlsx } from "@/lib/xlsx";
import { useLiftMenu } from "./liftMenu";
import Toast from "./Toast";

/** One pill look for every tick bar (lifted from the Scoops bar, 30 Nov 2026). */
export const TICK_PILL =
  "flex h-[max(2.6rem,34px)] items-center gap-1.5 rounded-full border border-border-strong bg-surface px-[max(1.3rem,14px)] text-[max(0.9625rem,13.5px)] font-medium text-ink hover:bg-surface-2 disabled:pointer-events-none disabled:opacity-50";

const SAMPLE_JOBS = [
  { id: "s1", label: "Finance Manager - Hayleys" },
  { id: "s2", label: "Production Executive - MAS Holdings" },
];

function download(title: string, columns: string[], rows: string[][]) {
  const url = URL.createObjectURL(new Blob([xlsx(title.slice(0, 31) || "People", columns, rows)], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${title} - ${new Date().toISOString().slice(0, 10)}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 0);
}

/**
 * The bar for ticked people (meeting 26 Nov 2026, PR 3): the screen's own buttons,
 * then Export (Name, Phone, Email, LinkedIn, Current designation, Current company -
 * built and logged on the server, at most 100) and Add N to opening (the old
 * addManyToOpening: claim lock, duplicates, set number). Signed out, Export writes
 * the sample rows the screen hands it and Add only says what would happen.
 */
export default function TickBar({
  candidateIds,
  from,
  openingId = null,
  sample,
  onClear,
  children,
}: {
  candidateIds: string[];
  from: "pipeline" | "scoops" | "database-cvs" | "database";
  openingId?: string | null;
  /** Signed out: the screen's own rows for the file. */
  sample?: () => { title: string; columns: string[]; rows: string[][] };
  onClear: () => void;
  children?: ReactNode;
}) {
  const live = useLive();
  const n = candidateIds.length;
  const [busy, setBusy] = useState<"" | "export" | "add">("");
  const [said, setSaid] = useState<{ bold?: string; rest: string; warn?: boolean; k: number } | null>(null);
  const say = (rest: string, bold?: string, warn?: boolean) => setSaid((s) => ({ rest, bold, warn, k: (s?.k ?? 0) + 1 }));
  const { open, setOpen, root, panel, shown } = useLiftMenu();
  const mine = useDoorQuery(door.openings, live ? {} : "skip") as DoorOpenings | undefined;
  const jobs = live
    ? mine?.ok
      ? mine.openings.filter((o) => o.status === "active" && o.id !== openingId).map((o) => ({ id: o.id, label: `${o.title} - ${o.client}` }))
      : []
    : SAMPLE_JOBS;
  const over = n > 100;

  const doExport = async () => {
    if (!n || over) return;
    if (!live) {
      const s = sample?.();
      if (!s?.rows.length) return say("Export works once you are signed in.");
      download(s.title, s.columns, s.rows);
      return say(" exported to Excel (sample)", `${s.rows.length}`);
    }
    setBusy("export");
    const r = await exportPeople({ from, openingId, candidateIds });
    setBusy("");
    if (!r.ok) return say(r.message, undefined, true);
    download(r.title, r.columns, r.rows);
    say(` exported to Excel${r.note ? `. ${r.note}` : ""}`, `${r.rows.length} ${r.rows.length === 1 ? "person" : "people"}`, !!r.note);
  };

  const add = async (job: { id: string; label: string }) => {
    setOpen(false);
    if (!live) return say(` would be added to ${job.label} in TA Follow-up (sample).`, `${n}`);
    setBusy("add");
    const r = await candidateCall({ do: "shortlistMany", openingId: job.id, candidateId: candidateIds });
    setBusy("");
    say(r.message, undefined, !r.ok);
    if (r.ok) onClear();
  };

  return (
    <>
      <div className="flex flex-wrap items-center gap-2">
        <button type="button" onClick={onClear} className="h-[max(2.6rem,34px)] rounded-full px-[max(1rem,12px)] text-[max(0.9625rem,13.5px)] text-ink-2 hover:bg-surface-2 hover:text-ink">
          Clear
        </button>
        {children}
        <button type="button" disabled={!n || over || !!busy} onClick={doExport} title={over ? "At most 100 people per export" : undefined} className={TICK_PILL}>
          {busy === "export" ? "Exporting…" : `Export · ${n}`}
        </button>
        <div ref={root} className="relative">
          <button type="button" aria-expanded={open} disabled={!n || over || !!busy} onClick={() => setOpen(!open)} className={TICK_PILL}>
            {busy === "add" ? "Adding…" : `Add ${n} to opening`}
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-[1em]" aria-hidden="true">
              <path d="m6 9 6 6 6-6" />
            </svg>
          </button>
          {shown && (
            <div ref={panel} role="menu" className="absolute right-0 top-full z-30 mt-2 max-h-[18rem] w-[min(22rem,80vw)] overflow-y-auto rounded-md border border-border bg-surface p-1.5 shadow-float">
              {jobs.length ? (
                jobs.map((j) => (
                  <button key={j.id} type="button" role="menuitem" onClick={() => add(j)} className="block w-full truncate rounded-sm px-3 py-2 text-left text-small text-ink hover:bg-surface-2">
                    {j.label}
                  </button>
                ))
              ) : (
                <p className="px-3 py-2 text-small text-ink-3">{live && !mine ? "Loading your openings…" : "No other open opening of yours."}</p>
              )}
            </div>
          )}
        </div>
      </div>
      {said && <Toast key={said.k} bold={said.bold} rest={said.rest} warn={said.warn} />}
    </>
  );
}
