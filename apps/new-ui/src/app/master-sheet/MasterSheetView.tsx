"use client";

import { useEffect, useRef, useState } from "react";
import AuraBarGlow from "../AuraBarGlow";
import MicButton from "../MicButton";
import { useSwap, useTabGlide } from "@/lib/gsap";
import { Answer, Examples, Insights, ListCard, Tiles } from "./Answers";
import ListView from "./ListView";
import { readAsk, type Ask } from "./ask";
import { lists, Orb, panel, pill, RowsSkeleton, TilesSkeleton } from "./bits";
import { useOverview, useShelf, type Shelf } from "./data";
import type { PastList } from "./types";

// Master Sheet (3 Dec 2026, owner): the desk's data warehouse, worked by talking to it.
// One tab with three places - Chat, Saved, Insights. The AURA light sits behind the
// typing bar only, as on Database. Links and phone numbers stay in the backend.

const TABS = ["Chat", "Saved", "Insights"] as const;
type Tab = (typeof TABS)[number];
type Turn = { id: number; text: string; ask: Ask };

// One column for the switch, everything shown and the typing bar, so their edges line up.
// Scroll bars are hidden: a visible one pushed the talk out of line with the rest.
const SIDE = "px-[max(1.5rem,12px)]";
const COL = "mx-auto w-full max-w-[70rem]";
const SCROLL = "min-h-0 flex-1 overflow-y-auto [scrollbar-width:none] " + SIDE;

export default function MasterSheetView() {
  const [tab, setTab] = useState<Tab>("Chat");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [list, setList] = useState<PastList>();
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
      <div className={SIDE + " pt-[max(1.25rem,10px)] max-md:pt-12"}>
        {/* The switch sits under the board's own tab, in the middle. */}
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
          <div className={SIDE + " flex min-h-0 flex-1 flex-col pt-2"}>
            <div className={COL + " flex min-h-0 flex-1 flex-col"}>
              <ListView key={list.id} list={list} shelf={shelf} onBack={() => setList(undefined)} />
            </div>
          </div>
        )}
        {!list && tab === "Insights" && <div className={SCROLL + " py-3"}><div className={COL}><Insights onAsk={say} /></div></div>}
        {!list && tab === "Saved" && <div className={SCROLL + " py-3"}><div className={COL}><SavedShelf shelf={shelf} onOpen={setList} onAsk={say} /></div></div>}
        {/* The talk stays mounted while a list or another tab is open, so its pages and filters are kept. */}
        {inChat && turns.length > 0 && <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1 z-10 h-4 bg-linear-to-b from-surface to-transparent" />}
        <div ref={talk} className={SCROLL + " pb-3 pt-4 short:pt-2 " + (inChat ? "" : "hidden")}>
          <div className={COL + " h-full"}>
            {turns.length === 0 ? (
              <Welcome onAsk={say} />
            ) : (
              <ol className="flex flex-col gap-5 pb-1">
                {turns.map((t) => (
                  <li key={t.id} data-turn className="flex flex-col gap-3">
                    <p className="max-w-[80%] self-end break-words rounded-lg rounded-br-xs bg-surface-2 px-[max(1.25rem,14px)] py-[max(0.75rem,9px)] text-body text-ink">{t.text}</p>
                    <Answer ask={t.ask} text={t.text} shelf={shelf} onOpen={setList} onAsk={say} />
                  </li>
                ))}
              </ol>
            )}
          </div>
        </div>
      </div>

      {!list && <Composer onSend={say} />}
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

function Welcome({ onAsk }: { onAsk: (text: string) => void }) {
  const got = useOverview();
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-4 py-2 short:gap-2 short:py-0">
      <div className="flex flex-col items-center gap-2 text-center short:gap-1">
        <Orb busy={!got} />
        <h1 className="text-h2 text-ink">Ask the Master Sheet</h1>
        <p className="max-w-[40rem] text-small text-ink-2">Every old headhunting list in one place. See who we already approached before you start a new search.</p>
      </div>
      {!got ? <TilesSkeleton /> : got.ok ? <Tiles items={[["PEOPLE", got.people], ["OLD LISTS", got.lists], ["CLIENTS", got.clients], ["POSITIONS", got.positions]]} /> : <p role="alert" className="text-small text-warn">{got.message}</p>}
      <Examples onAsk={onAsk} />
      {got?.ok && got.topPositions.length > 0 && (
        <p className="flex flex-wrap items-center justify-center gap-1.5">
          <span className="text-caption text-ink-3">Worked most:</span>
          {got.topPositions.slice(0, 4).map((r) => (
            <button key={r.name} type="button" onClick={() => onAsk(r.name)} className="rounded-full bg-surface-2 px-3 py-1 text-caption text-ink-2 hover:bg-surface-3">{r.name} · {lists(r.lists)}</button>
          ))}
        </p>
      )}
    </div>
  );
}

function SavedShelf({ shelf, onOpen, onAsk }: { shelf: Shelf; onOpen: (l: PastList) => void; onAsk: (text: string) => void }) {
  const got = shelf.shelf;
  if (!got) return <RowsSkeleton />;
  if (!got.ok) return <p role="alert" className="text-small text-warn">{got.message}</p>;
  if (!got.saved.length)
    return (
      <div className={panel + " mx-auto mt-6 flex max-w-[32rem] flex-col items-center gap-1 p-6 text-center"}>
        <p className="text-body font-medium text-ink">Nothing saved yet</p>
        <p className="text-small text-ink-3">Press ☆ Save on a list or an answer and it waits here, only for you.</p>
      </div>
    );
  return (
    <ul className="grid grid-cols-2 gap-2 max-md:grid-cols-1">
      {got.saved.map((s) => (
        <li key={s.id} className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 flex-1">
            {s.list ? (
              <ListCard list={s.list} onOpen={onOpen} />
            ) : (
              <button type="button" data-lift disabled={!s.ask} onClick={() => s.ask && onAsk(s.ask)} className="flex w-full items-center gap-3 rounded-md border border-border bg-surface px-4 py-3 text-left">
                <Orb />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-small font-medium text-ink">{s.label}</span>
                  <span className="block text-caption text-ink-3">{s.ask ? "Saved question · ask it again" : "This list is no longer here"}</span>
                </span>
              </button>
            )}
          </span>
          <button type="button" aria-label={`Remove ${s.label}`} onClick={() => void shelf.toggle({ label: s.label, listId: s.list?.id, ask: s.ask })} className={pill}>✕</button>
        </li>
      ))}
    </ul>
  );
}
