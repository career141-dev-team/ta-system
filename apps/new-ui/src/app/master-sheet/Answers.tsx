"use client";
// What AURA answers with in the Master Sheet chat: old lists, people, or the warehouse
// at a glance. Kept bare on purpose (3 Dec 2026, owner: "too much cluttered and complex"):
// one sentence, one panel of rows, the pages under it.
import { useEffect, useRef, useState, type ReactNode } from "react";
import Count from "../Count";
import { CardsSkeleton } from "../Skeleton";
import { DUR, EASE, gsap, MOTION, useSwap } from "@/lib/gsap";
import type { Ask } from "./ask";
import { lists, Orb, Pager, people, Row, rows, RowsSkeleton } from "./bits";
import { chipCls, OUTCOME } from "./ListView";
import { useOverview, usePeople, useSearch } from "./data";
import { HuntedPeople } from "./People";
import { BrowsePanel, type Opened } from "./Browse";
import type { MyOpening, Overview, PastList, Row as Count_ } from "./types";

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

/** What happened on a list, in a few words: the numbers that matter for today's work. */
export function happened(o: PastList["outcomes"]): string {
  if (!o) return "";
  const parts: [number, string][] = [[o.interested, "interested"], [o.cv, "CV"], [o.noAnswer, "no answer"], [o.not, "not interested"]];
  return parts.filter(([n]) => n).map(([n, w]) => `${n} ${w}`).join(" · ") || "Nothing written about the calls";
}

/** One old list: position, client and year, why it came up, and what happened on it. */
export function ListRow({ list, onOpen }: { list: PastList; onOpen: Open }) {
  return (
    <button type="button" onClick={() => onOpen(list)} className="flex w-full items-center gap-4 px-4 py-3 text-left hover:bg-canvas">
      <span className="min-w-0 flex-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-small font-medium text-ink" title={list.position}>{list.position}</span>
          {list.why && <span className={chipCls + (list.similar ? "bg-info-soft text-info" : "bg-brand-soft text-brand")}>{list.why}</span>}
          {list.check && <span className={chipCls + "bg-warn-soft text-warn"} title="The import was not sure about this sheet.">Check</span>}
        </span>
        <span className="block truncate text-caption text-ink-3">{[list.client, list.year, people(list.people)].filter(Boolean).join(" · ") || "Client not written"}</span>
        {list.outcomes && <span className="block truncate text-caption text-ink-2">{happened(list.outcomes)}</span>}
      </span>
      <span aria-hidden="true" className="shrink-0 text-ink-3">›</span>
    </button>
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

function Lists({ ask, onOpen, working, folded, reply }: { ask: Extract<Ask, { kind: "lists" }>; onOpen: Open; working?: MyOpening; folded?: boolean; reply?: string }) {
  const [page, setPage] = useState(1);
  const [show, setShow] = useState(false);
  const got = useSearch(ask.q, ask.year, page);
  const body = useRef<HTMLDivElement>(null);
  useSwap(body, `${page}-${got?.ok}`);
  const about = (ask.q ? ` on “${ask.q}”` : "") + (ask.year ? ` in ${ask.year}` : "");
  const sheets = ask.view === "sheets";
  const say = !got
    ? "Looking through the old lists…"
    : !got.ok
      ? got.message
      : !got.total
        ? `Nothing${about}. Try fewer words.`
        : ask.changed
          ? sheets
            ? `The ${lists(got.total)}${about}:`
            : ask.outcome || ask.has || ask.where
              ? `Only ${[ask.outcome && OUTCOME[ask.outcome].label.toLowerCase(), ask.has && (ask.has === "phone" ? "with a phone" : "with LinkedIn"), ask.where && `mentioning “${ask.where}”`].filter(Boolean).join(", ")}${about}:`
              : `Everyone hunted before${about}:`
          : `Hunted before${about}, from ${lists(got.total)}${got.similar ? ` (${got.similar} similar positions)` : ""}:`;
  // AURA's own words lead when its AI read the message; the counted sentence stays under them.
  const line = reply || say;
  const note = reply && got?.ok ? <p className="text-caption text-ink-3">{say}</p> : null;
  // Older answers fold to their sentence, so the chat reads like a conversation, not a pile of lists.
  if (folded && !show)
    return (
      <Reply busy={!got} say={line}>
        <button type="button" onClick={() => setShow(true)} className="self-start text-small font-medium text-brand">Show this answer again</button>
      </Reply>
    );
  const sheetRows = got?.ok && (
    <div ref={body}>
      <ul className={rows}>{got.lists.map((l) => <li key={l.id}><ListRow list={l} onOpen={onOpen} /></li>)}</ul>
      <Pager page={got.page} pages={got.pages} onPage={setPage} />
    </div>
  );
  return (
    <Reply busy={!got} say={line}>
      {note}
      {got?.ok && got.total > 0 && (sheets ? (
        sheetRows
      ) : (
        <div className="flex flex-col gap-4">
          <HuntedPeople key={`${ask.outcome}-${ask.has}-${ask.where}`} q={ask.q} year={ask.year} working={working} start={ask.outcome} has={ask.has} where={ask.where} />
          {!ask.changed && (
            <details className="group">
              <summary className="cursor-pointer list-none text-small font-medium text-brand">
                <span className="group-open:hidden">Show the {lists(got.total)} they came from</span>
                <span className="hidden group-open:inline">Hide the old lists</span>
              </summary>
              <div className="pt-2">{sheetRows}</div>
            </details>
          )}
        </div>
      ))}
      {!got && <RowsSkeleton />}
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

/** The warehouse in four numbers, drawn as Headhunting Overview draws its numbers. */
/** The warehouse in four numbers; each opens below to what it counts (3 Dec, owner). */
export function Tiles({ got, onOpenList }: { got: Overview; onOpenList: Open }) {
  const [open, setOpen] = useState<Opened>();
  const totals: [string, number, string, Opened][] = [
    ["people", got.people, "text-ink", { kind: "people" }],
    ["old lists", got.lists, "text-info", { kind: "lists" }],
    ["clients", got.clients, "text-brand", { kind: "clients" }],
    ["lists to check", got.check, "text-warn", { kind: "lists", check: true }],
  ];
  const same = (o: Opened) => open?.kind === o.kind && !!open.check === !!o.check;
  return (
    <div className="flex w-full flex-col gap-[max(1rem,10px)]">
      <div className="grid w-full grid-cols-4 gap-[max(1.25rem,10px)] max-md:grid-cols-2">
        {totals.map(([name, n, tone, o]) => (
          <button
            key={name}
            type="button"
            aria-expanded={same(o)}
            onClick={() => setOpen(same(o) ? undefined : o)}
            className={"flex flex-col-reverse gap-[max(0.5rem,4px)] rounded-lg px-[max(1.5rem,14px)] py-[max(1.1rem,10px)] text-left ring-brand/30 transition-colors " + (same(o) ? "bg-surface ring-2" : "bg-surface-2 hover:bg-surface-3")}
          >
            <span className="flex items-center gap-1.5 text-small text-ink-2">
              {name}
              <span aria-hidden="true" className={"transition-transform " + (same(o) ? "rotate-90" : "")}>›</span>
            </span>
            <span className={"text-h1 font-light leading-none " + tone}><Count n={n} /></span>
          </button>
        ))}
      </div>
      {open && <BrowsePanel open={open} onOpenList={onOpenList} />}
    </div>
  );
}

/** One chart on a TA Track card: name, rounded bar, number. The biggest is solid green.
 *  Bars draw in from the left; pressing a row asks the chat for those lists. */
function Bars({ title, sub, rows: shown, unit, onPick }: { title: string; sub: string; rows: Count_[]; unit: "lists" | "people"; onPick: (name: string) => void }) {
  const el = useRef<HTMLElement>(null);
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
    <section ref={el} className="flex min-w-0 flex-col rounded-lg bg-surface px-[max(1.75rem,16px)] py-[max(1.5rem,16px)] shadow-card">
      <header className="mb-[max(1rem,10px)]">
        <h2 className="text-h3 font-medium text-ink">{title}</h2>
        <p className="text-small text-ink-3">{sub}</p>
      </header>
      <ul className="flex flex-col gap-1">
        {shown.map((r) => (
          <li key={r.name}>
            <button type="button" onClick={() => onPick(r.name)} className="group flex w-full items-center gap-3 rounded-sm py-1 text-left hover:bg-surface-2">
              <span className="w-[45%] shrink-0 truncate text-small text-ink-2 group-hover:text-ink" title={r.name}>{r.name}</span>
              <span className="relative h-4 flex-1">
                <span data-bar className={"absolute inset-y-0 left-0 rounded-full " + (r[unit] === most ? "bg-brand" : "bg-brand-soft")} style={{ width: `${Math.max(4, (r[unit] / most) * 100)}%` }} />
              </span>
              <span className="min-w-8 shrink-0 text-right text-small tabular-nums text-ink">{r[unit].toLocaleString("en-GB")}</span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function Insights({ onAsk, onOpenList }: { onAsk: Say; onOpenList: Open }) {
  const got = useOverview();
  if (!got) return <CardsSkeleton />;
  if (!got.ok) return <p role="alert" className="text-small text-warn">{got.message}</p>;
  return (
    <div className="flex flex-col gap-[max(1.25rem,10px)]">
      <Tiles got={got} onOpenList={onOpenList} />
      <div className="grid grid-cols-3 gap-[max(1.25rem,10px)] max-lg:grid-cols-2 max-md:grid-cols-1">
        <Bars title="People by year" sub="Headhunted, on the old lists" rows={got.byYear} unit="people" onPick={(y) => /^d/.test(y) && onAsk(`lists ${y}`)} />
        <Bars title="Positions" sub="Most worked, by lists" rows={got.topPositions} unit="lists" onPick={onAsk} />
        <Bars title="Clients" sub="Most worked, by lists" rows={got.topClients} unit="lists" onPick={onAsk} />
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

export function Answer({ ask, onOpen, onAsk, working, folded, reply }: { ask: Ask; onOpen: Open; onAsk: Say; working?: MyOpening; folded?: boolean; reply?: string }) {
  if (ask.kind === "lists") return <Lists ask={ask} onOpen={onOpen} working={working} folded={folded} reply={reply} />;
  if (ask.kind === "insights")
    return (
      <Reply say={reply || "The old lists at a glance:"}>
        {!folded && <Insights onAsk={onAsk} onOpenList={onOpen} />}
      </Reply>
    );
  if (ask.kind === "people") return <FoundPeople ask={ask} onOpen={onOpen} />;
  if (ask.kind === "chat")
    return (
      <Reply say={ask.say}>
        <div className="self-start"><Examples onAsk={onAsk} /></div>
      </Reply>
    );
  return (
    <Reply say="Ask me for a position, a company, a title or a name.">
      <div className="self-start"><Examples onAsk={onAsk} /></div>
    </Reply>
  );
}
