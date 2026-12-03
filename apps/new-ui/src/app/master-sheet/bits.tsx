"use client";
import Image from "next/image";
// The small pieces every part of the Master Sheet uses: a row, the pager, the save
// button, AURA's orb and the skeleton shown while an answer is read.
import { useEffect, useRef, type ReactNode } from "react";
import { DUR, EASE, gsap, motionOK } from "@/lib/gsap";
import type { Keep, Shelf } from "./data";

export const people = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "person" : "people"}`;
export const lists = (n: number) => `${n.toLocaleString("en-GB")} ${n === 1 ? "list" : "lists"}`;

export const pill = "shrink-0 rounded-full bg-surface-2 px-3.5 py-1.5 text-small text-ink hover:bg-surface-3 disabled:opacity-40";
export const panel = "rounded-md border border-border bg-surface";
export const rows = panel + " divide-y divide-border overflow-hidden";
export const filterPill = (active: boolean) => "rounded-full px-3 py-1 text-small " + (active ? "bg-brand text-white" : "bg-surface-2 text-ink-2 hover:bg-surface-3");

export function Row({ title, sub, end, onClick }: { title: string; sub: string; end?: ReactNode; onClick?: () => void }) {
  return (
    <button type="button" disabled={!onClick} onClick={onClick} className="flex w-full items-center gap-4 px-4 py-2 text-left enabled:hover:bg-surface-2">
      <span className="min-w-0 flex-1 truncate text-small" title={`${title} · ${sub}`}>
        <span className="font-medium text-ink">{title}</span>
        <span className="pl-3 text-ink-3 max-md:block max-md:truncate max-md:pl-0 max-md:text-caption">{sub}</span>
      </span>
      {end && <span className="max-w-[40%] shrink-0 truncate text-caption tabular-nums text-ink-3">{end}</span>}
    </button>
  );
}

export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (n: number) => void }) {
  if (pages <= 1) return null;
  return (
    <nav aria-label="Pages" className="flex items-center justify-center gap-3 pt-2">
      <button type="button" disabled={page === 1} onClick={() => onPage(page - 1)} className={pill} aria-label="Previous page">‹</button>
      <span className="text-caption tabular-nums text-ink-3">{page} of {pages}</span>
      <button type="button" disabled={page === pages} onClick={() => onPage(page + 1)} className={pill} aria-label="Next page">›</button>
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

export function RowsSkeleton() {
  return (
    <div role="status" aria-label="Reading the old lists" className={rows}>
      {[0, 1, 2, 3, 4].map((i) => (
        <div key={i} className="flex items-center gap-4 px-4 py-3">
          <span aria-hidden="true" className="shimmer h-3.5 w-1/3 rounded-sm" />
          <span aria-hidden="true" className="shimmer h-3 w-1/4 rounded-sm" />
          <span aria-hidden="true" className="shimmer ml-auto h-3 w-16 rounded-sm" />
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
  // AURA's own mark, as on the Database chat; the glow behind it breathes while it works.
  return (
    <span className="relative flex size-[max(2.5rem,32px)] shrink-0">
      {busy && <span ref={el} aria-hidden="true" className="absolute inset-0 rounded-full bg-[conic-gradient(from_0deg,var(--color-aura-1),var(--color-aura-2),var(--color-aura-3),var(--color-aura-4),var(--color-aura-1))] opacity-40" />}
      <Image src="/aura-mark.png" alt="AURA" width={40} height={40} className="relative size-full rounded-full" />
    </span>
  );
}
