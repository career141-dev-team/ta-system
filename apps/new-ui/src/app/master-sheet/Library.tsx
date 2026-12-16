"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useSwap, useTabGlide } from "@/lib/gsap";
import { useFilters } from "@/lib/filters";
import { usePositions, useYears, yearLabel, type PositionCard } from "./pastLibrary";

// Master Sheet = the old SharePoint library (owner, 9 Dec 2026: "it need to be look like
// the opening"). The Openings page's shape: tabs with counts (All, then each year), the
// search box, one row of cards per year with "See more", and AURA at the bottom. A card
// opens the position page (./position).

const GRID = "grid grid-cols-4 gap-[max(1.5rem,12px)] max-lg:grid-cols-2 max-sm:grid-cols-1";

export default function Library() {
  const years = useYears();
  const { f, set } = useFilters("master-sheet-library", { tab: "all", q: "" }, ["tab"]);
  const tab = f.tab as string;
  const [q, setQ] = useState(f.q as string);
  const tabsRow = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  useTabGlide(tabsRow, tab);
  useSwap(body, tab + "|" + f.q);
  const list = years?.ok ? years.years : [];
  const all = list.reduce((n, y) => n + y.positions, 0);
  const searching = (f.q as string).trim();

  return (
    <div className="flex min-h-0 flex-1 flex-col px-[max(3.5rem,14px)] pt-[clamp(14px,3.3dvh,36px)] max-md:pt-12">
      <div className="flex flex-wrap items-center gap-x-3.5 gap-y-3">
        <div ref={tabsRow} role="tablist" aria-label="Years" className="relative flex flex-wrap items-center gap-1">
          <span data-tab-glide aria-hidden="true" style={{ opacity: 0 }} className="pointer-events-none absolute left-0 top-0 rounded-full bg-surface-2" />
          {[{ year: "all", positions: all }, ...list].map((y) => (
            <button
              key={y.year}
              type="button"
              role="tab"
              aria-selected={tab === y.year}
              onClick={() => set({ tab: y.year })}
              className={"relative flex items-center gap-2 rounded-full px-[max(1.125rem,12px)] py-2.5 text-small transition-colors " + (tab === y.year ? "text-ink" : "text-ink-2 hover:text-ink")}
            >
              {y.year === "all" ? "All" : yearLabel(y.year)}
              <span className="tabular-nums text-ink-3">{years ? y.positions : "…"}</span>
            </button>
          ))}
        </div>
        <div className="flex-1" />
        <form
          role="search"
          onSubmit={(e) => {
            e.preventDefault();
            set({ q });
          }}
          className="flex h-[max(3.25rem,40px)] w-[max(26.25rem,220px)] items-center gap-3 rounded-full bg-surface-2 pl-5 pr-3 text-body text-ink-3 focus-within:bg-surface-3 max-sm:w-full"
        >
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-[max(1.1rem,15px)] shrink-0" aria-hidden="true">
            <circle cx="11" cy="11" r="7" />
            <path d="m20 20-3.5-3.5" />
          </svg>
          <input
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              if (!e.target.value) set({ q: "" });
            }}
            placeholder="Find a client or position"
            aria-label="Find a client or position"
            className="min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-3"
          />
        </form>
      </div>

      <div ref={body} className="-mx-2 mt-[clamp(14px,4dvh,44px)] min-h-0 flex-1 overflow-y-auto px-2 pb-6">
        {years && !years.ok && <p className="text-small text-danger">{years.message}</p>}
        {years?.ok && !years.built && <p className="text-small text-ink-3">The old library is not set up yet.</p>}
        {searching ? (
          <Found q={searching} year={tab === "all" ? undefined : tab} />
        ) : tab === "all" ? (
          <div className="flex flex-col gap-[clamp(18px,4dvh,44px)]">
            {list.map((y) => (
              <YearRow key={y.year} year={y.year} count={y.positions} onMore={() => set({ tab: y.year })} />
            ))}
          </div>
        ) : (
          <OneYear year={tab} />
        )}
      </div>

      {/* AURA at the bottom, as on every board: the Master Sheet chat. */}
      <Link
        href="/master-sheet/chat"
        className="mx-auto mb-[clamp(10px,2.4dvh,24px)] flex h-[max(3.25rem,40px)] w-full max-w-[52rem] items-center gap-3 rounded-full border border-border bg-surface pl-4 pr-2 text-body text-ink-3 shadow-card transition-colors hover:border-border-strong"
      >
        <span aria-hidden="true" className="size-[max(1.6rem,20px)] shrink-0 rounded-full bg-[conic-gradient(var(--color-aura-1),var(--color-aura-2),var(--color-aura-3),var(--color-aura-4),var(--color-aura-1))]" />
        <span className="flex-1 truncate">Ask AURA about past work - who we hunted, what happened, similar positions</span>
        <span className="flex size-[max(2.25rem,30px)] items-center justify-center rounded-full bg-ink text-white">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4" aria-hidden="true" data-nudge>
            <path d="M5 12h14M13 6l6 6-6 6" />
          </svg>
        </span>
      </Link>
    </div>
  );
}

/** One year on the All tab: its first four positions and "See more". */
function YearRow({ year, count, onMore }: { year: string; count: number; onMore: () => void }) {
  const got = usePositions(year, "", 4);
  return (
    <section aria-label={yearLabel(year)} className="flex flex-col gap-[max(1.125rem,12px)]">
      <div className="flex items-center gap-3">
        <h2 className="text-h2 font-normal text-ink">{yearLabel(year)}</h2>
        <span className="tabular-nums text-body text-ink-3">{count}</span>
        {count > 4 && (
          <button type="button" onClick={onMore} className="ml-auto flex items-center gap-1.5 text-small text-ink-2 hover:text-ink">
            See more
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4" aria-hidden="true" data-nudge>
              <path d="M5 12h14M13 6l6 6-6 6" />
            </svg>
          </button>
        )}
      </div>
      <Cards rows={got.rows} loading={got.loading || (!got.rows.length && !got.message && got.done === false)} message={got.message} empty="No positions this year." />
    </section>
  );
}

function OneYear({ year }: { year: string }) {
  const got = usePositions(year, "");
  return <Paged got={got} empty="No positions this year." />;
}

function Found({ q, year }: { q: string; year?: string }) {
  const got = usePositions(year, q);
  return (
    <div className="flex flex-col gap-4">
      <p className="text-small text-ink-3">
        {got.rows.length ? `${got.rows.length} position${got.rows.length === 1 ? "" : "s"} for "${q}"` : ""}
        {year ? ` in ${yearLabel(year)}` : ""}
      </p>
      <Paged got={got} empty={`Nothing found for "${q}".`} />
    </div>
  );
}

function Paged({ got, empty }: { got: ReturnType<typeof usePositions>; empty: string }) {
  return (
    <div className="flex flex-col gap-5">
      <Cards rows={got.rows} loading={!got.rows.length && got.loading} message={got.message} empty={empty} />
      {!got.done && (
        <button type="button" onClick={() => void got.loadMore()} disabled={got.loading} className="self-center rounded-full border border-border px-5 py-2 text-small text-ink-2 hover:border-border-strong hover:text-ink disabled:opacity-60">
          {got.loading ? "Loading…" : "Load more"}
        </button>
      )}
    </div>
  );
}

function Cards({ rows, loading, message, empty }: { rows: PositionCard[]; loading: boolean; message: string; empty: string }) {
  if (message) return <p className="text-small text-danger">{message}</p>;
  if (!rows.length && loading)
    return (
      <div role="status" aria-label="Loading" className={GRID}>
        {[0, 1, 2, 3].map((k) => (
          <div key={k} className="flex h-[clamp(96px,12dvh,124px)] flex-col gap-3 rounded-lg border border-border bg-surface p-5">
            <span className="shimmer h-3 w-2/5 rounded-sm" />
            <span className="shimmer h-4 w-4/5 rounded-sm" />
            <span className="shimmer mt-auto h-3 w-1/3 rounded-sm" />
          </div>
        ))}
      </div>
    );
  if (!rows.length) return <p className="text-small text-ink-3">{empty}</p>;
  return (
    <div className={GRID}>
      {rows.map((p) => (
        <Card key={p.id} p={p} />
      ))}
    </div>
  );
}

/** One old position: client, position, and what the library holds for it. */
function Card({ p }: { p: PositionCard }) {
  return (
    <Link
      href={`/master-sheet/position?id=${encodeURIComponent(p.id)}`}
      className="group relative flex flex-col gap-[clamp(5px,0.95dvh,10px)] rounded-lg border border-border bg-surface px-[max(1.625rem,16px)] py-[clamp(12px,2dvh,22px)] transition-colors hover:border-border-strong hover:shadow-card"
    >
      <div className="flex items-center gap-2 text-small text-ink-3">
        <span className="truncate">{p.client}</span>
        <span className="ml-auto shrink-0 text-caption">{yearLabel(p.year)}</span>
      </div>
      <p className="line-clamp-2 text-h3 font-medium text-ink">{p.position}</p>
      <div className="mt-auto flex items-center gap-3 pt-1 text-small text-ink-2">
        <span>
          <span className="tabular-nums">{p.cvs}</span> CV{p.cvs === 1 ? "" : "s"}
        </span>
        {p.inAura != null && p.inAura > 0 && (
          <span title="Different CVs a person in AURA already holds">
            <span className="tabular-nums">{p.inAura}</span> in AURA
          </span>
        )}
        {p.sheets > 0 && (
          <span className="flex items-center gap-1.5">
            <span className="size-2 rounded-full bg-brand" aria-hidden="true" />
            <span className="tabular-nums">{p.sheets}</span> L sheet{p.sheets === 1 ? "" : "s"}
          </span>
        )}
        {p.people > 0 && <span className="ml-auto truncate text-ink-3">{p.people} hunted</span>}
      </div>
    </Link>
  );
}
