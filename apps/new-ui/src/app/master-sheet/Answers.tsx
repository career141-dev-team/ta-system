"use client";
// What AURA answers with in the Master Sheet chat: old lists, people, or the warehouse
// at a glance. Kept bare on purpose (3 Dec 2026, owner: "too much cluttered and complex"):
// one sentence, one panel of rows, the pages under it.
import { useEffect, useRef, useState, type ReactNode } from "react";
import Count from "../Count";
import { DUR, EASE, gsap, MOTION, useSwap } from "@/lib/gsap";
import type { Ask } from "./ask";
import { filterPill, lists, Orb, Pager, panel, people, Row, rows, RowsSkeleton } from "./bits";
import { useOverview, usePeople, useSearch } from "./data";
import type { PastList, Row as Count_ } from "./types";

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

export function ListRow({ list, onOpen }: { list: PastList; onOpen: Open }) {
  return (
    <Row
      onClick={() => onOpen(list)}
      title={list.position}
      sub={[list.client, list.year, list.similar && "similar"].filter(Boolean).join(" · ") || "Client not written"}
      end={people(list.people)}
    />
  );
}

/** A sentence, then what it is about, in line with the sentence. */
function Reply({ busy, say, children }: { busy?: boolean; say: string; children?: ReactNode }) {
  return (
    <>
      <Line busy={busy}>{say}</Line>
      {children && <div className="flex flex-col pl-10 max-md:pl-0">{children}</div>}
    </>
  );
}

function Lists({ ask, onOpen }: { ask: Extract<Ask, { kind: "lists" }>; onOpen: Open }) {
  const [page, setPage] = useState(1);
  const got = useSearch(ask.q, ask.year, page);
  const body = useRef<HTMLDivElement>(null);
  useSwap(body, `${page}-${got?.ok}`);
  const about = (ask.q ? ` for “${ask.q}”` : "") + (ask.year ? ` in ${ask.year}` : "");
  const say = !got ? "Looking through the old lists…" : !got.ok ? got.message : got.total ? `${lists(got.total)}, ${people(got.people)}${about}.` : `Nothing${about}. Try fewer words.`;
  return (
    <Reply busy={!got} say={say}>
      {(!got || (got.ok && got.total > 0)) && (
        <div ref={body}>
          {!got || !got.ok ? (
            <RowsSkeleton />
          ) : (
            <>
              <ul className={rows}>{got.lists.map((l) => <li key={l.id}><ListRow list={l} onOpen={onOpen} /></li>)}</ul>
              <Pager page={got.page} pages={got.pages} onPage={setPage} />
            </>
          )}
        </div>
      )}
    </Reply>
  );
}

const BY = { name: "named", title: "with the title", company: "at" } as const;

function FoundPeople({ ask, onOpen }: { ask: Extract<Ask, { kind: "people" }>; onOpen: Open }) {
  const [page, setPage] = useState(1);
  const got = usePeople(ask.by, ask.q, page);
  const body = useRef<HTMLDivElement>(null);
  useSwap(body, `${page}-${got?.ok}`);
  const about = `${BY[ask.by]} “${ask.q}”`;
  const say = !got ? "Looking…" : !got.ok ? got.message : got.total ? `${got.capped ? "At least " : ""}${people(got.total)} ${about}.` : `Nobody ${about}. Check the spelling or try fewer words.`;
  return (
    <Reply busy={!got} say={say}>
      {(!got || (got.ok && got.total > 0)) && (
        <div ref={body}>
          {!got || !got.ok ? (
            <RowsSkeleton />
          ) : (
            <>
              <ul className={rows}>
                {got.people.map((p) => (
                  <li key={p.id}>
                    <Row
                      onClick={p.lists[0] && (() => onOpen(p.lists[0]))}
                      title={p.name ?? "Name not written"}
                      sub={[p.title, p.company].filter(Boolean).join(" · ") || "Title not written"}
                      end={p.lists[0] && [p.lists[0].position, p.lists[0].year].filter(Boolean).join(" · ") + (p.lists.length > 1 ? ` +${p.lists.length - 1}` : "")}
                    />
                  </li>
                ))}
              </ul>
              <Pager page={got.page} pages={got.pages} onPage={setPage} />
            </>
          )}
        </div>
      )}
    </Reply>
  );
}

/** Bars that draw in from the left; pressing one asks the chat for those lists. */
function Bars({ rows: shown, unit, onPick }: { rows: Count_[]; unit: "lists" | "people"; onPick: (name: string) => void }) {
  const el = useRef<HTMLDivElement>(null);
  const most = Math.max(1, ...shown.map((r) => r[unit]));
  useEffect(() => {
    const bars = el.current?.querySelectorAll("[data-bar]");
    if (!bars?.length) return;
    const tween = gsap.fromTo(bars, { scaleX: 0 }, { scaleX: 1, transformOrigin: "0 50%", duration: MOTION.drawIn, ease: EASE.out, stagger: DUR.tap / 3, clearProps: "transform" });
    return () => {
      tween.progress(1).kill();
    };
  }, [shown]);
  return (
    <div ref={el} className="flex flex-col">
      {shown.map((r) => (
        <button key={r.name} type="button" onClick={() => onPick(r.name)} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_4rem] items-center gap-3 rounded-sm px-2 py-1.5 text-left hover:bg-surface-2">
          <span className="truncate text-small text-ink" title={r.name}>{r.name}</span>
          <span className="h-2 overflow-hidden rounded-full bg-surface-2">
            <span data-bar className="block h-full rounded-full bg-linear-to-r from-brand to-brand-leaf" style={{ width: `${Math.max(3, (r[unit] / most) * 100)}%` }} />
          </span>
          <span className="text-right text-caption tabular-nums text-ink-3">{r[unit].toLocaleString("en-GB")}</span>
        </button>
      ))}
    </div>
  );
}

const VIEWS = ["Years", "Positions", "Clients"] as const;

export function Insights({ onAsk }: { onAsk: Say }) {
  const got = useOverview();
  const [view, setView] = useState<(typeof VIEWS)[number]>("Years");
  const body = useRef<HTMLDivElement>(null);
  useSwap(body, view);
  if (!got) return <RowsSkeleton />;
  if (!got.ok) return <p role="alert" className="text-small text-warn">{got.message}</p>;
  const totals: [string, number][] = [["people", got.people], ["old lists", got.lists], ["clients", got.clients]];
  return (
    <div className={panel + " flex flex-col gap-3 p-4"}>
      <dl className="flex flex-wrap gap-x-8 gap-y-1">
        {totals.map(([name, n]) => (
          <div key={name} className="flex flex-row-reverse items-baseline gap-1.5">
            <dt className="text-small text-ink-3">{name}</dt>
            <dd className="text-h3 font-medium text-brand"><Count n={n} /></dd>
          </div>
        ))}
      </dl>
      <div className="flex gap-1.5">
        {VIEWS.map((v) => <button key={v} type="button" aria-pressed={view === v} onClick={() => setView(v)} className={filterPill(view === v)}>{v}</button>)}
      </div>
      <div ref={body}>
        {view === "Years" ? (
          <Bars rows={got.byYear} unit="people" onPick={(y) => /^\d/.test(y) && onAsk(`lists ${y}`)} />
        ) : (
          <Bars rows={view === "Positions" ? got.topPositions : got.topClients} unit="lists" onPick={onAsk} />
        )}
      </div>
    </div>
  );
}

export const EXAMPLES = ["Finance Manager", "people at Holdings", "insights"];

export function Examples({ onAsk }: { onAsk: Say }) {
  return (
    <p className="flex flex-wrap justify-center gap-2">
      {EXAMPLES.map((say) => (
        <button key={say} type="button" onClick={() => onAsk(say)} className="rounded-full border border-border bg-surface px-4 py-2 text-small text-ink hover:border-brand/30">{say}</button>
      ))}
    </p>
  );
}

export function Answer({ ask, onOpen, onAsk }: { ask: Ask; onOpen: Open; onAsk: Say }) {
  if (ask.kind === "lists") return <Lists ask={ask} onOpen={onOpen} />;
  if (ask.kind === "people") return <FoundPeople ask={ask} onOpen={onOpen} />;
  if (ask.kind === "insights")
    return (
      <Reply say="What the Master Sheet holds.">
        <Insights onAsk={onAsk} />
      </Reply>
    );
  return (
    <Reply say="Ask me for a position, a company, a title or a name.">
      <div className="self-start"><Examples onAsk={onAsk} /></div>
    </Reply>
  );
}
