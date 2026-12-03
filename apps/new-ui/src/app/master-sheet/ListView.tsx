"use client";
// One old list: its L tabs, what was written above them, and a page of its people.
// A person opens to show every other column the old sheet held.
import { useRef, useState } from "react";
import { useSwap } from "@/lib/gsap";
import { chip, filterPill, Pager, panel, people, pill, RowsSkeleton, SaveButton } from "./bits";
import { useList, type Shelf } from "./data";
import type { PastList, Person } from "./types";

export default function ListView({ list, shelf, onBack }: { list: PastList; shelf: Shelf; onBack: () => void }) {
  const [typed, setTyped] = useState("");
  const [tab, setTab] = useState<string>();
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState("");
  const got = useList(list.id, typed.trim(), tab, page);
  const body = useRef<HTMLDivElement>(null);
  useSwap(body, `${tab}-${page}-${got?.ok}`);
  const above = got?.ok ? got.tabs.filter((t) => (!tab || t.name === tab) && t.top.length) : [];
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 pb-3">
      <header className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={onBack} className={pill}>← Back</button>
        <span className="min-w-0 flex-1">
          <h2 className="truncate text-h3 font-medium text-ink">{list.position}</h2>
          <p className="text-caption text-ink-3">{[list.client, list.year, people(list.people)].filter(Boolean).join(" · ")}</p>
        </span>
        {list.check && <span className={chip + "bg-warn-soft text-warn"}>Check against SharePoint</span>}
        <SaveButton shelf={shelf} keep={{ label: [list.position, list.client].filter(Boolean).join(" · "), listId: list.id }} />
      </header>
      <div className="flex flex-wrap items-center gap-1.5">
        {got?.ok && got.tabs.length > 1 &&
          [undefined, ...got.tabs.map((t) => t.name)].map((name) => (
            <button key={name ?? "all"} type="button" aria-pressed={tab === name} onClick={() => { setTab(name); setPage(1); }} className={filterPill(tab === name)}>
              {name ?? "All tabs"}
              {name && <span className="pl-1.5 opacity-70">{got.tabs.find((t) => t.name === name)?.people}</span>}
            </button>
          ))}
        <input
          type="search"
          value={typed}
          onChange={(e) => { setTyped(e.target.value); setPage(1); }}
          placeholder="Search this list"
          aria-label="Search inside this list"
          className="ml-auto w-64 max-w-full rounded-full border border-border bg-surface px-4 py-1.5 text-small text-ink outline-none placeholder:text-ink-3 focus-visible:ring-2 focus-visible:ring-brand/30"
        />
      </div>
      <div ref={body} className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:none]">
        {!got ? (
          <RowsSkeleton rows={10} />
        ) : !got.ok ? (
          <p role="alert" className="text-small text-warn">{got.message}</p>
        ) : (
          <>
            {above.length > 0 && (
              <details className="mb-2 rounded-md bg-surface-2 px-4 py-2">
                <summary className="cursor-pointer text-caption font-medium text-ink-2">Written at the top of the sheet</summary>
                {above.map((t) => (
                  <p key={t.name} className="break-words pt-1 text-caption text-ink-3"><b className="font-medium text-ink-2">{t.name}</b> {t.top.join("  ·  ")}</p>
                ))}
              </details>
            )}
            {!got.total && <p className="text-small text-ink-3">Nobody on this list has those words.</p>}
            <ul className="grid grid-cols-2 items-start gap-2 max-md:grid-cols-1">
              {got.people.map((p) => (
                <PersonCard key={p.id} p={p} open={open === p.id} onToggle={() => setOpen(open === p.id ? "" : p.id)} />
              ))}
            </ul>
          </>
        )}
      </div>
      {got?.ok && <Pager page={got.page} pages={got.pages} total={got.total} noun="people" onPage={setPage} />}
      <p className="text-center text-caption text-ink-3">Links and phone numbers stay locked for now.</p>
    </div>
  );
}

function PersonCard({ p, open, onToggle }: { p: Person; open: boolean; onToggle: () => void }) {
  const more = useRef<HTMLDivElement>(null);
  useSwap(more, open);
  const detail = p.details.length > 0 || !!p.comment;
  return (
    <li className={"min-w-0 " + (open ? panel : "rounded-md border border-border bg-surface")}>
      <button type="button" onClick={onToggle} disabled={!detail} aria-expanded={detail ? open : undefined} className="flex w-full flex-col gap-0.5 px-4 py-2.5 text-left">
        <span className="flex w-full items-center gap-2">
          <span className="min-w-0 flex-1 truncate text-small font-medium text-ink">{p.name ?? "Name not written"}</span>
          {p.tabs.slice(0, 3).map((t) => <span key={t} className={chip + "bg-violet-soft text-violet"}>{t}</span>)}
          {p.hasLink && <span className={chip + "bg-info-soft text-info"}>LinkedIn</span>}
          {p.hasPhone && <span className={chip + "bg-success-soft text-success"}>Phone</span>}
          <span aria-hidden="true" className={"w-3 text-small text-ink-3 " + (detail ? "" : "invisible")}>{open ? "▴" : "▾"}</span>
        </span>
        <span className="w-full truncate text-caption text-ink-2">{[p.title, p.company].filter(Boolean).join(" · ") || "Title not written"}</span>
        {!open && p.comment && <span className="w-full truncate text-caption text-ink-3">{p.comment}</span>}
      </button>
      <div ref={more}>
        {open && (
          <div className="border-t border-border px-4 py-3">
            {p.comment && <p className="break-words pb-2 text-small text-ink">{p.comment}</p>}
            {p.details.length > 0 && (
              <dl className="grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-4 gap-y-1">
                {p.details.map((d, i) => (
                  <div key={i} className="contents">
                    <dt className="text-caption text-ink-3">{d.tab} · {d.k}</dt>
                    <dd className="break-words text-caption text-ink">{d.v}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        )}
      </div>
    </li>
  );
}
