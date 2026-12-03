"use client";
// The warehouse's numbers, opened in place (3 Dec 2026, owner): lists with their client,
// the clients (each opens to its lists), and the people, a page at a time with "Load more".
import dynamic from "next/dynamic";
import { useRef, useState } from "react";
import { cvUrl, useLive } from "@/lib/backend";
import { useSwap } from "@/lib/gsap";
import { lists as listsWord, people as peopleWord, rows, RowsSkeleton } from "./bits";
import { useBrowse } from "./data";
import { Card } from "./People";
import type { BrowseKind, HuntedPerson, PastList } from "./types";

const CvPreview = dynamic(() => import("../openings/[id]/CvPreview"), { ssr: false });
const STEP = 24;

export type Opened = { kind: BrowseKind; check?: boolean };

export function BrowsePanel({ open, onOpenList }: { open: Opened; onOpenList: (l: PastList) => void }) {
  const box = useRef<HTMLDivElement>(null);
  useSwap(box, `${open.kind}-${open.check}`);
  return (
    <div ref={box} className="w-full text-left">
      <Browse key={`${open.kind}-${open.check}`} kind={open.kind} check={open.check} onOpenList={onOpenList} />
    </div>
  );
}

function Browse({ kind, client, check, onOpenList }: { kind: BrowseKind; client?: string; check?: boolean; onOpenList: (l: PastList) => void }) {
  const live = useLive();
  const [take, setTake] = useState(STEP);
  const [openClient, setOpenClient] = useState("");
  const [ticked, setTicked] = useState<string[]>([]);
  const [cv, setCv] = useState<HuntedPerson>();
  const got = useBrowse(kind, take, client, check);
  if (!got) return <RowsSkeleton />;
  if (!got.ok) return <p role="alert" className="text-small text-warn">{got.message}</p>;
  const shown = got.kind === "lists" ? got.lists.length : got.kind === "clients" ? got.clients.length : got.people.length;
  const more = got.kind === "people" ? shown === take : shown < got.total;
  const word = got.kind === "lists" ? listsWord(got.total) : got.kind === "clients" ? `${got.total} clients` : peopleWord(got.total);
  return (
    <div className="flex flex-col gap-2">
      {!client && <p className="text-small text-ink-2">Showing {shown.toLocaleString("en-GB")} of {word}</p>}
      {got.kind === "lists" && (
        <ul className={rows}>
          {got.lists.map((l) => (
            <li key={l.id}>
              <button type="button" onClick={() => onOpenList(l)} className="flex w-full items-center gap-4 px-4 py-2.5 text-left hover:bg-canvas">
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-small font-medium text-ink">{l.position}</span>
                  <span className="block truncate text-caption text-ink-3">{[l.client ?? "Client not written", l.year, peopleWord(l.people)].filter(Boolean).join(" · ")}</span>
                </span>
                {l.check && <span className="rounded-full bg-warn-soft px-2 py-0.5 text-caption text-warn">Check</span>}
                <span aria-hidden="true" className="text-ink-3">›</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {got.kind === "clients" && (
        <ul className={rows}>
          {got.clients.map((c) => (
            <li key={c.name}>
              <button type="button" aria-expanded={openClient === c.name} onClick={() => setOpenClient(openClient === c.name ? "" : c.name)} className="flex w-full items-center gap-4 px-4 py-2.5 text-left hover:bg-canvas">
                <span className="min-w-0 flex-1 truncate text-small font-medium text-ink">{c.name}</span>
                <span className="shrink-0 text-caption text-ink-3">{listsWord(c.lists)} · {peopleWord(c.people)}</span>
                <span aria-hidden="true" className={"text-ink-3 transition-transform " + (openClient === c.name ? "rotate-90" : "")}>›</span>
              </button>
              {openClient === c.name && (
                <div className="border-t border-border bg-canvas px-4 py-3">
                  <Browse kind="lists" client={c.name} onOpenList={onOpenList} />
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      {got.kind === "people" && (
        <div className="@container">
          <ul className="grid grid-cols-1 gap-3 @min-[560px]:grid-cols-2 @min-[860px]:grid-cols-3">
            {got.people.map((p) => (
              <Card key={p.id} p={p} ticked={ticked.includes(p.id)} onTick={() => setTicked(ticked.includes(p.id) ? ticked.filter((t) => t !== p.id) : [...ticked, p.id])} onCv={() => setCv(p)} />
            ))}
          </ul>
        </div>
      )}
      {more && (
        <button type="button" onClick={() => setTake(take + STEP)} className="self-center rounded-full border border-border bg-surface px-5 py-2 text-small font-medium text-ink hover:bg-surface-2">
          Load {STEP} more
        </button>
      )}
      {cv?.candidateId && <CvPreview name={cv.name ?? "CV"} title={[cv.title, cv.company].filter(Boolean).join(" · ")} src={live ? cvUrl({ candidate: cv.candidateId }) : undefined} onClose={() => setCv(undefined)} />}
    </div>
  );
}
