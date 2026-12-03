"use client";
// What AURA answers with in the Master Sheet chat: old lists, people, or the warehouse
// at a glance. Each answer keeps its own page and filters.
import { useEffect, useRef, useState, type ReactNode } from "react";
import Count from "../Count";
import { DUR, EASE, gsap, MOTION, useSwap } from "@/lib/gsap";
import type { Ask } from "./ask";
import { chip, filterPill, lists, Orb, Pager, panel, people, RowsSkeleton, SaveButton, TilesSkeleton } from "./bits";
import { useOverview, usePeople, useSearch, type Shelf } from "./data";
import type { PastList, Row } from "./types";

type Open = (l: PastList) => void;
type Say = (text: string) => void;

/** AURA's line above an answer. */
function Line({ busy, children }: { busy?: boolean; children: ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <Orb busy={busy} />
      <p role="status" className="pt-0.5 text-body text-ink">{children}</p>
    </div>
  );
}

export function ListCard({ list, onOpen }: { list: PastList; onOpen: Open }) {
  return (
    <button type="button" data-lift onClick={() => onOpen(list)} className="flex w-full items-center gap-3 rounded-md border border-border bg-surface px-4 py-3 text-left hover:border-border-strong">
      <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-soft text-small font-medium text-brand">
        {list.position.charAt(0).toUpperCase()}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block truncate text-small font-medium text-ink" title={list.position}>{list.position}</span>
        <span className="block truncate text-caption text-ink-3">{[list.client, list.year].filter(Boolean).join(" · ") || "Client not written"}</span>
      </span>
      {list.similar && <span className={chip + "bg-info-soft text-info"}>Similar</span>}
      {list.check && <span className={chip + "bg-warn-soft text-warn"}>Check</span>}
      <span className="shrink-0 text-caption tabular-nums text-ink-2">{people(list.people)}</span>
    </button>
  );
}

function Lists({ ask, text, shelf, onOpen }: { ask: Extract<Ask, { kind: "lists" }>; text: string; shelf: Shelf; onOpen: Open }) {
  const [year, setYear] = useState(ask.year);
  const [page, setPage] = useState(1);
  const got = useSearch(ask.q, year, page);
  const body = useRef<HTMLDivElement>(null);
  useSwap(body, `${year}-${page}-${got?.ok}`);
  const about = ask.q ? `“${ask.q}”` : "every position";
  return (
    <>
      <Line busy={!got}>
        {!got
          ? `Looking through the old lists for ${about}…`
          : !got.ok
            ? got.message
            : got.total
              ? `I found ${lists(got.total)} with ${people(got.people)} for ${about}${year ? ` in ${year}` : ""}.${got.similar ? ` ${got.similar} of them are similar positions.` : ""}`
              : `Nothing for ${about}${year ? ` in ${year}` : ""}. Try fewer words.`}
      </Line>
      <div className="flex flex-col gap-2 pl-10 max-md:pl-0">
        {got?.ok && (
          <div className="flex flex-wrap items-center gap-1.5">
            {(got.years.length > 1 || year) &&
              [undefined, ...got.years].map((y) => (
                <button key={y ?? "all"} type="button" aria-pressed={year === y} onClick={() => { setYear(y); setPage(1); }} className={filterPill(year === y)}>
                  {y ?? "All years"}
                </button>
              ))}
            <span className="ml-auto">
              <SaveButton shelf={shelf} keep={{ label: text, ask: text }} />
            </span>
          </div>
        )}
        <div ref={body}>
          {!got ? (
            <RowsSkeleton />
          ) : got.ok ? (
            <>
              <ul className="grid grid-cols-2 gap-2 max-md:grid-cols-1">
                {got.lists.map((l) => (
                  <li key={l.id} className="min-w-0"><ListCard list={l} onOpen={onOpen} /></li>
                ))}
              </ul>
              <Pager page={got.page} pages={got.pages} total={got.total} noun="lists" onPage={setPage} />
            </>
          ) : null}
        </div>
      </div>
    </>
  );
}

const BY = { name: "named", title: "with the title", company: "at" } as const;

function FoundPeople({ ask, text, shelf, onOpen }: { ask: Extract<Ask, { kind: "people" }>; text: string; shelf: Shelf; onOpen: Open }) {
  const [page, setPage] = useState(1);
  const got = usePeople(ask.by, ask.q, page);
  const body = useRef<HTMLDivElement>(null);
  useSwap(body, `${page}-${got?.ok}`);
  const about = `${BY[ask.by]} “${ask.q}”`;
  return (
    <>
      <Line busy={!got}>
        {!got
          ? `Looking for people ${about}…`
          : !got.ok
            ? got.message
            : got.total
              ? `${got.capped ? "At least " : ""}${people(got.total)} ${about} on the old lists.${got.capped ? " Add a word to narrow it." : ""}`
              : `Nobody ${about} on the old lists. Check the spelling or try fewer words.`}
      </Line>
      <div className="flex flex-col gap-2 pl-10 max-md:pl-0">
        {got?.ok && !!got.total && (
          <div className="flex justify-end"><SaveButton shelf={shelf} keep={{ label: text, ask: text }} /></div>
        )}
        <div ref={body}>
          {!got ? (
            <RowsSkeleton />
          ) : got.ok ? (
            <>
              <ul className="grid grid-cols-2 gap-2 max-md:grid-cols-1">
                {got.people.map((p) => (
                  <li key={p.id} className="flex min-w-0 flex-col gap-1 rounded-md border border-border bg-surface px-4 py-3">
                    <span className="flex items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-small font-medium text-ink">{p.name ?? "Name not written"}</span>
                      {p.hasLink && <span className={chip + "bg-info-soft text-info"}>LinkedIn</span>}
                      {p.hasPhone && <span className={chip + "bg-success-soft text-success"}>Phone</span>}
                    </span>
                    <span className="truncate text-caption text-ink-2">{[p.title, p.company].filter(Boolean).join(" · ") || "Title not written"}</span>
                    {p.comment && <span className="truncate text-caption text-ink-3" title={p.comment}>{p.comment}</span>}
                    <span className="flex min-w-0 flex-wrap gap-1.5 pt-0.5">
                      {p.lists.map((l) => (
                        <button key={l.id} type="button" onClick={() => onOpen(l)} className="max-w-full truncate rounded-full bg-surface-2 px-2.5 py-1 text-caption text-ink-2 hover:bg-surface-3">
                          {[l.position, l.year].filter(Boolean).join(" · ")}
                        </button>
                      ))}
                    </span>
                  </li>
                ))}
              </ul>
              <Pager page={got.page} pages={got.pages} total={got.total} noun="people" onPage={setPage} />
            </>
          ) : null}
        </div>
      </div>
    </>
  );
}

export function Tiles({ items }: { items: [string, number][] }) {
  return (
    <dl className="grid w-full grid-cols-4 gap-3 max-md:grid-cols-2">
      {items.map(([name, n]) => (
        <div key={name} data-lift className={panel + " flex flex-col-reverse px-4 py-3 short:py-2"}>
          <dt className="text-caption font-medium text-ink-3">{name}</dt>
          <dd className="text-h2 text-brand"><Count n={n} /></dd>
        </div>
      ))}
    </dl>
  );
}

/** Bars that draw in from the left; pressing one asks the chat for those lists. */
function Bars({ title, rows, unit, onPick }: { title: string; rows: Row[]; unit: "lists" | "people"; onPick: (name: string) => void }) {
  const el = useRef<HTMLElement>(null);
  const most = Math.max(1, ...rows.map((r) => r[unit]));
  useEffect(() => {
    const bars = el.current?.querySelectorAll("[data-bar]");
    if (!bars?.length) return;
    const tween = gsap.fromTo(bars, { scaleX: 0 }, { scaleX: 1, transformOrigin: "0 50%", duration: MOTION.drawIn, ease: EASE.out, stagger: DUR.tap / 3, clearProps: "transform" });
    return () => {
      tween.progress(1).kill();
    };
  }, [rows.length]);
  return (
    <section ref={el} className={panel + " flex min-w-0 flex-col gap-0.5 p-4"}>
      <h3 className="pb-1 text-small font-medium text-ink">{title}</h3>
      {rows.map((r) => (
        <button key={r.name} type="button" onClick={() => onPick(r.name)} className="grid grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto] items-center gap-2 rounded-sm px-1 py-1 text-left hover:bg-surface-2">
          <span className="truncate text-caption text-ink-2" title={r.name}>{r.name}</span>
          <span className="h-2 overflow-hidden rounded-full bg-surface-2">
            <span data-bar className="block h-full rounded-full bg-linear-to-r from-brand to-brand-leaf" style={{ width: `${Math.max(3, (r[unit] / most) * 100)}%` }} />
          </span>
          <span className="text-caption tabular-nums text-ink-3">{r[unit].toLocaleString("en-GB")}</span>
        </button>
      ))}
    </section>
  );
}

export function Insights({ onAsk }: { onAsk: Say }) {
  const got = useOverview();
  if (!got) return <div className="flex flex-col gap-3"><TilesSkeleton /><RowsSkeleton /></div>;
  if (!got.ok) return <p role="alert" className="text-small text-warn">{got.message}</p>;
  return (
    <div className="flex flex-col gap-3">
      <Tiles items={[["PEOPLE", got.people], ["OLD LISTS", got.lists], ["CLIENTS", got.clients], ["LISTS TO CHECK", got.check]]} />
      <div className="grid grid-cols-3 items-start gap-3 max-lg:grid-cols-1">
        <Bars title="People by year" rows={got.byYear} unit="people" onPick={(y) => /^\d/.test(y) && onAsk(`lists ${y}`)} />
        <Bars title="Positions worked most (lists)" rows={got.topPositions} unit="lists" onPick={onAsk} />
        <Bars title="Clients worked most (lists)" rows={got.topClients} unit="lists" onPick={onAsk} />
      </div>
    </div>
  );
}

const CAN: [string, string, string][] = [
  ["Old lists for a position", "Exact and similar positions, by year", "Finance Manager"],
  ["People at a company", "Who we headhunted from there", "people at Holdings"],
  ["People with a title", "Across every old list", "people who are accountants"],
  ["The whole picture", "By year, by position, by client", "insights"],
];

export function Examples({ onAsk }: { onAsk: Say }) {
  return (
    <ul className="grid w-full grid-cols-4 gap-3 max-lg:grid-cols-2 max-md:grid-cols-1">
      {CAN.map(([title, what, say]) => (
        <li key={title}>
          <button type="button" data-lift onClick={() => onAsk(say)} className={panel + " flex h-full w-full flex-col gap-1 p-4 text-left hover:border-brand/30 short:gap-0.5 short:p-3"}>
            <span className="text-small font-medium text-ink">{title}</span>
            <span className="text-caption text-ink-3">{what}</span>
            <span className="mt-auto pt-2 text-caption font-medium text-brand short:pt-1">Try “{say}” →</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function Answer({ ask, text, shelf, onOpen, onAsk }: { ask: Ask; text: string; shelf: Shelf; onOpen: Open; onAsk: Say }) {
  if (ask.kind === "lists") return <Lists ask={ask} text={text} shelf={shelf} onOpen={onOpen} />;
  if (ask.kind === "people") return <FoundPeople ask={ask} text={text} shelf={shelf} onOpen={onOpen} />;
  if (ask.kind === "insights")
    return (
      <>
        <Line>Here is what the Master Sheet holds. Press a bar to see those lists.</Line>
        <div className="pl-10 max-md:pl-0"><Insights onAsk={onAsk} /></div>
      </>
    );
  return (
    <>
      <Line>Ask me for a position, a company, a title or a name. For example:</Line>
      <div className="pl-10 max-md:pl-0"><Examples onAsk={onAsk} /></div>
    </>
  );
}
