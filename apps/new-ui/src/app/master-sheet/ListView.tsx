"use client";
// One old list as a table (3 Dec 2026, owner: "see what really happened"): who was on it,
// what they did, filters by what happened, and a person opens on the right with every
// old column tidied and one button to take them for my opening.
import { useRef, useState } from "react";
import { useSwap } from "@/lib/gsap";
import { filterPill, Pager, people, pill, RowsSkeleton, SaveButton } from "./bits";
import { useList, useMyOpenings, useTake, type Shelf } from "./data";
import type { MyOpening, Outcome, PastList, Person, Used } from "./types";

export const OUTCOME: Record<Outcome, { label: string; tone: string }> = {
  interested: { label: "Interested", tone: "bg-success-soft text-success" },
  cv: { label: "CV received", tone: "bg-brand-soft text-brand" },
  noAnswer: { label: "No answer", tone: "bg-warn-soft text-warn" },
  not: { label: "Not interested", tone: "bg-danger-soft text-danger" },
  unknown: { label: "Not written", tone: "bg-surface-2 text-ink-3" },
};
const FILTERS: Outcome[] = ["interested", "cv", "noAnswer", "not", "unknown"];
export const chipCls = "inline-block max-w-full truncate whitespace-nowrap rounded-full px-2.5 py-0.5 align-middle text-caption font-medium ";
const COLS = "grid grid-cols-[minmax(0,1.1fr)_minmax(0,1.4fr)_max(11rem,128px)] items-center gap-4 px-4 max-md:grid-cols-[minmax(0,1fr)_auto]";

export default function ListView({ list, shelf, working, onWorking, onBack }: { list: PastList; shelf: Shelf; working?: MyOpening; onWorking: (o: MyOpening) => void; onBack: () => void }) {
  const [typed, setTyped] = useState("");
  const [tab, setTab] = useState<string>();
  const [outcome, setOutcome] = useState<Outcome>();
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState<Person>();
  const got = useList(list.id, typed.trim(), tab, outcome, page);
  const body = useRef<HTMLDivElement>(null);
  useSwap(body, `${tab}-${outcome}-${page}-${got?.ok}`);
  const top = got?.ok && tab ? got.tabs.find((t) => t.name === tab)?.top.join("  ·  ") : "";
  const all = got?.ok ? Object.values(got.outcomes).reduce((n, x) => n + x, 0) : 0;
  const filter = (o?: Outcome) => () => { setOutcome(o); setPage(1); };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 pb-3">
      <header className="flex items-center gap-3">
        <button type="button" onClick={onBack} aria-label="Back to the answers" className={pill}>←</button>
        <span className="min-w-0 flex-1">
          <h2 className="truncate text-h3 font-medium text-ink">{list.position}</h2>
          <p className="truncate text-small text-ink-3">{[list.client, list.year, people(list.people)].filter(Boolean).join(" · ")}</p>
        </span>
        {list.check && <span className={chipCls + "bg-warn-soft text-warn"} title="The import was not sure about this sheet. Check it against SharePoint.">Check</span>}
        <SaveButton shelf={shelf} keep={{ label: [list.position, list.client].filter(Boolean).join(" · "), listId: list.id }} />
      </header>

      <div className="flex flex-wrap items-center gap-1.5">
        <button type="button" aria-pressed={!outcome} onClick={filter()} className={filterPill(!outcome)}>All {got?.ok ? all : ""}</button>
        {got?.ok &&
          FILTERS.filter((o) => got.outcomes[o] || outcome === o).map((o) => (
            <button key={o} type="button" aria-pressed={outcome === o} onClick={filter(o)} className={filterPill(outcome === o)}>
              {OUTCOME[o].label} {got.outcomes[o]}
            </button>
          ))}
        <span className="flex-1" />
        {got?.ok && got.tabs.length > 1 && (
          <select value={tab ?? ""} onChange={(e) => { setTab(e.target.value || undefined); setPage(1); }} aria-label="Sheet tab" className="rounded-full bg-surface-2 px-3 py-1.5 text-small text-ink outline-none focus-visible:ring-2 focus-visible:ring-brand/30">
            <option value="">Every tab</option>
            {got.tabs.map((t) => <option key={t.name} value={t.name}>{t.name} · {t.people}</option>)}
          </select>
        )}
        <input
          type="search"
          value={typed}
          onChange={(e) => { setTyped(e.target.value); setPage(1); }}
          placeholder="Search this list"
          aria-label="Search inside this list"
          className="w-56 max-w-full rounded-full bg-surface-2 px-4 py-1.5 text-small text-ink outline-none placeholder:text-ink-3 focus-visible:ring-2 focus-visible:ring-brand/30"
        />
      </div>
      {top && <p className="truncate text-caption text-ink-3" title={top}>{top}</p>}

      <div className="flex min-h-0 flex-1 gap-4">
        <div ref={body} className={"min-h-0 flex-1 flex-col overflow-y-auto [scrollbar-width:none] " + (open ? "flex max-lg:hidden" : "flex")}>
          {!got ? (
            <RowsSkeleton />
          ) : !got.ok ? (
            <p role="alert" className="text-small text-warn">{got.message}</p>
          ) : !got.total ? (
            <p className="py-6 text-center text-small text-ink-3">Nobody here matches. Try another filter or fewer words.</p>
          ) : (
            <div className="overflow-hidden rounded-md border border-border bg-surface">
              <div className={COLS + " border-b border-border py-2 text-caption font-medium text-ink-3"}>
                <span>Name</span>
                <span className="max-md:hidden">Title · company</span>
                <span>What happened</span>
              </div>
              <ul>
                {got.people.map((p) => (
                  <li key={p.id}>
                    <button
                      type="button"
                      onClick={() => setOpen(open?.id === p.id ? undefined : p)}
                      aria-expanded={open?.id === p.id}
                      className={COLS + " w-full border-b border-border py-2.5 text-left text-small last:border-0 " + (open?.id === p.id ? "bg-brand-tint" : "hover:bg-canvas")}
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium text-ink">{p.name ?? "Name not written"}</span>
                        <span className="block truncate text-caption text-ink-3 md:hidden">{[p.title, p.company].filter(Boolean).join(" · ")}</span>
                        {p.usedBy && <span className="block truncate text-caption text-info">In use by {p.usedBy}</span>}
                      </span>
                      <span className="truncate text-ink-2 max-md:hidden">{[p.title, p.company].filter(Boolean).join(" · ") || <span className="text-ink-3">Not on the old sheet</span>}</span>
                      <span><span className={chipCls + OUTCOME[p.outcome].tone}>{OUTCOME[p.outcome].label}</span></span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {got?.ok && <Pager page={got.page} pages={got.pages} onPage={setPage} />}
        </div>
        {open && <PersonPanel key={open.id} p={open} working={working} onWorking={onWorking} onClose={() => setOpen(undefined)} />}
      </div>
    </div>
  );
}

function PersonPanel({ p, working, onWorking, onClose }: { p: Person; working?: MyOpening; onWorking: (o: MyOpening) => void; onClose: () => void }) {
  const openings = useMyOpenings();
  const take = useTake();
  const [busy, setBusy] = useState(false);
  const [used, setUsed] = useState<Used>();
  const [copied, setCopied] = useState(false);
  const el = useRef<HTMLElement>(null);
  useSwap(el, used ? "used" : "person");
  const go = async (o: MyOpening) => {
    onWorking(o);
    setBusy(true);
    setUsed(await take(p.id, o, p.name));
    setBusy(false);
  };
  const tabs = [...new Set(p.details.map((d) => d.tab))];
  return (
    <aside ref={el} aria-label={p.name ?? "Person"} className="flex min-h-0 w-[max(26rem,340px)] shrink-0 flex-col overflow-y-auto rounded-lg bg-surface p-5 shadow-float ring-1 ring-border/60 [scrollbar-width:none] max-lg:w-full">
      <header className="flex items-start gap-3">
        <span className="min-w-0 flex-1">
          <h3 className="text-h3 font-medium text-ink">{p.name ?? "Name not written"}</h3>
          <p className="text-small text-ink-2">{[p.title, p.company].filter(Boolean).join(" · ") || "Title and company not on the old sheet"}</p>
        </span>
        <button type="button" onClick={onClose} aria-label="Close" className="rounded-full px-2.5 py-1 text-small text-ink-3 hover:bg-surface-2 hover:text-ink">✕</button>
      </header>
      <p className="flex flex-wrap items-center gap-1.5 pt-3">
        <span className={chipCls + OUTCOME[p.outcome].tone}>{OUTCOME[p.outcome].label}</span>
        <span className={chipCls + "bg-surface-2 text-ink-2"}>On {p.tabs.join(", ") || "the list"}</span>
        {p.usedBy && <span className={chipCls + "bg-info-soft text-info"}>In use by {p.usedBy}</span>}
      </p>

      {p.comment && <p className="mt-4 rounded-md bg-surface-2 px-4 py-3 text-small text-ink">{p.comment}</p>}

      {tabs.map((t) => (
        <section key={t} className="mt-4">
          {tabs.length > 1 && <h4 className="pb-1 text-caption font-medium text-ink-3">{t}</h4>}
          <dl className="grid grid-cols-[minmax(0,8rem)_minmax(0,1fr)] gap-x-4 gap-y-1.5">
            {p.details.filter((d) => d.tab === t).map((d, i) => (
              <div key={i} className="contents">
                <dt className="truncate text-small text-ink-3" title={d.k}>{d.k}</dt>
                <dd className="break-words text-small text-ink">{d.v}</dd>
              </div>
            ))}
          </dl>
        </section>
      ))}
      {!p.comment && !p.details.length && <p className="mt-4 text-small text-ink-3">The old sheet kept nothing else about this person.</p>}

      <div className="mt-auto flex flex-col gap-2 pt-5">
        {used?.ok ? (
          <div className="flex flex-col gap-2 rounded-md bg-brand-tint p-4">
            <p className="text-small text-ink">{used.added}</p>
            {used.url && (
              <a href={used.url} target="_blank" rel="noreferrer" className="self-start rounded-full bg-brand px-4 py-2 text-small font-medium text-white hover:bg-brand-strong">
                Open LinkedIn ↗
              </a>
            )}
            {used.phone && (
              <button type="button" onClick={() => void navigator.clipboard?.writeText(used.phone!).then(() => setCopied(true))} className="self-start rounded-full bg-surface px-4 py-2 text-small text-ink shadow-card hover:bg-surface-2">
                {used.phone} · {copied ? "Copied" : "Copy"}
              </button>
            )}
          </div>
        ) : !p.hasLink && !p.hasPhone ? (
          <p className="text-small text-ink-3">No LinkedIn link or number was kept for this person.</p>
        ) : (
          <>
            {used && !used.ok && <p role="alert" className="text-small text-warn">{used.message}</p>}
            <p className="text-caption text-ink-3">
              {[p.hasLink && "LinkedIn", p.hasPhone && "phone"].filter(Boolean).join(" and ")} on file. Taking them for an opening opens it and is kept.
            </p>
            {working ? (
              <button type="button" disabled={busy} onClick={() => void go(working)} className="rounded-full bg-brand px-4 py-2.5 text-small font-medium text-white hover:bg-brand-strong disabled:opacity-50">
                {busy ? "Taking…" : `Use for ${working.title}`}
              </button>
            ) : !openings ? (
              <span className="shimmer h-10 rounded-full" />
            ) : openings.length ? (
              <>
                <p className="text-small text-ink-2">Use for which of your openings?</p>
                <div className="flex flex-wrap gap-1.5">
                  {openings.slice(0, 8).map((o) => (
                    <button key={o.id} type="button" disabled={busy} onClick={() => void go(o)} className="max-w-full truncate rounded-full bg-surface-2 px-3 py-1.5 text-small text-ink hover:bg-surface-3 disabled:opacity-50">
                      {o.title}
                    </button>
                  ))}
                </div>
              </>
            ) : (
              <p className="text-small text-ink-3">You have no open openings to take people for.</p>
            )}
          </>
        )}
      </div>
    </aside>
  );
}
