"use client";
// The small pieces every part of the Master Sheet uses: pager, chips, save button,
// AURA's orb and the skeletons shown while an answer is read.
import { useEffect, useRef } from "react";
import { DUR, EASE, gsap, motionOK } from "@/lib/gsap";
import type { Keep, Shelf } from "./data";

export const people = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "person" : "people"}`;
export const lists = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "list" : "lists"}`;

export const chip = "shrink-0 rounded-full px-2.5 py-0.5 text-caption font-medium ";
export const pill = "shrink-0 rounded-full bg-surface-2 px-3.5 py-1.5 text-small text-ink hover:bg-surface-3 disabled:opacity-40";
export const panel = "rounded-lg border border-border bg-surface shadow-card";
export const filterPill = (active: boolean) => "rounded-full px-3 py-1 text-small " + (active ? "bg-brand text-white" : "bg-surface-2 text-ink-2 hover:bg-surface-3");

/** 1 … 4 5 6 … 12: the first, the last and the neighbours of the page shown. */
const numbers = (page: number, pages: number) =>
  [...new Set([1, page - 1, page, page + 1, pages])].filter((n) => n >= 1 && n <= pages).sort((a, b) => a - b);

export function Pager({ page, pages, total, noun, onPage }: { page: number; pages: number; total: number; noun: string; onPage: (n: number) => void }) {
  if (pages <= 1) return null;
  return (
    <nav aria-label={`Pages of ${noun}`} className="flex flex-wrap items-center justify-center gap-1.5 pt-3">
      <button type="button" disabled={page === 1} onClick={() => onPage(page - 1)} className={pill} aria-label="Previous page">‹</button>
      {numbers(page, pages).map((n, i, all) => (
        <span key={n} className="flex items-center gap-1.5">
          {i > 0 && n - all[i - 1] > 1 && <span aria-hidden="true" className="text-small text-ink-3">…</span>}
          <button
            type="button"
            onClick={() => onPage(n)}
            aria-current={n === page ? "page" : undefined}
            className={"min-w-8 rounded-full px-2.5 py-1.5 text-small tabular-nums " + (n === page ? "bg-brand text-white" : "bg-surface-2 text-ink hover:bg-surface-3")}
          >
            {n}
          </button>
        </span>
      ))}
      <button type="button" disabled={page === pages} onClick={() => onPage(page + 1)} className={pill} aria-label="Next page">›</button>
      <span className="pl-2 text-caption text-ink-3">{total.toLocaleString("en-GB")} {noun}</span>
    </nav>
  );
}

export function SaveButton({ shelf, keep }: { shelf: Shelf; keep: Keep }) {
  const kept = shelf.has(keep);
  return (
    <button
      type="button"
      aria-pressed={kept}
      onClick={() => void shelf.toggle(keep)}
      className={"shrink-0 rounded-full px-3.5 py-1.5 text-small " + (kept ? "bg-brand-soft text-brand" : "bg-surface-2 text-ink hover:bg-surface-3")}
    >
      {kept ? "★ Saved" : "☆ Save"}
    </button>
  );
}

const Bone = ({ className = "" }: { className?: string }) => <span aria-hidden="true" className={"shimmer block rounded-md " + className} />;

export function RowsSkeleton({ rows = 6 }: { rows?: number }) {
  return (
    <div role="status" aria-label="Reading the old lists" className="grid grid-cols-2 gap-2 max-md:grid-cols-1">
      {Array.from({ length: rows }, (_, i) => (
        <div key={i} className="flex items-center gap-3 rounded-md border border-border bg-surface px-4 py-3">
          <Bone className="size-9 shrink-0 rounded-full" />
          <span className="flex flex-1 flex-col gap-2">
            <Bone className="h-3.5 w-3/5" />
            <Bone className="h-3 w-2/5" />
          </span>
          <Bone className="h-5 w-14 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function TilesSkeleton() {
  return (
    <div role="status" aria-label="Counting the warehouse" className="grid w-full grid-cols-4 gap-3 max-md:grid-cols-2">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className={panel + " flex flex-col gap-2 p-4"}>
          <Bone className="h-7 w-1/2" />
          <Bone className="h-3 w-3/4" />
        </div>
      ))}
    </div>
  );
}

/** AURA's orb. It breathes while an answer is being read; it never spins. */
export function Orb({ busy }: { busy?: boolean }) {
  const el = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const node = el.current;
    if (!busy || !node || !motionOK()) return;
    const tween = gsap.to(node, { scale: 1.25, opacity: 0.65, duration: DUR.slow * 1.8, ease: EASE.inOut, repeat: -1, yoyo: true });
    return () => {
      tween.kill();
      gsap.set(node, { clearProps: "transform,opacity" });
    };
  }, [busy]);
  return <span ref={el} aria-hidden="true" className="size-7 shrink-0 rounded-full bg-linear-to-br from-aura-1 via-aura-2 to-aura-3 shadow-aura" />;
}
