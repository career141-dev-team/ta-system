"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useSwap } from "@/lib/gsap";
import Notch from "../../openings/[id]/Notch";
import Toast from "../../openings/[id]/Toast";
import TickBar from "../../openings/[id]/TickBar";
import { sizeOf, useCvFiles, useOpenFile, usePosition, useSheet, useSheetRows, yearLabel, type CvFile, type FilePerson, type PositionPage } from "../pastLibrary";

// One old position, laid out like an opening page (owner, 9 Dec 2026): the title row,
// then one white card with two lists - CVs and Headhunting. A row opens its view in
// place; Back returns to the lists.
//   CVs:         All CVs · Scoops · Sent to client (the last two once this position is
//                matched to an AURA opening - SharePoint folders do not mark them)
//   Headhunting: Overview · L sheets · Master sheet file

type View = "overview-page" | "cvs" | "hh" | "lists" | "files";
const ROW =
  "flex h-18.25 w-full items-center gap-3 px-2 text-left text-row font-light text-ink-2 transition-[color,translate,font-weight] hover:translate-x-1 hover:font-medium hover:text-brand-strong focus-visible:font-medium focus-visible:text-brand-strong md:h-full";
const OFF_ROW = "flex h-18.25 w-full items-center gap-3 px-2 text-left text-row font-light text-ink-3 md:h-full";
const LINE = "border-b border-solid [border-image:linear-gradient(to_right,var(--color-border),transparent)_1] md:min-h-0";
const PILL = "flex h-[max(2.125rem,26px)] items-center gap-1.5 rounded-full border-[1.5px] border-brand bg-white px-3.75 text-pill";

export default function Position() {
  const id = useSearchParams().get("id") ?? "";
  const got = usePosition(id);
  const [view, setView] = useState<View>("overview-page");
  const [toast, setToast] = useState<{ rest: string; n: number } | null>(null);
  // Every message here is a refusal or a failure (an open file needs no word).
  const tell = (rest: string) => setToast({ rest, n: Date.now() });
  const stage = useRef<HTMLElement>(null);
  useSwap(stage, view);

  return (
    <main ref={stage} className="relative mx-26.25 mt-10.25 flex min-h-0 flex-1 flex-col pb-8 max-md:mx-4 max-md:mt-5 max-md:overflow-y-auto">
      {!got ? (
        <div role="status" aria-label="Loading" className="flex flex-col gap-4">
          <span className="shimmer h-7 w-1/2 rounded-sm" />
          <span className="shimmer h-[50dvh] w-full rounded-lg" />
        </div>
      ) : !got.ok ? (
        <div className="flex flex-col items-start gap-3">
          <p className="text-body text-danger">{got.message}</p>
          <Link href="/master-sheet" className="text-small text-brand hover:text-brand-strong">Back to the Master Sheet</Link>
        </div>
      ) : (
        <>
          <TitleRow p={got} onBack={view === "overview-page" ? undefined : () => setView("overview-page")} />
          {view === "overview-page" ? (
            <Lists p={got} go={setView} />
          ) : (
            <section className="relative mt-6.5 flex min-h-0 flex-1 flex-col rounded-lg bg-white px-[max(2rem,16px)] pb-6 pt-12">
              <Notch small label={LABEL[view]} />
              {view === "cvs" && <AllCvs id={id} tell={tell} />}
              {view === "hh" && <Overview p={got} />}
              {view === "lists" && <LSheets p={got} tell={tell} />}
              {view === "files" && <SheetFiles p={got} tell={tell} />}
            </section>
          )}
        </>
      )}
      {toast && <Toast key={toast.n} rest={toast.rest} warn />}
    </main>
  );
}

const LABEL: Record<View, string> = { "overview-page": "", cvs: "All CVs", hh: "Overview", lists: "L sheets", files: "Master sheet file" };

function TitleRow({ p, onBack }: { p: PositionPage; onBack?: () => void }) {
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
      {onBack ? (
        <button type="button" onClick={onBack} className="flex items-center gap-1.5 text-small text-ink-2 hover:text-ink">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4" aria-hidden="true">
            <path d="M19 12H5M11 18l-6-6 6-6" />
          </svg>
          Back
        </button>
      ) : (
        <Link href="/master-sheet" className="flex items-center gap-1.5 text-small text-ink-2 hover:text-ink">
          <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-4" aria-hidden="true">
            <path d="M19 12H5M11 18l-6-6 6-6" />
          </svg>
          Master Sheet
        </Link>
      )}
      <span aria-hidden="true" className="hidden h-6.5 w-px bg-ink sm:block" />
      <h1 className="text-title font-semibold">{p.position.position}</h1>
      <span aria-hidden="true" className="hidden h-6.5 w-px bg-ink sm:block" />
      <span className="text-title font-semibold">{p.position.client}</span>
      <span aria-hidden="true" className="hidden h-6.5 w-px bg-ink sm:block" />
      <span className={PILL}>{yearLabel(p.position.year)}</span>
      <span className={PILL} title={`${p.position.files ?? p.position.cvs} files in this SharePoint folder`}>
        {p.position.cvs} CV{p.position.cvs === 1 ? "" : "s"}
        {p.position.uniqueCvs != null && p.position.uniqueCvs !== p.position.cvs && ` · ${p.position.uniqueCvs} different`}
      </span>
      {p.position.inAura != null && <span className={PILL}>{p.position.inAura} in AURA</span>}
    </div>
  );
}

const initialsOf = (name = "") => name.split(/\s+/).filter((w) => /^[a-z]/i.test(w)).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "CV";
const lkr = (n: number) => `LKR ${n.toLocaleString("en-LK")}`;
const noticeOf = (d: number) => (d <= 0 ? "Can start now" : d % 30 === 0 ? `${d / 30} month${d === 30 ? "" : "s"} notice` : `${d} days notice`);

/** One library CV as the Pipeline's card (16 Dec 2026, owner: everything read from the CV at one
 *  glance, nothing missing drawn; open the CV only when it looks right). A CV not read into AURA
 *  is the file alone. */
function FileCard({ f, press }: { f: CvFile; press: (key: string, download: boolean) => Promise<void> }) {
  const p: FilePerson | undefined = f.person;
  const line = (label: string, v?: string) => v && <p className="truncate">{label} : {v}</p>;
  const chips = [
    p?.noticeDays != null ? noticeOf(p.noticeDays) : null,
    p?.currentSalary ? `Now ${lkr(p.currentSalary)}` : null,
    p?.expectedSalary ? `Wants ${lkr(p.expectedSalary)}` : null,
    p?.degree ?? null,
    ...(p?.skills ?? []),
  ].filter((x): x is string => !!x);
  const BTN = "rounded-full border border-border px-3 py-1 text-chip text-ink-2 hover:border-border-strong hover:text-ink";
  return (
    <article className="flex h-full flex-col rounded-md border border-border bg-white p-[max(1rem,12px)]">
      <div className="flex items-start gap-[max(0.6rem,7px)]">
        <span className={"flex size-[max(2.4rem,32px)] shrink-0 items-center justify-center rounded-full font-semibold " + (p ? "bg-info-soft text-chip text-info" : "bg-surface-2 text-caption uppercase text-ink-2")}>
          {p ? initialsOf(p.name) : f.ext || "file"}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-card-name font-semibold leading-tight text-ink">{p?.name ?? f.name}</p>
          {p?.title ? <p className="truncate text-card-sub text-ink-2">{p.title}</p> : !p && <p className="text-card-sub text-ink-3">Not read into AURA yet</p>}
        </div>
        {p?.linkedin && (
          <a href={/^https?:/i.test(p.linkedin) ? p.linkedin : `https://${p.linkedin}`} target="_blank" rel="noopener noreferrer" className="shrink-0 rounded-md bg-info-soft px-1.5 py-0.5 text-chip font-medium text-info hover:bg-info hover:text-white">
            in
          </a>
        )}
      </div>
      {p && (
        <div className="mt-[max(0.8rem,9px)] space-y-[max(0.4rem,4px)] text-card-line text-ink-2">
          {line("C", p.company)}
          {(p.location || p.years != null) && (
            <p className="flex items-center">
              {p.location && <span className="min-w-0 flex-1 truncate">L : {p.location}</span>}
              {p.location && p.years != null && <span aria-hidden="true" className="mx-2 h-[1em] w-px bg-ink-2" />}
              {p.years != null && <span className="shrink-0">E : {p.years} yrs</span>}
            </p>
          )}
          {line("P", p.phone)}
          {line("M", p.email)}
        </div>
      )}
      {chips.length > 0 && (
        <div className="mt-[max(0.7rem,8px)] flex flex-wrap gap-[max(0.35rem,4px)] text-chip">
          {chips.map((c) => (
            <span key={c} className="max-w-full truncate rounded-md bg-surface-3 px-1.5 py-0.5 text-ink">{c}</span>
          ))}
        </div>
      )}
      <div className="mt-auto flex items-center gap-2 pt-[max(0.8rem,9px)]">
        <span className="min-w-0 flex-1 truncate text-caption text-ink-3" title={f.name}>{p ? f.name : sizeOf(f.size)}</span>
        <button type="button" onClick={() => void press(f.key, false)} className={BTN}>Open CV</button>
        <button type="button" onClick={() => void press(f.key, true)} className={BTN}>Download</button>
      </div>
    </article>
  );
}

/** The two lists, as an opening's ATS and Headhunting columns. */
function Lists({ p, go }: { p: PositionPage; go: (v: View) => void }) {
  const later = "Comes once this position is matched to an AURA opening";
  return (
    <div className="relative mt-6.5 grid rounded-lg bg-white max-md:flex-none md:h-full md:max-h-[40rem] md:min-h-[24rem] md:flex-none md:grid-cols-2">
      <section className="relative flex min-h-0 flex-col pb-6 pl-7 pr-4.75 pt-12.25 md:pb-16.75">
        <Notch label="CVs" />
        <ul className="md:grid md:min-h-0 md:flex-1 md:grid-rows-5">
          <li className={LINE}>
            <button type="button" onClick={() => go("cvs")} className={ROW}>
              All CVs <span className="text-small text-ink-3">{p.position.cvs}</span>
            </button>
          </li>
          <li className={LINE}>
            <span className={OFF_ROW} title={later}>
              Scoops <span className="text-caption text-ink-3">{later}</span>
            </span>
          </li>
          <li className={LINE}>
            <span className={OFF_ROW} title={later}>
              Sent to client <span className="text-caption text-ink-3">{later}</span>
            </span>
          </li>
        </ul>
      </section>
      <section className="relative flex min-h-0 flex-col pb-16.75 pl-6.25 pr-5.5 pt-12.25">
        <Notch label="Headhunting" />
        <ul className="md:grid md:min-h-0 md:flex-1 md:grid-rows-5">
          <li className={LINE}>
            <button type="button" onClick={() => go("hh")} className={ROW}>
              Overview
            </button>
          </li>
          <li className={LINE}>
            <button type="button" onClick={() => go("lists")} className={ROW}>
              L sheets <span className="text-small text-ink-3">{p.lists.length}</span>
            </button>
          </li>
          <li className={LINE}>
            <button type="button" onClick={() => go("files")} className={ROW}>
              Master sheet file <span className="text-small text-ink-3">{p.sheetFiles.length}</span>
            </button>
          </li>
        </ul>
      </section>
      <span aria-hidden="true" className="absolute bottom-11.25 left-1/2 top-6.5 hidden w-px bg-border md:block" />
    </div>
  );
}

/** Every CV the library holds for this position: the file, and the person when AURA already has that file. */
function AllCvs({ id, tell }: { id: string; tell: (s: string) => void }) {
  const [q, setQ] = useState("");
  const [asked, setAsked] = useState("");
  const got = useCvFiles(id, asked);
  const open = useOpenFile();
  const press = async (key: string, download: boolean) => {
    const err = await open(key, download);
    if (err) tell(err);
  };
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <form
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          setAsked(q);
        }}
        className="flex h-[max(2.75rem,36px)] w-[max(22rem,200px)] items-center gap-3 rounded-full bg-surface-2 px-4 text-small max-sm:w-full"
      >
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a file name" aria-label="Find a file name" className="min-w-0 flex-1 bg-transparent text-ink outline-none placeholder:text-ink-3" />
      </form>
      {got.message && <p className="text-small text-danger">{got.message}</p>}
      <ul className="-mx-2 grid min-h-0 flex-1 auto-rows-max grid-cols-1 gap-3 overflow-y-auto px-2 pb-2 sm:grid-cols-2 xl:grid-cols-3">
        {!got.rows.length && got.loading && [0, 1, 2, 3, 4, 5].map((k) => <li key={k} className="shimmer h-44 rounded-md" />)}
        {!got.rows.length && !got.loading && !got.message && <li className="col-span-full py-4 text-small text-ink-3">{asked ? `No file matches "${asked}" on this page.` : "No CVs here."}</li>}
        {got.rows.map((f) => (
          <li key={f.key}>
            <FileCard f={f} press={press} />
          </li>
        ))}
        {!got.done && (
          <li className="col-span-full flex justify-center py-4">
            <button type="button" onClick={() => void got.loadMore()} disabled={got.loading} className="rounded-full border border-border px-5 py-2 text-small text-ink-2 hover:border-border-strong hover:text-ink disabled:opacity-60">
              {got.loading ? "Loading…" : "Load more"}
            </button>
          </li>
        )}
      </ul>
    </div>
  );
}

/** What happened to the people hunted on this position's L sheets, read from their comments. */
function Overview({ p }: { p: PositionPage }) {
  const o = p.overview;
  if (!o.saved) return <p className="text-small text-ink-3">No L sheet has been read for this position, so there is nothing to count yet.</p>;
  const tiles: [string, number, string][] = [
    ["LinkedIn profiles saved", o.saved, `${p.lists.length} L sheet${p.lists.length === 1 ? "" : "s"}`],
    ["Approached", o.approached, `${Math.round((o.approached / o.saved) * 100)}% of saved`],
    ["Interested", o.interested, "said yes"],
    ["Sent a CV", o.cv, "CV received or sent"],
    ["Not interested", o.not, "said no"],
    ["No answer", o.noAnswer, "never replied"],
  ];
  return (
    <div className="grid grid-cols-3 gap-[max(1.25rem,10px)] max-md:grid-cols-2">
      {tiles.map(([label, n, sub]) => (
        <div key={label} className="flex flex-col gap-1 rounded-md bg-surface-2 px-5 py-4">
          <span className="text-small text-ink-2">{label}</span>
          <span className="text-h1 font-light tabular-nums text-ink">{n}</span>
          <span className="text-caption text-ink-3">{sub}</span>
        </div>
      ))}
    </div>
  );
}

/** The read L sheets: pick one to read it as the team kept it. */
function LSheets({ p, tell }: { p: PositionPage; tell: (s: string) => void }) {
  const [open, setOpen] = useState(p.lists.length === 1 ? p.lists[0].id : "");
  if (!p.lists.length) return <p className="text-small text-ink-3">No L sheet has been read for this position. Its sheet files are under Master sheet file.</p>;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      {p.lists.length > 1 && (
        <div className="flex flex-wrap gap-2">
          {p.lists.map((l, i) => (
            <button key={l.id} type="button" onClick={() => setOpen(l.id)} className={"rounded-full px-3.5 py-1.5 text-small transition-colors " + (open === l.id ? "bg-ink text-white" : "bg-surface-2 text-ink-2 hover:text-ink")}>
              {l.position ?? `Sheet ${i + 1}`} · {l.people}
            </button>
          ))}
        </div>
      )}
      {open ? <SheetTable listId={open} tell={tell} /> : <p className="text-small text-ink-3">Pick a sheet.</p>}
    </div>
  );
}

/** The sheet files in this position's folder: every read one opens here (an L list as its list, any
 *  other sheet row by row, 17 Dec 2026), every one downloads. */
function SheetFiles({ p, tell }: { p: PositionPage; tell: (s: string) => void }) {
  const first = p.sheetFiles.find((f) => f.listId || f.rowsRead);
  const [open, setOpen] = useState(first ? first.listId ?? `k:${first.key}` : "");
  const file = useOpenFile();
  if (!p.sheetFiles.length) return <p className="text-small text-ink-3">No sheet file in this position&apos;s folder.</p>;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        {p.sheetFiles.map((f) => {
          const id = f.listId ?? (f.rowsRead ? `k:${f.key}` : "");
          return (
            <span key={f.key} className={"flex items-center gap-1 rounded-full py-1 pl-3.5 pr-1 text-small " + (id && open === id ? "bg-ink text-white" : "bg-surface-2 text-ink-2")}>
              <button type="button" disabled={!id} onClick={() => id && setOpen(id)} title={id ? "Show it here" : "Not read into AURA yet - download it to look"} className="disabled:cursor-default">
                {f.name}
              </button>
              <button
                type="button"
                aria-label={`Download ${f.name}`}
                title={`Download (${sizeOf(f.size)})`}
                onClick={() => void file(f.key, true).then((err) => err && tell(err))}
                className="flex size-6 items-center justify-center rounded-full hover:bg-surface-3 hover:text-ink"
              >
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-3.5" aria-hidden="true">
                  <path d="M12 4v12M6 10l6 6 6-6M5 20h14" />
                </svg>
              </button>
            </span>
          );
        })}
      </div>
      {!open ? (
        <p className="text-small text-ink-3">These files are not read into AURA yet. Download one to look at it.</p>
      ) : open.startsWith("k:") ? (
        <RowsTable key={open} fileKey={open.slice(2)} tell={tell} />
      ) : (
        <SheetTable key={open} listId={open} tell={tell} />
      )}
    </div>
  );
}

const colName = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : colName(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));

/** Any other sheet, cell for cell as in Excel (columns A, B, C...), with the AURA person each row's
 *  own phone or email proved; tick those rows to export them or add them to an opening. */
function RowsTable({ fileKey, tell }: { fileKey: string; tell: (s: string) => void }) {
  const [tab, setTab] = useState<string | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const got = useSheetRows(fileKey, tab, page);
  const file = useOpenFile();
  if (!got) return <div role="status" aria-label="Loading" className="shimmer h-48 rounded-md" />;
  if (!got.ok) return <p className="text-small text-danger">{got.message}</p>;
  const cols = Array.from({ length: got.cols }, (_, i) => colName(i));
  const flip = (id: string) =>
    setTicked((t) => {
      const n = new Set(t);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {got.tabs.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              setTab(t);
              setPage(1);
            }}
            className={"rounded-sm px-3 py-1 text-small transition-colors " + (t === got.tab ? "bg-brand-soft font-medium text-brand" : "text-ink-2 hover:bg-surface-2")}
          >
            {t}
          </button>
        ))}
        <span className="ml-auto text-small text-ink-3">
          {got.total} row{got.total === 1 ? "" : "s"}
          {got.matched > 0 && ` · ${got.matched} in AURA`}
        </span>
        <button type="button" onClick={() => void file(got.file.key, true).then((err) => err && tell(err))} className="rounded-full border border-border px-3.5 py-1.5 text-small text-ink-2 hover:border-border-strong hover:text-ink">
          Download {got.file.name}
        </button>
      </div>
      {ticked.size > 0 && <TickBar candidateIds={[...ticked]} from="database" onClear={() => setTicked(new Set())} />}
      <div className="min-h-0 flex-1 overflow-auto rounded-md border border-border">
        <table className="w-full border-collapse text-small">
          <thead className="sticky top-0 z-10 bg-surface-2">
            <tr>
              <th className="w-10 px-2 py-2 text-left font-medium text-ink-3">#</th>
              <th className="whitespace-nowrap px-3 py-2 text-left font-medium text-ink-2">In AURA</th>
              {cols.map((c) => (
                <th key={c} className="px-3 py-2 text-left font-medium text-ink-3">{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {got.rows.map((r) => (
              <tr key={r.row} className={"border-t border-border " + (r.person && ticked.has(r.person.id) ? "bg-brand-tint" : "")}>
                <td className="px-2 py-2 font-mono text-mono text-ink-3">{r.row}</td>
                <td className="whitespace-nowrap px-3 py-2">
                  {r.person && (
                    <label className="flex cursor-pointer items-center gap-2 text-brand">
                      <input type="checkbox" checked={ticked.has(r.person.id)} onChange={() => flip(r.person!.id)} className="accent-[var(--color-brand)]" aria-label={`Tick ${r.person.name}`} />
                      <span className="max-w-[12rem] truncate rounded-sm bg-brand-soft px-2 py-0.5 text-caption font-medium" title={r.person.name}>{r.person.name}</span>
                    </label>
                  )}
                </td>
                {cols.map((c, j) => (
                  <td key={c} className="max-w-[22rem] truncate px-3 py-2 text-ink" title={r.cells[j]}>
                    {r.cells[j]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {got.pages > 1 && (
        <div className="flex items-center justify-center gap-3 text-small text-ink-2">
          <button type="button" disabled={got.page <= 1} onClick={() => setPage(got.page - 1)} className="rounded-full px-3 py-1 hover:bg-surface-2 disabled:opacity-40">
            Previous
          </button>
          <span className="tabular-nums">
            {got.page} of {got.pages}
          </span>
          <button type="button" disabled={got.page >= got.pages} onClick={() => setPage(got.page + 1)} className="rounded-full px-3 py-1 hover:bg-surface-2 disabled:opacity-40">
            Next
          </button>
        </div>
      )}
    </div>
  );
}

/** A read sheet as the team kept it: its tabs, then the rows, plain and read only. */
function SheetTable({ listId, tell }: { listId: string; tell: (s: string) => void }) {
  const [tab, setTab] = useState<string | undefined>(undefined);
  const [page, setPage] = useState(1);
  const got = useSheet(listId, tab, page);
  const file = useOpenFile();
  if (!got) return <div role="status" aria-label="Loading" className="shimmer h-48 rounded-md" />;
  if (!got.ok) return <p className="text-small text-danger">{got.message}</p>;
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        {got.tabs.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => {
              setTab(t);
              setPage(1);
            }}
            className={"rounded-sm px-3 py-1 text-small transition-colors " + (t === got.tab ? "bg-brand-soft font-medium text-brand" : "text-ink-2 hover:bg-surface-2")}
          >
            {t}
          </button>
        ))}
        <span className="ml-auto text-small text-ink-3">
          {got.total} row{got.total === 1 ? "" : "s"}
        </span>
        <button type="button" onClick={() => void file(got.file.key, true).then((err) => err && tell(err))} className="rounded-full border border-border px-3.5 py-1.5 text-small text-ink-2 hover:border-border-strong hover:text-ink">
          Download {got.file.name}
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-auto rounded-md border border-border">
        <table className="w-full border-collapse text-small">
          <thead className="sticky top-0 bg-surface-2">
            <tr>
              {got.columns.map((c) => (
                <th key={c} className="whitespace-nowrap px-3 py-2 text-left font-medium text-ink-2">
                  {c}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {got.rows.map((r, i) => (
              <tr key={i} className="border-t border-border">
                {got.columns.map((c, j) => (
                  <td key={c} className="max-w-[22rem] truncate px-3 py-2 text-ink" title={r[j]}>
                    {/^https?:\/\//.test(r[j] ?? "") ? (
                      <a href={r[j]} target="_blank" rel="noopener noreferrer" className="text-brand hover:text-brand-strong">
                        {c === "LinkedIn" ? "Profile" : "Link"}
                      </a>
                    ) : (
                      r[j]
                    )}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {got.pages > 1 && (
        <div className="flex items-center justify-center gap-3 text-small text-ink-2">
          <button type="button" disabled={got.page <= 1} onClick={() => setPage(got.page - 1)} className="rounded-full px-3 py-1 hover:bg-surface-2 disabled:opacity-40">
            Previous
          </button>
          <span className="tabular-nums">
            {got.page} of {got.pages}
          </span>
          <button type="button" disabled={got.page >= got.pages} onClick={() => setPage(got.page + 1)} className="rounded-full px-3 py-1 hover:bg-surface-2 disabled:opacity-40">
            Next
          </button>
        </div>
      )}
    </div>
  );
}
