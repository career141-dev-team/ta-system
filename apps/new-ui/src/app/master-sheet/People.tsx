"use client";
// Everyone headhunted for a position before, as cards in the chat (3 Dec 2026, owner: "a
// user can't go inside and click everything - they see it at one list"): LinkedIn, phone,
// what happened, how and where they were hunted, the CV when the desk holds one. Tick and
// export, export the whole list, or add the ticked to the opening being worked on.
import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { cvUrl, useLive } from "@/lib/backend";
import { useSwap } from "@/lib/gsap";
import { xlsx } from "@/lib/xlsx";
import { sendLink } from "../openings/[id]/excelLive";
import { filterPill, Pager } from "./bits";
import { allHunted, useHunted, useIdeas } from "./data";
import { chipCls, OUTCOME } from "./ListView";
import type { HuntedPerson, MyOpening, Outcome } from "./types";

const CvPreview = dynamic(() => import("../openings/[id]/CvPreview"), { ssr: false });
const FILTERS: Outcome[] = ["interested", "cv", "noAnswer", "not", "unknown"];
const btn = "flex h-[max(2.4rem,33px)] items-center gap-2 rounded-full px-4 text-small font-medium transition-colors disabled:opacity-40 ";
const initials = (n?: string) => (n ?? "?").split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join("");
const huntedOn = (l: HuntedPerson["lists"][number]) => [l.position, l.client, l.year, l.tabs.join(" ")].filter(Boolean).join(" · ");

/** One sheet a TA can work from: every column, one row each. */
function save(rows: HuntedPerson[], about: string) {
  const file = xlsx(
    "Master Sheet",
    ["Name", "Current title", "Company", "LinkedIn", "Phone", "What happened", "Old comment", "Hunted for", "CV on file"],
    rows.map((p) => [p.name ?? "", p.title ?? "", p.company ?? "", p.url ?? "", p.phone ?? "", OUTCOME[p.outcome].label, p.comment ?? "", p.lists.map(huntedOn).join(" | "), p.candidateId ? "Yes" : ""]),
  );
  const url = URL.createObjectURL(new Blob([file], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `Master Sheet - ${about.replace(/[\\/:*?"<>|]/g, " ").slice(0, 60) || "people"}.xlsx`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function HuntedPeople({ q, year, working }: { q: string; year?: number; working?: MyOpening }) {
  const live = useLive();
  const [outcome, setOutcome] = useState<Outcome>();
  const [page, setPage] = useState(1);
  const [ticked, setTicked] = useState<HuntedPerson[]>([]);
  const [open, setOpen] = useState("");
  const [cv, setCv] = useState<HuntedPerson>();
  const [said, setSaid] = useState("");
  const [busy, setBusy] = useState(false);
  const got = useHunted(q, year, outcome, page);
  const body = useRef<HTMLDivElement>(null);
  useSwap(body, `${outcome}-${page}-${got?.ok}`);
  if (!got)
    return (
      <div className="grid grid-cols-1 gap-3 @min-[560px]:grid-cols-2 @min-[860px]:grid-cols-3">
        {[0, 1, 2].map((i) => <span key={i} className="shimmer h-40 rounded-lg" />)}
      </div>
    );
  if (!got.ok) return <p role="alert" className="text-small text-warn">{got.message}</p>;
  const isTicked = (p: HuntedPerson) => ticked.some((t) => t.id === p.id);
  const all = got.people.length > 0 && got.people.every(isTicked);
  const total = Object.values(got.outcomes).reduce((n, x) => n + x, 0);
  const exportAll = async () => {
    setBusy(true);
    const every = await allHunted(live, q, year, outcome);
    setBusy(false);
    if (every.ok) save(every.people, q);
    else setSaid(every.message);
  };
  const addTicked = async () => {
    if (!working) return;
    const withLink = ticked.filter((p) => p.url);
    setBusy(true);
    let added = 0;
    let last = "";
    for (const p of withLink) {
      const r = live ? await sendLink({ do: "add", openingId: working.id, url: p.url, name: p.name, note: "From the Master Sheet" }) : { ok: true, message: "" };
      if (r.ok) added += 1;
      else last = r.message;
    }
    setBusy(false);
    setSaid(`${added} of ${ticked.length} added to ${working.title}'s Excel Table.${ticked.length > withLink.length ? ` ${ticked.length - withLink.length} had no LinkedIn link.` : ""}${last ? ` ${last}` : ""}`);
  };

  return (
    <div className="@container flex flex-col gap-3">
      {total === 0 ? (
        <p className="text-small text-ink-3">Nobody was hunted for this before. Try fewer words or a similar title.</p>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-1.5">
            <button type="button" aria-pressed={!outcome} onClick={() => { setOutcome(undefined); setPage(1); }} className={filterPill(!outcome)}>All {total}</button>
            {FILTERS.filter((o) => got.outcomes[o]).map((o) => (
              <button key={o} type="button" aria-pressed={outcome === o} onClick={() => { setOutcome(o); setPage(1); }} className={filterPill(outcome === o)}>
                {OUTCOME[o].label} {got.outcomes[o]}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-small">
            <label className="flex items-center gap-2 text-ink-2">
              <input
                type="checkbox"
                checked={all}
                onChange={() => setTicked(all ? ticked.filter((t) => !got.people.some((p) => p.id === t.id)) : [...ticked, ...got.people.filter((p) => !isTicked(p))])}
                className="size-[max(1.3rem,20px)] cursor-pointer accent-[var(--color-brand)]"
              />
              {all ? "Untick these" : `Tick these ${got.people.length}`}
            </label>
            {ticked.length > 0 && <span className="text-ink-3">{ticked.length} ticked</span>}
            <span className="flex-1" />
            {working && (
              <button type="button" disabled={!ticked.length || busy} onClick={() => void addTicked()} className={btn + "bg-brand text-white hover:bg-brand-strong"}>
                Add {ticked.length || ""} to {working.title}
              </button>
            )}
            <button type="button" disabled={!ticked.length} onClick={() => save(ticked, q)} className={btn + "border border-border text-ink hover:bg-surface-2"}>
              Export {ticked.length || ""} ticked
            </button>
            <button type="button" disabled={busy} onClick={() => void exportAll()} className={btn + "border border-border text-ink hover:bg-surface-2"}>
              Export all {outcome ? got.total : total}
            </button>
          </div>
          {said && <p role="status" className="text-small text-ink-2">{said}</p>}
          <div ref={body}>
            {got.people.length === 0 ? (
              <p className="text-small text-ink-3">Nobody with that outcome.</p>
            ) : (
              <ul className="grid grid-cols-1 gap-3 @min-[560px]:grid-cols-2 @min-[860px]:grid-cols-3">
                {got.people.map((p) => (
                  <Card key={p.id} p={p} ticked={isTicked(p)} open={open === p.id} onTick={() => setTicked(isTicked(p) ? ticked.filter((t) => t.id !== p.id) : [...ticked, p])} onOpen={() => setOpen(open === p.id ? "" : p.id)} onCv={() => setCv(p)} />
                ))}
              </ul>
            )}
          </div>
          <Pager page={got.page} pages={got.pages} onPage={setPage} />
        </>
      )}
      {cv?.candidateId && <CvPreview name={cv.name ?? "CV"} title={[cv.title, cv.company].filter(Boolean).join(" · ")} src={live ? cvUrl({ candidate: cv.candidateId }) : undefined} onClose={() => setCv(undefined)} />}
    </div>
  );
}

function Card({ p, ticked, open, onTick, onOpen, onCv }: { p: HuntedPerson; ticked: boolean; open: boolean; onTick: () => void; onOpen: () => void; onCv: () => void }) {
  const first = p.lists[0];
  return (
    <li className={"flex min-w-0 flex-col gap-2 rounded-lg border p-[max(1rem,12px)] transition-colors " + (ticked ? "border-brand bg-brand-tint" : "border-transparent bg-canvas hover:border-border-strong")}>
      <div className="flex items-start gap-3">
        <span aria-hidden="true" className="flex size-[max(2.5rem,32px)] shrink-0 items-center justify-center rounded-full bg-brand-soft text-small font-medium text-brand">{initials(p.name)}</span>
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body font-medium text-ink" title={p.name}>{p.name ?? "Name not written"}</span>
          <span className="line-clamp-2 text-small text-ink-3">{[p.title, p.company].filter(Boolean).join(" · ") || "Title not on the old sheet"}</span>
        </span>
        <input type="checkbox" checked={ticked} onChange={onTick} aria-label={`Tick ${p.name ?? "this person"}`} className="mt-1 size-[max(1.15rem,16px)] shrink-0 cursor-pointer accent-[var(--color-brand)]" />
      </div>
      <p className="flex flex-wrap items-center gap-1.5">
        <span className={chipCls + OUTCOME[p.outcome].tone}>{OUTCOME[p.outcome].label}</span>
        {p.candidateId && <span className={chipCls + "bg-violet-soft text-violet"}>CV on file</span>}
      </p>
      {p.comment && <p className="line-clamp-2 text-small text-ink-2" title={p.comment}>“{p.comment}”</p>}
      {first && (
        <p className="truncate text-caption text-ink-3" title={p.lists.map(huntedOn).join("\n")}>
          Hunted for {huntedOn(first)}
          {p.lists.length > 1 && ` · +${p.lists.length - 1} more`}
        </p>
      )}
      <div className="mt-auto flex flex-wrap items-center gap-1.5 border-t border-border pt-2">
        {p.url ? (
          <a href={p.url} target="_blank" rel="noreferrer" className="rounded-full bg-surface px-3 py-1 text-caption font-medium text-info shadow-card hover:bg-info-soft">LinkedIn ↗</a>
        ) : (
          <span className="text-caption text-ink-3">No LinkedIn</span>
        )}
        {p.phone && <a href={`tel:${p.phone}`} className="rounded-full bg-surface px-3 py-1 text-caption text-ink shadow-card hover:bg-surface-2">{p.phone}</a>}
        {p.candidateId && (
          <button type="button" onClick={onCv} className="rounded-full bg-surface px-3 py-1 text-caption font-medium text-brand shadow-card hover:bg-brand-soft">CV</button>
        )}
        <button type="button" onClick={onOpen} aria-expanded={open} className="ml-auto rounded-full px-2.5 py-1 text-caption text-ink-2 hover:bg-surface-2 hover:text-ink">
          {open ? "Less" : "More"}
        </button>
      </div>
      {open && (
        <div className="flex flex-col gap-2 border-t border-border pt-2">
          <ul className="flex flex-col gap-0.5">
            {p.lists.map((l) => <li key={l.id} className="text-caption text-ink-2">{huntedOn(l)}</li>)}
          </ul>
          {p.details.length > 0 && (
            <dl className="grid grid-cols-[minmax(0,7rem)_minmax(0,1fr)] gap-x-3 gap-y-1">
              {p.details.map((d, i) => (
                <div key={i} className="contents">
                  <dt className="truncate text-caption text-ink-3" title={d.k}>{d.k}</dt>
                  <dd className="break-words text-caption text-ink">{d.v}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      )}
    </li>
  );
}

/** Ideas the desk wrote for this kind of position (Idea Hub), with "this helped". */
export function IdeasBox({ q }: { q: string }) {
  const { got, add, help } = useIdeas(q);
  const [text, setText] = useState("");
  const [said, setSaid] = useState("");
  const [writing, setWriting] = useState(false);
  const ideas = got?.ok ? got.ideas : [];
  return (
    <section className="flex flex-col gap-2 rounded-lg bg-sticky-yellow/50 p-[max(1rem,12px)]">
      <header className="flex items-center gap-2">
        <h3 className="flex-1 text-small font-medium text-ink">Ideas from the desk {ideas.length > 0 && <span className="text-ink-3">· {ideas.length}</span>}</h3>
        <button type="button" onClick={() => setWriting((w) => !w)} className="rounded-full px-3 py-1 text-caption font-medium text-brand hover:bg-surface">
          {writing ? "Cancel" : "+ Add an idea"}
        </button>
      </header>
      {!got ? (
        <span className="shimmer h-4 w-1/2 rounded-sm" />
      ) : !ideas.length && !writing ? (
        <p className="text-small text-ink-3">No ideas yet for this position. What worked for you?</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {ideas.map((i) => (
            <li key={i.id} className="flex items-start gap-3 rounded-md bg-surface px-3 py-2">
              <span className="min-w-0 flex-1">
                <span className="block break-words text-small text-ink">{i.text}</span>
                <span className="text-caption text-ink-3">{i.by} · {i.position}</span>
              </span>
              <button type="button" aria-pressed={i.mine} onClick={() => help(i.id)} title="This helped me" className={"shrink-0 rounded-full px-2.5 py-1 text-caption " + (i.mine ? "bg-brand-soft text-brand" : "text-ink-2 hover:bg-surface-2")}>
                Helped {i.helped || ""}
              </button>
            </li>
          ))}
        </ul>
      )}
      {writing && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            const no = await add(q, text);
            setSaid(no);
            if (!no) {
              setText("");
              setWriting(false);
            }
          }}
          className="flex flex-col gap-2"
        >
          <textarea value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} rows={2} autoFocus aria-label={`An idea for ${q}`} placeholder={`What worked when hunting a ${q}?`} className="rounded-md bg-surface px-3 py-2 text-small text-ink outline-none ring-1 ring-border focus-visible:ring-2 focus-visible:ring-brand/30" />
          <span className="flex items-center gap-2">
            {said && <span role="alert" className="text-caption text-warn">{said}</span>}
            <button type="submit" disabled={text.trim().length < 5} className={btn + "ml-auto bg-brand text-white hover:bg-brand-strong"}>Save idea</button>
          </span>
        </form>
      )}
    </section>
  );
}

