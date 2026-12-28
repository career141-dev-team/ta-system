"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DUR, EASE, gsap } from "@/lib/gsap";
import { STATUS, type Opening, type Status } from "./data";

export const BULK_STATUSES: Status[] = ["active", "hold", "placed", "lost"];

/** Map the New UI card status to the backend setOpeningStatus value. */
export const STATUS_TO_BACKEND: Record<Status, "open" | "on_hold" | "filled" | "closed"> = {
  active: "open",
  hold: "on_hold",
  placed: "filled",
  lost: "closed",
};

/** Default note shown on a card in sample preview after a bulk change. */
export const STATUS_PREVIEW_NOTE: Record<Status, string | undefined> = {
  active: undefined,
  hold: "Paused by client",
  placed: "Placed",
  lost: "Client hired directly",
};

/**
 * Which positions start ticked for a given target status:
 * - Putting on hold targets Active positions (leaves Placed/Lost alone).
 * - Resuming to Active targets On hold positions.
 * - Marking Placed/Lost targets open work (Active + On hold).
 * The user can still manually tick or untick any position they can manage.
 */
export function defaultSelectedIds(rows: Opening[], client: string, target: Status, canManage: (o: Opening) => boolean): Set<string> {
  const mine = rows.filter((o) => o.client === client && canManage(o) && o.status !== target);
  const picked = mine.filter((o) => {
    if (target === "hold") return o.status === "active";
    if (target === "active") return o.status === "hold";
    return o.status === "active" || o.status === "hold";
  });
  return new Set(picked.map((o) => o.id));
}

export function BulkClientStatus({
  rows,
  initialClient,
  initialStatus,
  canManage,
  busy,
  onApply,
  onClose,
}: {
  rows: Opening[];
  initialClient: string;
  initialStatus: Status;
  canManage: (o: Opening) => boolean;
  busy: boolean;
  onApply: (client: string, ids: string[], status: Status) => void;
  onClose: () => void;
}) {
  const clients = useMemo(() => {
    const counts = new Map<string, number>();
    for (const o of rows) counts.set(o.client, (counts.get(o.client) ?? 0) + 1);
    return [...counts.entries()].sort(([a], [b]) => a.localeCompare(b));
  }, [rows]);

  const firstClient = initialClient && clients.some(([c]) => c === initialClient) ? initialClient : (clients[0]?.[0] ?? "");
  const [client, setClient] = useState(firstClient);
  const [target, setTarget] = useState<Status>(initialStatus);
  const [selected, setSelected] = useState<Set<string>>(() => defaultSelectedIds(rows, firstClient, initialStatus, canManage));

  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!panel.current) return;
    gsap.fromTo(panel.current, { y: 16, opacity: 0, scale: 0.98 }, { y: 0, opacity: 1, scale: 1, duration: DUR.fast, ease: EASE.out });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !busy) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onClose]);

  const clientRows = useMemo(
    () =>
      rows
        .filter((o) => o.client === client)
        .sort((a, b) => {
          const rank: Record<Status, number> = { active: 0, hold: 1, placed: 2, lost: 3 };
          return rank[a.status] - rank[b.status] || a.title.localeCompare(b.title);
        }),
    [rows, client],
  );

  const manageable = useMemo(() => clientRows.filter((o) => canManage(o) && o.status !== target), [clientRows, canManage, target]);

  const changeClient = (next: string) => {
    setClient(next);
    setSelected(defaultSelectedIds(rows, next, target, canManage));
  };

  const changeTarget = (next: Status) => {
    setTarget(next);
    setSelected(defaultSelectedIds(rows, client, next, canManage));
  };

  const toggle = (id: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => setSelected(new Set(manageable.map((o) => o.id)));
  const clearAll = () => setSelected(new Set());

  const validIds = useMemo(() => clientRows.filter((o) => selected.has(o.id) && canManage(o) && o.status !== target).map((o) => o.id), [clientRows, selected, canManage, target]);
  const targetLabel = STATUS[target].label;

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Update status by client"
      onClick={(e) => {
        if (e.target === e.currentTarget && !busy) onClose();
      }}
      className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/25 p-4 backdrop-blur-[2px]"
    >
      <div
        ref={panel}
        className="flex max-h-[min(86dvh,720px)] w-full max-w-[min(36rem,100%)] flex-col overflow-hidden rounded-xl border border-border bg-surface shadow-float"
      >
        {/* Header */}
        <div className="flex items-start gap-3 border-b border-border px-6 py-5">
          <div className="min-w-0 flex-1">
            <h2 className="text-h2 font-medium text-ink">Update status by client</h2>
            <p className="mt-1 text-small text-ink-3">Pick a client, choose the new status, and confirm which positions to change.</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={busy}
            aria-label="Close"
            className="flex size-9 shrink-0 items-center justify-center rounded-full text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-50"
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-4.5" aria-hidden="true">
              <path d="M6 6l12 12M18 6 6 18" />
            </svg>
          </button>
        </div>

        {/* Controls */}
        <div className="flex flex-col gap-5 overflow-y-auto px-6 py-5">
          <label className="flex flex-col gap-2">
            <span className="text-caption font-medium text-ink-3">Client</span>
            <select
              value={client}
              onChange={(e) => changeClient(e.target.value)}
              disabled={busy || clients.length === 0}
              className="h-11 w-full rounded-md border border-border-strong bg-surface px-3.5 text-body text-ink outline-none focus:border-brand focus:ring-2 focus:ring-brand/20"
            >
              {clients.map(([name, count]) => (
                <option key={name} value={name}>
                  {name} ({count} {count === 1 ? "position" : "positions"})
                </option>
              ))}
            </select>
          </label>

          <div className="flex flex-col gap-2">
            <span className="text-caption font-medium text-ink-3">Change selected positions to</span>
            <div className="grid grid-cols-4 gap-2 max-sm:grid-cols-2">
              {BULK_STATUSES.map((s) => {
                const on = target === s;
                return (
                  <button
                    key={s}
                    type="button"
                    disabled={busy}
                    onClick={() => changeTarget(s)}
                    aria-pressed={on}
                    className={
                      "flex h-10 items-center justify-center gap-2 rounded-full border text-small font-medium transition-colors " +
                      (on ? "border-ink bg-ink text-white" : "border-border bg-surface-2 text-ink-2 hover:border-border-strong hover:text-ink")
                    }
                  >
                    <span className={"size-2 shrink-0 rounded-full " + (on ? "bg-white" : STATUS[s].dot)} aria-hidden="true" />
                    {STATUS[s].label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Positions list */}
          <div className="flex flex-col gap-2.5">
            <div className="flex items-center gap-3">
              <span className="min-w-0 truncate text-caption font-medium text-ink-3">
                Positions for {client || "client"} · {validIds.length} of {clientRows.length} selected
              </span>
              {manageable.length > 0 && (
                <div className="ml-auto flex shrink-0 items-center gap-3 whitespace-nowrap text-caption">
                  <button type="button" onClick={selectAll} disabled={busy} className="whitespace-nowrap text-ink-2 underline-offset-2 hover:text-ink hover:underline">
                    Select all
                  </button>
                  <button type="button" onClick={clearAll} disabled={busy} className="whitespace-nowrap text-ink-3 underline-offset-2 hover:text-ink hover:underline">
                    Clear
                  </button>
                </div>
              )}
            </div>

            {clientRows.length === 0 ? (
              <p className="rounded-md border border-border bg-surface-2 px-4 py-6 text-center text-small text-ink-3">
                No positions found for this client.
              </p>
            ) : (
              <div className="flex flex-col divide-y divide-border overflow-hidden rounded-md border border-border">
                {clientRows.map((o) => {
                  const already = o.status === target;
                  const allowed = canManage(o);
                  const disabled = busy || already || !allowed;
                  const checked = validIds.includes(o.id);
                  return (
                    <label
                      key={o.id}
                      className={
                        "flex items-center gap-3 px-4 py-3 text-small transition-colors " +
                        (disabled ? "cursor-not-allowed bg-surface-2/60 text-ink-3" : "cursor-pointer bg-surface hover:bg-surface-2")
                      }
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        disabled={disabled}
                        onChange={() => toggle(o.id)}
                        className="peer sr-only"
                      />
                      <span
                        aria-hidden="true"
                        className={
                          "flex size-5 shrink-0 items-center justify-center rounded-xs border-[1.5px] peer-focus-visible:ring-2 peer-focus-visible:ring-brand " +
                          (checked ? "border-ink bg-ink text-white" : disabled ? "border-border bg-surface-2" : "border-border-strong bg-surface")
                        }
                      >
                        {checked && (
                          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="size-3.5">
                            <path d="m5 12.5 4.5 4.5L19 7.5" />
                          </svg>
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <p className={"truncate font-medium " + (disabled ? "text-ink-3" : "text-ink")}>{o.title}</p>
                        <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-caption text-ink-3">
                          <span className="inline-flex items-center gap-1.5">
                            <span className={"size-1.5 rounded-full " + STATUS[o.status].dot} aria-hidden="true" />
                            {STATUS[o.status].label}
                          </span>
                          <span>· P{o.priority}</span>
                          <span>· {o.team.length ? o.team.join(", ") : "Unassigned"}</span>
                          {already && <span>· Already {targetLabel.toLowerCase()}</span>}
                          {!already && !allowed && <span>· Not assigned to you</span>}
                        </p>
                      </div>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-4 border-t border-border bg-surface-2/40 px-6 py-4 max-sm:flex-wrap">
          <p className="min-w-0 text-caption text-ink-3">Assigned TAs are notified of each change.</p>
          <div className="flex shrink-0 items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={busy}
              className="h-10 whitespace-nowrap rounded-full border border-border-strong bg-surface px-4 text-small font-medium text-ink transition-colors hover:bg-surface-2 disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy || validIds.length === 0}
              onClick={() => onApply(client, validIds, target)}
              className="h-10 whitespace-nowrap rounded-full bg-brand px-5 text-small font-medium text-white transition-colors hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-45"
            >
              {busy ? "Updating…" : validIds.length === 0 ? "Select positions" : `Set ${validIds.length} to ${targetLabel}`}
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
