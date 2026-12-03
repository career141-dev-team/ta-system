"use client";
// One old list: its L tabs and a page of its people. A person opens to show every
// other column the old sheet held.
import { useRef, useState } from "react";
import { useSwap } from "@/lib/gsap";
import { filterPill, Pager, people, pill, rows, RowsSkeleton, SaveButton } from "./bits";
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
  // What was written above the table shows once one L tab is chosen.
  const top = got?.ok && tab ? got.tabs.find((t) => t.name === tab)?.top.join("  ·  ") : "";
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3 pb-3">
      <header className="flex items-center gap-3">
        <button type="button" onClick={onBack} aria-label="Back" className={pill}>←</button>
        <span className="min-w-0 flex-1">
          <h2 className="truncate text-h3 font-medium text-ink">{list.position}</h2>
          <p className="truncate text-caption text-ink-3">{[list.client, list.year, people(list.people), list.check && "check against SharePoint"].filter(Boolean).join(" · ")}</p>
        </span>
        <SaveButton shelf={shelf} keep={{ label: [list.position, list.client].filter(Boolean).join(" · "), listId: list.id }} />
      </header>
      <div className="flex flex-wrap items-center gap-1.5">
        {got?.ok && got.tabs.length > 1 &&
          [undefined, ...got.tabs.map((t) => t.name)].map((name) => (
            <button key={name ?? "all"} type="button" aria-pressed={tab === name} onClick={() => { setTab(name); setPage(1); }} className={filterPill(tab === name)}>
              {name ?? "All"}
            </button>
          ))}
        <input
          type="search"
          value={typed}
          onChange={(e) => { setTyped(e.target.value); setPage(1); }}
          placeholder="Search this list"
          aria-label="Search inside this list"
          className="ml-auto w-64 max-w-full rounded-full bg-surface-2 px-4 py-1.5 text-small text-ink outline-none placeholder:text-ink-3 focus-visible:ring-2 focus-visible:ring-brand/30"
        />
      </div>
      <div ref={body} className="min-h-0 flex-1 overflow-y-auto [scrollbar-width:none]">
        {!got ? (
          <RowsSkeleton />
        ) : !got.ok ? (
          <p role="alert" className="text-small text-warn">{got.message}</p>
        ) : (
          <>
            {top && <p className="truncate pb-2 text-caption text-ink-3" title={top}>{top}</p>}
            {!got.total ? (
              <p className="text-small text-ink-3">Nobody on this list has those words.</p>
            ) : (
              <ul className={rows}>
                {got.people.map((p) => <PersonRow key={p.id} p={p} open={open === p.id} onToggle={() => setOpen(open === p.id ? "" : p.id)} />)}
              </ul>
            )}
          </>
        )}
      </div>
      {got?.ok && <Pager page={got.page} pages={got.pages} onPage={setPage} />}
    </div>
  );
}

function PersonRow({ p, open, onToggle }: { p: Person; open: boolean; onToggle: () => void }) {
  const more = useRef<HTMLDivElement>(null);
  useSwap(more, open);
  const locked = [p.hasLink && "LinkedIn", p.hasPhone && "phone"].filter(Boolean).join(" and ");
  return (
    <li className={open ? "bg-surface-2/50" : ""}>
      <button type="button" onClick={onToggle} aria-expanded={open} className="flex w-full items-center gap-3 px-4 py-2 text-left hover:bg-surface-2">
        <span className="min-w-0 flex-1 truncate text-small">
          <span className="font-medium text-ink">{p.name ?? "Name not written"}</span>
          <span className="pl-3 text-ink-3">{[p.title, p.company].filter(Boolean).join(" · ")}</span>
        </span>
        <span aria-hidden="true" className="shrink-0 text-small text-ink-3">{open ? "▴" : "▾"}</span>
      </button>
      <div ref={more}>
        {open && (
          <div className="flex flex-col gap-2 px-4 pb-3">
            {(p.title || p.company) && <p className="text-small text-ink-2 md:hidden">{[p.title, p.company].filter(Boolean).join(" · ")}</p>}
            {p.comment && <p className="break-words text-small text-ink">{p.comment}</p>}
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
            <p className="text-caption text-ink-3">{["On " + p.tabs.join(", "), locked && `${locked} on file, locked for now`].filter(Boolean).join(" · ")}</p>
          </div>
        )}
      </div>
    </li>
  );
}
