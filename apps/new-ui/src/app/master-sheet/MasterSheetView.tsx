"use client";

import { useEffect, useRef, useState } from "react";
import AuraBarGlow from "../AuraBarGlow";
import MicButton from "../MicButton";
import { useSwap, useTabGlide } from "@/lib/gsap";
import { Answer, Examples, Insights, ListRow, Tiles } from "./Answers";
import ListView from "./ListView";
import { readAsk, type Ask } from "./ask";
import { Orb, pill, rows, RowsSkeleton } from "./bits";
import { useMyOpenings, useOverview, useShelf, type Shelf } from "./data";
import type { MyOpening, PastList } from "./types";

// Master Sheet (3 Dec 2026, owner): the desk's data warehouse, worked by talking to it.
// One tab with three places - Chat, Saved, Insights. The AURA light sits behind the
// typing bar only, as on Database. Links and phone numbers stay in the backend.

const TABS = ["Chat", "Saved", "Insights"] as const;
type Tab = (typeof TABS)[number];
type Turn = { id: number; text: string; ask: Ask };

// One column for the switch, everything shown and the typing bar, so their edges line up.
// Scroll bars are hidden: a visible one pushed the talk out of line with the rest.
const SIDE = "px-[max(1.5rem,12px)]";
const COL = "mx-auto w-full max-w-[56rem]";
const SCROLL = "min-h-0 flex-1 overflow-y-auto [scrollbar-width:none] " + SIDE;
// Saved and Insights start a little way under the switch, not against it.
const UNDER = "pt-7 pb-3 short:pt-5";
// Insights is a dashboard like TA Track: the whole board, and no typing bar over it.
const BOARD = "min-h-0 flex-1 overflow-y-auto px-[max(1.25rem,10px)]";

export default function MasterSheetView() {
  const [tab, setTab] = useState<Tab>("Chat");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [list, setList] = useState<PastList>();
  // The opening I am working on today: its title is asked, and people are taken for it.
  const [working, setWorking] = useState<MyOpening>();
  const shelf = useShelf();
  const count = useRef(0);
  const row = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const talk = useRef<HTMLDivElement>(null);
  useTabGlide(row, tab);
  useSwap(body, list?.id ?? tab);

  const say = (text: string) => {
    if (!text.trim()) return;
    const ask = readAsk(text);
    setList(undefined);
    if (ask.kind === "saved") return setTab("Saved");
    if (ask.kind === "insights") return setTab("Insights");
    setTab("Chat");
    const turn = { id: ++count.current, text: text.trim(), ask };
    setTurns((all) => [...all.slice(-11), turn]);
  };

  // A new question goes to the top of the talk, so its answer is read from the start.
  const newest = turns.at(-1)?.id;
  useEffect(() => {
    const box = talk.current;
    const el = box?.querySelector<HTMLElement>("[data-turn]:last-of-type");
    if (box && el) box.scrollTo({ top: box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top - 16, behavior: "smooth" });
  }, [newest]);

  const inChat = !list && tab === "Chat";
  return (
    <div className="relative isolate flex min-h-0 w-full flex-1 flex-col overflow-clip">
      <div className={SIDE + " pt-[max(2.75rem,26px)] max-md:pt-14"}>
        {/* The switch sits clearly under the board's own tab, in the middle. */}
        <div className={COL + " grid grid-cols-[1fr_auto_1fr] items-center gap-2"}>
          <p role="alert" className="min-w-0 truncate text-caption text-warn">{shelf.said}</p>
          <div ref={row} role="tablist" aria-label="Master Sheet" className="relative flex rounded-full bg-surface-2 p-1">
            <span data-tab-glide aria-hidden="true" className="pointer-events-none absolute left-0 top-0 rounded-full bg-surface opacity-0 shadow-card" />
            {TABS.map((t) => (
              <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => { setTab(t); setList(undefined); }} className={"relative rounded-full px-4 py-1.5 text-small max-md:px-3 " + (tab === t ? "font-medium text-ink" : "text-ink-2")}>
                {t}
                {t === "Saved" && shelf.shelf?.ok && shelf.shelf.saved.length > 0 && <span className="pl-1.5 text-caption text-brand">{shelf.shelf.saved.length}</span>}
              </button>
            ))}
          </div>
          {inChat && turns.length > 0 ? (
            <button type="button" onClick={() => setTurns([])} className={pill + " justify-self-end"}>
              + New<span className="max-md:hidden"> chat</span>
            </button>
          ) : (
            <span />
          )}
        </div>
      </div>

      <div ref={body} className="relative flex min-h-0 flex-1 flex-col pt-1">
        {list && (
          <div className={SIDE + " flex min-h-0 flex-1 flex-col pt-4"}>
            <div className="mx-auto flex min-h-0 w-full max-w-[max(78rem,1100px)] flex-1 flex-col">
              <ListView key={list.id} list={list} shelf={shelf} working={working} onWorking={setWorking} onBack={() => setList(undefined)} />
            </div>
          </div>
        )}
        {!list && tab === "Insights" && <div className={BOARD + " " + UNDER}><Insights onAsk={say} /></div>}
        {!list && tab === "Saved" && <div className={SCROLL + " " + UNDER}><div className={COL}><SavedShelf shelf={shelf} onOpen={setList} /></div></div>}
        {/* The talk stays mounted while a list or another tab is open, so its pages and filters are kept. */}
        {inChat && turns.length > 0 && <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1 z-10 h-4 bg-linear-to-b from-surface to-transparent" />}
        <div ref={talk} className={SCROLL + " pb-3 pt-4 short:pt-2 " + (inChat ? "" : "hidden")}>
          <div className={COL + " h-full"}>
            {turns.length === 0 ? (
              <Welcome onAsk={say} onPick={(o) => { setWorking(o); say(o.title); }} />
            ) : (
              <ol className="flex flex-col gap-5 pb-1">
                {turns.map((t) => (
                  <li key={t.id} data-turn className="flex flex-col gap-3">
                    <p className="max-w-[80%] self-end break-words rounded-lg rounded-br-xs bg-surface-2 px-[max(1.25rem,14px)] py-[max(0.75rem,9px)] text-body text-ink">{t.text}</p>
                    <Answer ask={t.ask} onOpen={setList} onAsk={say} />
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </div>

      {!list && tab === "Chat" && working && (
        <div className={SIDE}>
          <p className={COL + " flex items-center gap-2 pb-2 text-small text-ink-2"}>
            Working on <span className="truncate font-medium text-ink">{working.title}</span>
            <span className="truncate text-ink-3">{working.client}</span>
            <button type="button" onClick={() => setWorking(undefined)} aria-label="Stop working on this opening" className="rounded-full px-2 text-ink-3 hover:bg-surface-2 hover:text-ink">✕</button>
          </p>
        </div>
      )}
      {!list && tab !== "Insights" && <Composer onSend={say} />}
    </div>
  );
}

function Composer({ onSend }: { onSend: (text: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <div className={"relative isolate pb-[max(2.4rem,14px)] " + SIDE}>
      <AuraBarGlow className="bottom-[max(1.2rem,8px)]" />
      <form
        onSubmit={(e) => { e.preventDefault(); onSend(value); setValue(""); }}
        className={COL + " flex items-center gap-2 rounded-xl bg-surface p-2.5 shadow-float ring-1 ring-border/60 focus-within:ring-2 focus-within:ring-brand/30"}
      >
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={200}
          aria-label="Ask the Master Sheet"
          placeholder="Position, “people at …”, name…"
          className="min-w-0 flex-1 bg-transparent px-3 py-2 text-body text-ink outline-none placeholder:text-ink-3"
        />
        <MicButton value={value} onChange={setValue} max={200} />
        <button type="submit" disabled={!value.trim()} aria-label="Send" className="flex size-[max(2.75rem,36px)] shrink-0 items-center justify-center rounded-full bg-brand text-white hover:bg-brand-strong disabled:opacity-40">↑</button>
      </form>
    </div>
  );
}

function Welcome({ onAsk, onPick }: { onAsk: (text: string) => void; onPick: (o: MyOpening) => void }) {
  const got = useOverview();
  const mine = useMyOpenings();
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-4 text-center">
      <Orb busy={!got} />
      <span className="flex flex-col gap-1">
        <h1 className="text-h2 text-ink">Which position are you working on?</h1>
        <p className="text-small text-ink-3">See who was headhunted for it before, and what happened.</p>
      </span>
      {!mine ? (
        <span role="status" aria-label="Reading your openings" className="shimmer h-9 w-80 rounded-full" />
      ) : mine.length > 0 ? (
        <p className="flex max-w-full flex-wrap justify-center gap-2">
          {mine.slice(0, 6).map((o) => (
            <button key={o.id} type="button" onClick={() => onPick(o)} className="max-w-full truncate rounded-full bg-brand-soft px-4 py-2 text-small text-brand hover:bg-brand hover:text-white">
              {o.title} <span className="opacity-70">· {o.client}</span>
            </button>
          ))}
        </p>
      ) : null}
      <span className="flex items-center gap-2 text-caption text-ink-3">or try <Examples onAsk={onAsk} /></span>
      <div className="w-full pt-3">
        {!got ? <span role="status" aria-label="Counting" className="shimmer block h-16 w-full rounded-lg" /> : got.ok ? <Tiles got={got} /> : <p className="text-small text-warn">{got.message}</p>}
      </div>
    </div>
  );
}

function SavedShelf({ shelf, onOpen }: { shelf: Shelf; onOpen: (l: PastList) => void }) {
  const got = shelf.shelf;
  if (!got) return <RowsSkeleton />;
  if (!got.ok) return <p role="alert" className="text-small text-warn">{got.message}</p>;
  const kept = got.saved.filter((s) => s.list);
  if (!kept.length) return <p className="pt-6 text-center text-small text-ink-3">Nothing saved yet. Open a list and press ☆ Save.</p>;
  return (
    <ul className={rows}>
      {kept.map((s) => (
        <li key={s.id} className="flex items-center pr-2">
          <span className="min-w-0 flex-1"><ListRow list={s.list!} onOpen={onOpen} /></span>
          <button type="button" aria-label={`Remove ${s.label}`} onClick={() => void shelf.toggle({ label: s.label, listId: s.list!.id, ask: s.ask })} className="rounded-full px-2.5 py-1 text-small text-ink-3 hover:bg-surface-2 hover:text-ink">✕</button>
        </li>
      ))}
    </ul>
  );
}
