"use client";

import { useEffect, useRef, useState } from "react";
import AuraBarGlow from "../AuraBarGlow";
import MicButton from "../MicButton";
import { gsap, useGSAP, useSwap } from "@/lib/gsap";
import { Answer, Examples, Insights, Tiles } from "./Answers";
import { IdeasBox } from "./People";
import ListView from "./ListView";
import { readAsk, readTurn, type Ask } from "./ask";
import { door, useDoorAction, useLive } from "@/lib/backend";
import { Orb, RowsSkeleton } from "./bits";
import { useChats, useMyOpenings, useOverview, useShelf, type Chat, type Turn } from "./data";
import type { MyOpening, PastList } from "./types";

// Master Sheet (3 Dec 2026, owner): the desk's data warehouse, worked by talking to it -
// laid out like the Database chat ("we already follow one UI"): the chats on the left with
// New search, the saved lists and Insights in the same column, the talk on the right with
// the typing bar. Links and phone numbers stay in the backend until a person is taken.

type Place = { kind: "chat" } | { kind: "insights" } | { kind: "list"; list: PastList };
/** People = past headhunting; Ideas = the Idea Hub. Like Database Candidates | Referees: each keeps its own chats. */
type Mode = "people" | "ideas";
const modeOf = (id: string): Mode => (id.startsWith("m_i_") ? "ideas" : "people");

const titleOf = (text: string) => (text.length > 40 ? text.slice(0, 40).trimEnd() + "…" : text);
const dayStart = () => new Date().setHours(0, 0, 0, 0);
/** Times for new chats and turns, read only when something is said (never while drawing). */
const stamp = () => Date.now();

/** What each turn shows: what AURA's AI read it as, else the plain rules with the turn before. */
const asksOf = (turns: Turn[]) => turns.reduce<Ask[]>((out, t) => [...out, t.ask ?? readTurn(t.text, out.at(-1))], []);
type Read = { ok: true; ask: Ask; reply: string } | { ok: false; message: string };

export default function MasterSheetView() {
  const { chats, put, load, drop } = useChats();
  const [openId, setOpenId] = useState("");
  const [mode, setMode] = useState<Mode>("people");
  const [place, setPlace] = useState<Place>({ kind: "chat" });
  const [showSide, setShowSide] = useState(false);
  const shelf = useShelf();
  const talk = useRef<HTMLDivElement>(null);
  const main = useRef<HTMLDivElement>(null);
  useSwap(main, place.kind === "list" ? place.list.id : place.kind + openId);

  const live = useLive();
  const readWithAi = useDoorAction(door.masterAsk);
  // The chats as they are now: an AI answer lands seconds later, after more may have been said.
  const latest = useRef(chats);
  useEffect(() => {
    latest.current = chats;
  }, [chats]);
  const chat = chats.find((c) => c.id === openId);
  const change = (id: string, fn: (c: Chat) => Chat) => {
    const c = latest.current.find((x) => x.id === id) ?? chats.find((x) => x.id === id);
    if (c) put(fn(c));
  };

  /** AURA reads the message with the whole chat (3 Dec, owner: "they need to get all from the
   *  chat... filter the previous results through the whole chat"). */
  const readTurnWithAi = async (chatId: string, turnId: number, text: string, before: Turn[]) => {
    const asks = asksOf(before);
    let got: Read;
    try {
      got = (await readWithAi({ text, history: before.map((t, i) => ({ said: t.text, state: JSON.stringify(asks[i]) })) })) as Read;
    } catch {
      got = { ok: false, message: "" };
    }
    change(chatId, (c) => ({ ...c, turns: c.turns.map((t) => (t.id === turnId ? { ...t, reading: false, ...(got.ok ? { ask: got.ask, reply: got.reply } : {}) } : t)) }));
  };

  const say = (raw: string, working?: MyOpening) => {
    const text = raw.trim();
    if (!text) return;
    // Signed in, AURA's AI reads every people message; the plain rules are only the fallback.
    const ai = live && mode === "people";
    const ask = readAsk(text);
    if (!ai && mode === "people" && ask.kind === "insights") return setPlace({ kind: "insights" });
    if (mode === "people" && ask.kind === "saved") return setShowSide(true);
    setPlace({ kind: "chat" });
    const now = stamp();
    const turn: Turn = { id: now, text, reading: ai };
    const before = chat?.turns.slice(-11) ?? [];
    const id = chat?.id ?? (mode === "ideas" ? `m_i_${now}` : `m_${now}`);
    if (chat) change(chat.id, (c) => ({ ...c, at: now, working: working ?? c.working, turns: [...c.turns.slice(-11), turn] }));
    else {
      put({ id, title: titleOf(working ? `${working.title} · ${working.client}` : text), at: now, turns: [turn], working });
      setOpenId(id);
    }
    if (ai) void readTurnWithAi(id, now, text, before);
  };
  const newSearch = () => {
    setOpenId("");
    setPlace({ kind: "chat" });
    setShowSide(false);
  };

  // A new question goes to the top of the talk, so its answer is read from the start.
  const newest = chat?.turns.at(-1)?.id;
  useEffect(() => {
    const box = talk.current;
    const el = box?.querySelector<HTMLElement>("[data-turn]:last-of-type");
    if (box && el) box.scrollTo({ top: box.scrollTop + el.getBoundingClientRect().top - box.getBoundingClientRect().top - 24, behavior: "smooth" });
  }, [newest]);

  // Each line is read with the search before it: "only interested" narrows, it does not restart.
  const asks = asksOf(chat?.turns ?? []);
  const today = dayStart();
  const mine = chats.filter((c) => modeOf(c.id) === mode);
  const groups = [
    ["Today", mine.filter((c) => c.at >= today)],
    ["Earlier", mine.filter((c) => c.at < today)],
  ] as const;
  const saved = shelf.shelf?.ok ? shelf.shelf.saved.filter((s) => s.list) : [];

  return (
    <div className="relative flex min-h-0 w-full flex-1 max-md:flex-col">
      {/* The left column, as on Database: New search, Insights, saved lists, the chats. */}
      <aside className="flex w-[23.4%] min-w-[max(15rem,200px)] shrink-0 flex-col gap-[max(0.6rem,6px)] border-r border-border px-[max(1.75rem,14px)] pb-6 pt-[max(2.25rem,20px)] max-md:w-auto max-md:border-b max-md:border-r-0 max-md:pb-3 max-md:pt-4">
        <div className="flex items-center gap-3">
          <button type="button" onClick={newSearch} className="flex h-[max(3.1rem,40px)] min-w-0 items-center gap-2 whitespace-nowrap rounded-full bg-brand px-[max(1rem,12px)] text-body font-medium text-white hover:bg-brand-strong">
            <PlusIcon />
            New search
          </button>
          <ModeSwitch mode={mode} onPick={(m) => { setMode(m); newSearch(); }} />
          <button type="button" onClick={() => setShowSide((v) => !v)} aria-expanded={showSide} className="ml-auto text-small text-brand md:hidden">
            {showSide ? "Hide" : "Chats"}
          </button>
        </div>
        <nav aria-label="Master Sheet" className={"mt-[max(1.2rem,10px)] flex min-h-0 flex-col gap-1 overflow-y-auto [scrollbar-width:none] " + (showSide ? "" : "max-md:hidden")}>
          {mode === "people" && (<>
          <SideItem on={place.kind === "insights"} onClick={() => { setPlace({ kind: "insights" }); setShowSide(false); }} icon={<ChartIcon />}>
            Insights
          </SideItem>

          <Heading>Saved lists</Heading>
          {!shelf.shelf ? (
            <span className="shimmer mx-[max(0.9rem,10px)] h-4 rounded-sm" />
          ) : saved.length ? (
            saved.map((s) => (
              <SideItem
                key={s.id}
                on={place.kind === "list" && place.list.id === s.list!.id}
                onClick={() => { setPlace({ kind: "list", list: s.list! }); setShowSide(false); }}
                onRemove={() => void shelf.toggle({ label: s.label, listId: s.list!.id, ask: s.ask })}
                sub={[s.list!.client, s.list!.year].filter(Boolean).join(" · ")}
              >
                {s.list!.position}
              </SideItem>
            ))
          ) : (
            <p className="px-[max(0.9rem,10px)] text-small text-ink-3">Open a list and press ☆ Save.</p>
          )}
          {shelf.said && <p role="alert" className="px-[max(0.9rem,10px)] text-caption text-warn">{shelf.said}</p>}

          </>)}

          {!mine.length && <p className="mt-3 px-[max(0.9rem,10px)] text-small text-ink-3">{mode === "ideas" ? "No idea searches yet." : "No searches yet."}</p>}
          {groups.filter(([, list]) => list.length).map(([name, list]) => (
            <div key={name} className="flex flex-col gap-1">
              <Heading>{name}</Heading>
              {list.map((c) => (
                <ChatItem
                  key={c.id}
                  title={c.title}
                  on={place.kind === "chat" && c.id === openId}
                  onOpen={() => { setOpenId(c.id); void load(c.id); setPlace({ kind: "chat" }); setShowSide(false); }}
                  onRename={(t) => change(c.id, (x) => ({ ...x, title: t }))}
                  onDelete={() => { drop(c.id); if (c.id === openId) setOpenId(""); }}
                />
              ))}
            </div>
          ))}
        </nav>
      </aside>

      {/* The right side: the talk, an open list, or Insights. */}
      <section ref={main} className="relative flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
        {place.kind === "list" ? (
          <div className="flex min-h-0 flex-1 flex-col px-[max(1.5rem,12px)] pt-[max(2.25rem,20px)]">
            <ListView key={place.list.id} list={place.list} shelf={shelf} working={chat?.working} onWorking={(o) => chat && change(chat.id, (c) => ({ ...c, working: o }))} onBack={() => setPlace({ kind: "chat" })} />
          </div>
        ) : place.kind === "insights" ? (
          <div className="min-h-0 flex-1 overflow-y-auto px-[max(1.5rem,12px)] pb-6 pt-[max(2.25rem,20px)]">
            <Insights onAsk={(t) => say(t)} onOpenList={(list) => setPlace({ kind: "list", list })} />
          </div>
        ) : (
          <>
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 z-10 h-[max(3rem,24px)] bg-linear-to-b from-surface to-transparent" />
            <div ref={talk} className="min-h-0 flex-1 overflow-y-auto px-[max(1.5rem,12px)] pb-6 pt-[max(2.25rem,20px)] [scrollbar-width:none]">
              <div className="mx-auto flex h-full w-full max-w-[max(70rem,900px)] flex-col gap-[max(2.1rem,18px)]">
                {chat && !chat.loaded && !chat.turns.length ? (
                  <RowsSkeleton />
                ) : !chat ? (
                  <Welcome mode={mode} onAsk={(t) => say(t)} onPick={(o) => say(o.title, o)} onOpenList={(list) => setPlace({ kind: "list", list })} />
                ) : (
                  chat.turns.map((t, i, all) => (
                    <div key={t.id} data-turn className="flex flex-col gap-3">
                      <p className="max-w-[80%] self-end break-words rounded-lg rounded-br-xs bg-surface-2 px-[max(1.25rem,14px)] py-[max(0.75rem,9px)] text-body text-ink">{t.text}</p>
                      {modeOf(chat.id) === "ideas" ? (
                        <IdeasBox q={/^(all|ideas?|all ideas|newest)$/i.test(t.text) ? "" : t.text} />
                      ) : (
                        t.reading ? (
                          <div className="flex items-start gap-3">
                            <Orb busy />
                            <p role="status" className="pt-0.5 text-body text-ink-2">Reading…</p>
                          </div>
                        ) : (
                          <Answer ask={asks[i]} reply={t.reply} folded={asks.slice(i + 1, all.length).some((a) => a.kind !== "chat")} working={chat.working} onOpen={(list) => setPlace({ kind: "list", list })} onAsk={(x) => say(x)} />
                        )
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
            {chat?.working && (
              <p className="mx-auto flex w-full max-w-[56rem] items-center gap-2 px-[max(1.5rem,12px)] pb-2 text-small text-ink-2">
                Working on <span className="truncate font-medium text-ink">{chat.working.title}</span>
                <span className="truncate text-ink-3">{chat.working.client}</span>
                <button type="button" onClick={() => change(chat.id, (c) => ({ ...c, working: undefined }))} aria-label="Stop working on this opening" className="rounded-full px-2 text-ink-3 hover:bg-surface-2 hover:text-ink">✕</button>
              </p>
            )}
            <Composer mode={mode} onSend={(t) => say(t)} />
          </>
        )}
      </section>
    </div>
  );
}

function Heading({ children }: { children: string }) {
  return <p className="mb-1 mt-4 px-[max(0.9rem,10px)] text-[max(0.8125rem,11.5px)] font-medium uppercase tracking-wide text-ink-3">{children}</p>;
}

/** A row in the left column (Insights, a saved list), in the chats' own look. */
function SideItem({ on, onClick, onRemove, icon, sub, children }: { on: boolean; onClick: () => void; onRemove?: () => void; icon?: React.ReactNode; sub?: string; children: string }) {
  return (
    <div className={"group flex items-center rounded-md transition-colors " + (on ? "bg-surface-2" : "hover:bg-surface-2/60")}>
      <button type="button" onClick={onClick} aria-current={on ? "true" : undefined} title={children} className={"flex min-w-0 flex-1 items-center gap-2 px-[max(0.9rem,10px)] py-[max(0.6rem,7px)] text-left " + (on ? "text-ink" : "text-ink-2 group-hover:text-ink")}>
        {icon}
        <span className="min-w-0 flex-1">
          <span className="block truncate text-body">{children}</span>
          {sub && <span className="block truncate text-caption text-ink-3">{sub}</span>}
        </span>
      </button>
      {onRemove && (
        <button type="button" onClick={onRemove} aria-label={`Remove ${children} from saved`} title="Remove from saved" className="mr-1.5 shrink-0 rounded-full p-1.5 text-ink-3 opacity-0 hover:bg-surface hover:text-ink focus-visible:opacity-100 group-hover:opacity-100 max-md:opacity-100">
          <XIcon />
        </button>
      )}
    </div>
  );
}

/** One chat: a click opens it; double-click or the pencil renames it (Enter keeps,
 *  Escape undoes); delete asks for a second press. As on Database. */
function ChatItem({ title, on, onOpen, onRename, onDelete }: { title: string; on: boolean; onOpen: () => void; onRename: (t: string) => void; onDelete: () => void }) {
  const [editing, setEditing] = useState(false);
  const [sure, setSure] = useState(false);
  const [draft, setDraft] = useState(title);
  const keep = () => {
    setEditing(false);
    const t = draft.trim();
    if (t && t !== title) onRename(t.slice(0, 80));
  };
  if (editing)
    return (
      <input
        autoFocus
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onFocus={(e) => e.currentTarget.select()}
        onBlur={keep}
        onKeyDown={(e) => {
          if (e.key === "Enter") keep();
          if (e.key === "Escape") setEditing(false);
        }}
        maxLength={80}
        aria-label="Chat name"
        className="rounded-md bg-surface px-[max(0.9rem,10px)] py-[max(0.7rem,8px)] text-body text-ink outline-none ring-2 ring-brand/30"
      />
    );
  const rename = () => {
    setDraft(title);
    setEditing(true);
  };
  return (
    <div className={"group flex items-center rounded-md transition-colors " + (on ? "bg-surface-2" : "hover:bg-surface-2/60")}>
      <button type="button" onClick={onOpen} onDoubleClick={rename} aria-current={on ? "true" : undefined} title={title} className={"min-w-0 flex-1 truncate px-[max(0.9rem,10px)] py-[max(0.7rem,8px)] text-left text-body " + (on ? "text-ink" : "text-ink-2 group-hover:text-ink")}>
        {title}
      </button>
      <button type="button" onClick={rename} aria-label={`Rename "${title}"`} title="Rename" className="mr-1 shrink-0 rounded-full p-1.5 text-ink-3 opacity-0 hover:bg-surface hover:text-ink focus-visible:opacity-100 group-hover:opacity-100 max-md:opacity-100">
        <PencilIcon />
      </button>
      <button
        type="button"
        onClick={() => (sure ? onDelete() : setSure(true))}
        onBlur={() => setSure(false)}
        aria-label={sure ? `Press again to delete "${title}"` : `Delete "${title}"`}
        title={sure ? "Press again to delete" : "Delete this chat"}
        className={"mr-1.5 flex shrink-0 items-center rounded-full p-1.5 text-caption hover:bg-surface focus-visible:opacity-100 max-md:opacity-100 " + (sure ? "font-medium text-danger opacity-100" : "text-ink-3 opacity-0 hover:text-ink group-hover:opacity-100")}
      >
        {sure ? "Delete?" : <XIcon />}
      </button>
    </div>
  );
}

function Composer({ mode, onSend }: { mode: Mode; onSend: (text: string) => void }) {
  const [value, setValue] = useState("");
  return (
    <div className="relative isolate px-[max(1.5rem,12px)] pb-[max(2.4rem,14px)]">
      <AuraBarGlow className="bottom-[max(1.2rem,8px)]" />
      <form
        onSubmit={(e) => { e.preventDefault(); onSend(value); setValue(""); }}
        className="mx-auto flex w-full max-w-[56rem] items-center gap-2 rounded-xl bg-surface p-2.5 shadow-float ring-1 ring-border/60 focus-within:ring-2 focus-within:ring-brand/30"
      >
        <input
          value={value}
          onChange={(e) => setValue(e.target.value)}
          maxLength={200}
          aria-label="Ask the Master Sheet"
          placeholder={mode === "ideas" ? "A position, to read or add ideas for it…" : "Position, “people at …”, name…"}
          className="min-w-0 flex-1 bg-transparent px-3 py-2 text-body text-ink outline-none placeholder:text-ink-3"
        />
        <MicButton value={value} onChange={setValue} max={200} />
        <button type="submit" disabled={!value.trim()} aria-label="Send" className="flex size-[max(2.75rem,36px)] shrink-0 items-center justify-center rounded-full bg-brand text-white hover:bg-brand-strong disabled:opacity-40">↑</button>
      </form>
    </div>
  );
}

function Welcome({ mode, onAsk, onPick, onOpenList }: { mode: Mode; onAsk: (text: string) => void; onPick: (o: MyOpening) => void; onOpenList: (l: PastList) => void }) {
  const got = useOverview();
  const mine = useMyOpenings();
  return (
    <div className="flex min-h-full flex-col items-center justify-center gap-4 text-center">
      <Orb busy={!got} />
      <span className="flex flex-col gap-1">
        <h1 className="text-h2 text-ink">{mode === "ideas" ? "Ideas from the desk" : "Which position are you working on?"}</h1>
        <p className="text-small text-ink-3">{mode === "ideas" ? "What worked when hunting a position before. Pick one, or add your own." : "See who was headhunted for it before, and what happened."}</p>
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
      {mode === "ideas" ? (
        <button type="button" onClick={() => onAsk("All ideas")} className="rounded-full border border-border bg-surface px-4 py-2 text-small text-ink hover:border-brand/30">All ideas, newest first</button>
      ) : (
        <>
          <span className="flex flex-wrap items-center justify-center gap-2 text-caption text-ink-3">or try <Examples onAsk={onAsk} /></span>
          <div className="w-full pt-3">
            {!got ? <RowsSkeleton /> : got.ok ? <Tiles got={got} onOpenList={onOpenList} /> : <p className="text-small text-warn">{got.message}</p>}
          </div>
        </>
      )}
    </div>
  );
}

const ico = { viewBox: "0 0 24 24", fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
const PlusIcon = () => (
  <svg {...ico} className="size-[max(1.25rem,16px)]">
    <path d="M12 5v14M5 12h14" />
  </svg>
);
const XIcon = () => (
  <svg {...ico} className="size-[max(1rem,14px)]">
    <path d="M6 6l12 12M18 6 6 18" />
  </svg>
);
const PencilIcon = () => (
  <svg {...ico} className="size-[max(1rem,14px)]">
    <path d="M4 20h4L19 9l-4-4L4 16v4ZM14 6l4 4" />
  </svg>
);
const ChartIcon = () => (
  <svg {...ico} className="size-[max(1.15rem,15px)] shrink-0">
    <path d="M4 20V10M10 20V4M16 20v-7M22 20H2" />
  </svg>
);

/** People | Ideas, as Database's Candidates | Referees: the white thumb slides to the picked side. */
const MODES: [Mode, string, React.ReactNode][] = [
  ["people", "People - who was headhunted before", <PeopleIcon key="p" />],
  ["ideas", "Ideas - what worked, from the desk", <IdeaIcon key="i" />],
];
function ModeSwitch({ mode, onPick }: { mode: Mode; onPick: (m: Mode) => void }) {
  const row = useRef<HTMLDivElement>(null);
  const thumb = useRef<HTMLSpanElement>(null);
  const placed = useRef(false);
  useGSAP(
    () => {
      const on = row.current?.querySelector<HTMLElement>('[aria-checked="true"]');
      if (!on || !thumb.current) return;
      const box = { x: on.offsetLeft, width: on.offsetWidth };
      if (!placed.current) {
        placed.current = true;
        gsap.set(thumb.current, box);
        return;
      }
      const from = Number(gsap.getProperty(thumb.current, "x"));
      gsap
        .timeline({ defaults: { overwrite: "auto" } })
        .to(thumb.current, { x: Math.min(from, box.x), width: box.width + Math.abs(box.x - from), duration: 0.16, ease: "power2.in" })
        .to(thumb.current, { x: box.x, width: box.width, duration: 0.5, ease: "back.out(2.2)" });
    },
    { dependencies: [mode], scope: row, revertOnUpdate: false },
  );
  return (
    <div ref={row} role="radiogroup" aria-label="What to search" className="relative flex h-[max(3.1rem,40px)] shrink-0 items-center gap-1 rounded-full bg-surface-2 p-1">
      <span ref={thumb} aria-hidden="true" data-still className="absolute bottom-1 left-0 top-1 rounded-full bg-surface shadow-float" />
      {MODES.map(([k, label, icon]) => (
        <button
          key={k}
          type="button"
          role="radio"
          aria-checked={mode === k}
          aria-label={label}
          title={label}
          onClick={() => mode !== k && onPick(k)}
          className={"relative flex size-[max(2.6rem,34px)] items-center justify-center rounded-full transition-colors duration-200 " + (mode === k ? "text-brand" : "text-ink-3 hover:text-ink")}
        >
          {icon}
        </button>
      ))}
    </div>
  );
}
function PeopleIcon() {
  return (
    <svg {...ico} className="size-[max(1.2rem,16px)]">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  );
}
function IdeaIcon() {
  return (
    <svg {...ico} className="size-[max(1.2rem,16px)]">
      <path d="M9 18h6M10 22h4M12 2a7 7 0 0 0-4 12.7c.6.5 1 1.3 1 2.1V17h6v-.2c0-.8.4-1.6 1-2.1A7 7 0 0 0 12 2Z" />
    </svg>
  );
}
