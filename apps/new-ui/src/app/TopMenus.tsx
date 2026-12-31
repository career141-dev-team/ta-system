"use client";

import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import Link from "next/link";
import { DUR, EASE, gsap } from "@/lib/gsap";
import { getTheme, setTheme } from "@/lib/theme";
import { OLD_SERVER, useDoorSignOut } from "@/lib/backend";
import { canViewAs, personOf, ROLES, setRole, useIsAdmin, useRole, useSignedInPerson, worksADay } from "@/lib/role";
import { markRead, useAlerts, type Alert, type Icon } from "./alerts/data";
import { openTellUs } from "./feedback/TellButton";
import { openPetPicker, useMyPet } from "@/lib/pet";

// The bell's alerts and the person's menu (owner's design G1, 14 Nov 2026; old system
// FLOW-CHECK 7.1, 7.3). Each opens as a white panel under its button while the page
// behind softens out of focus; a press outside, Escape, or picking something closes it.
// The panels are drawn at the page's top level (a portal), so the softened page and the
// top bar sit under them.

const CIRCLE = "flex size-[max(2.5rem,34px)] shrink-0 items-center justify-center rounded-full";
const PANEL_OUT = { opacity: 0, y: -8, scale: 0.97 };

/** The page behind an open panel: softly out of focus. A press on it closes the panel. */
export function Veil({ onClose }: { onClose: () => void }) {
  const el = useRef<HTMLDivElement>(null);
  useEffect(() => {
    gsap.fromTo(el.current, { opacity: 0 }, { opacity: 1, duration: DUR.base, ease: EASE.out });
  }, []);
  return <div ref={el} aria-hidden="true" onPointerDown={onClose} className="fixed inset-0 z-[70] bg-canvas/40 backdrop-blur-[6px]" />;
}

type Place = { top: number; right: number };
/** Under the top bar, right edges lined up with the button, kept inside the window. */
const placeUnder = (el: HTMLElement): Place => {
  const a = el.getBoundingClientRect();
  const bar = document.getElementById("topnav")?.getBoundingClientRect();
  return { top: (bar?.bottom ?? a.bottom) + 6, right: Math.max(12, innerWidth - a.right) };
};

/** A panel at `pos`, over the softened page. */
function Pop({ pos, onClose, children, label, className }: { pos: Place; onClose: () => void; children: ReactNode; label: string; className: string }) {
  const panel = useRef<HTMLDivElement>(null);
  // The latest close, read when Escape is pressed (so the opening runs once).
  const shut = useRef(onClose);
  useLayoutEffect(() => {
    shut.current = onClose;
  });
  useEffect(() => {
    if (!panel.current) return;
    const t = gsap.fromTo(panel.current, PANEL_OUT, { opacity: 1, y: 0, scale: 1, duration: DUR.base, ease: EASE.out, transformOrigin: "top right" });
    // fromTo with an end, and killed on cleanup: a plain from() run twice (dev runs
    // effects twice) read the half-faded rows as its end and left them faded (19 Nov 2026).
    const rows = panel.current.querySelectorAll("[data-row]");
    const r = rows.length ? gsap.fromTo(rows, { opacity: 0, y: -4 }, { opacity: 1, y: 0, duration: DUR.fast, stagger: 0.03, delay: 0.05 }) : null;
    const esc = (e: KeyboardEvent) => e.key === "Escape" && shut.current();
    addEventListener("keydown", esc);
    return () => {
      t.kill();
      r?.kill();
      removeEventListener("keydown", esc);
    };
  }, []);
  return createPortal(
    <>
      <Veil onClose={onClose} />
      <div
        ref={panel}
        role="dialog"
        aria-label={label}
        style={{ top: pos.top, right: pos.right, opacity: 0 }}
        className={"fixed z-[71] max-h-[calc(100dvh-7rem)] max-w-[calc(100vw-24px)] overflow-y-auto rounded-xl bg-surface shadow-float [&::-webkit-scrollbar]:w-2 [&::-webkit-scrollbar-thumb]:rounded-full [&::-webkit-scrollbar-thumb]:bg-border-strong [&::-webkit-scrollbar-track]:my-4 [&::-webkit-scrollbar-track]:bg-transparent " + className}
      >
        {children}
      </div>
    </>,
    document.body,
  );
}

const ICON: Record<Icon, { path: ReactNode; tint: string }> = {
  task: { path: <path d="M9 11l3 3 8-8M20 12v6a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h9" />, tint: "bg-violet-soft text-violet" },
  chat: { path: <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" />, tint: "bg-brand-soft text-brand" },
  person: { path: <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 8 0 0 1 16 0" />, tint: "bg-surface-2 text-ink-2" },
  bell: { path: <path d="M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9ZM10 19a2 2 0 0 0 4 0" />, tint: "bg-surface-2 text-ink-2" },
};

/** The same message several times (a health check that fires every few hours, a voice note
 *  per sender...) becomes one row with a count (owner, 20 Nov 2026: the bell was a wall of
 *  the same line, cut off at the edge). Unread if any one of them is. */
type Group = { a: Alert; ids: string[]; count: number; unread: boolean };
function groupAlerts(list: Alert[]): Group[] {
  const by = new Map<string, Group>();
  for (const a of list) {
    const key = `${a.title}|${a.body}`;
    const g = by.get(key);
    if (g) {
      g.ids.push(a.id);
      g.count++;
      g.unread ||= a.unread;
    } else by.set(key, { a, ids: [a.id], count: 1, unread: a.unread });
  }
  return [...by.values()];
}

/** "Problem: no WhatsApp has arrived on +94..." -> a Problem tag and the sentence after it. */
function splitProblem(title: string): { problem: boolean; text: string } {
  const m = /^problem:\s*/i.exec(title);
  if (!m) return { problem: false, text: title };
  const rest = title.slice(m[0].length);
  return { problem: true, text: rest.charAt(0).toUpperCase() + rest.slice(1) };
}

const SHOWN = 5;

export function Bell() {
  const [open, setOpen] = useState<Place | null>(null);
  const [more, setMore] = useState<Record<string, boolean>>({});
  // Others' alerts are the admin's alone; signed in, the backend sends them to nobody else.
  const admin = useRole() === "Admin";
  const alerts = useAlerts().filter((a) => admin || !a.team);
  const unread = alerts.filter((a) => a.unread).length;
  const close = () => setOpen(null);

  const row = (g: Group) => {
    const { a } = g;
    const { problem, text } = splitProblem(a.title);
    const rowClass = "flex w-full items-start gap-3.5 rounded-sm px-3 py-[max(0.8rem,9px)] text-left transition-colors hover:bg-surface-2 " + (g.unread ? "bg-canvas" : "");
    // Something with a screen opens it; a problem with none is read here and marked read (no jump to Today).
    const wrap = (inner: React.ReactNode) =>
      a.href ? (
        <Link
          href={a.href}
          onClick={() => {
            g.ids.forEach((id) => markRead(id));
            close();
          }}
          className={rowClass}
        >
          {inner}
        </Link>
      ) : (
        <button type="button" onClick={() => g.ids.forEach((id) => markRead(id))} className={rowClass}>
          {inner}
        </button>
      );
    return (
      <li key={a.id} data-row>
        {wrap(<>
          <span className={"mt-0.5 flex size-[max(2.375rem,30px)] shrink-0 items-center justify-center rounded-full " + (problem ? "bg-warn-soft text-warn" : ICON[a.icon].tint)}>
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-[45%]" aria-hidden="true">
              {problem ? <path d="M12 9v4m0 4h.01M10.3 4.3 2.8 17.5A2 2 0 0 0 4.5 20.5h15a2 2 0 0 0 1.7-3L13.7 4.3a2 2 0 0 0-3.4 0Z" /> : ICON[a.icon].path}
            </svg>
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex items-start gap-2">
              <span className="text-small font-medium leading-snug text-ink [overflow-wrap:anywhere]">{text}</span>
              {g.count > 1 && (
                <span title={`${g.count} times`} className="mt-px shrink-0 rounded-full bg-surface-3 px-2 py-0.5 text-chip font-medium text-ink-2">
                  ×{g.count}
                </span>
              )}
            </span>
            <span className="mt-0.5 block text-caption leading-snug text-ink-3 [overflow-wrap:anywhere]">{a.body}</span>
          </span>
          {g.unread && <span aria-label="Not read yet" className="mt-2 size-2 shrink-0 rounded-full bg-brand" />}
        </>)}
      </li>
    );
  };
  // A problem asks for someone to look at it, so it sits under "Needs you" too.
  const asks = (a: Alert) => a.needs || splitProblem(a.title).problem;
  const groups: [string, Group[]][] = [
    ["Needs you", groupAlerts(alerts.filter((a) => !a.team && asks(a)))],
    ["Updates", groupAlerts(alerts.filter((a) => !a.team && !asks(a)))],
    ["Everyone else", groupAlerts(alerts.filter((a) => a.team))],
  ];

  return (
    <div className="relative ml-[max(1.1875rem,10px)]">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={!!open}
        aria-label={unread ? `Alerts, ${unread} unread` : "Alerts"}
        onClick={(e) => setOpen(open ? null : placeUnder(e.currentTarget))}
        className={CIRCLE + " relative bg-surface-2 text-ink"}
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-1/2" aria-hidden="true">
          <path d="M6 9a6 6 0 1 1 12 0c0 5 2 6.5 2 6.5H4S6 14 6 9Z" />
          <path d="M10 19a2 2 0 0 0 4 0" />
        </svg>
        {unread > 0 && <span className="absolute right-[22%] top-[20%] size-[20%] rounded-full bg-danger" />}
      </button>

      {open && (
        <Pop pos={open} onClose={close} label="Alerts" className="w-[max(32rem,300px)] p-[max(1.125rem,10px)] pt-[max(1.5rem,14px)]">
          <div className="mb-1 flex items-baseline px-3">
            <h2 className="text-h2 text-ink">Alerts</h2>
            {unread > 0 && <span className="ml-2 text-small text-ink-3">{unread} new</span>}
            <button type="button" disabled={!unread} onClick={() => markRead()} className="ml-auto text-small text-ink-3 hover:text-ink disabled:opacity-50">
              Mark all read
            </button>
          </div>
          {groups.map(([name, list]) => {
            if (!list.length) return null;
            const all = !!more[name];
            const shown = all ? list : list.slice(0, SHOWN);
            return (
              <section key={name} className="mb-1">
                <p className="mb-3 mt-3 px-3 text-caption font-medium uppercase text-ink-3">
                  {name} <span className="font-normal normal-case">· {list.length}</span>
                </p>
                <ul className="flex flex-col gap-1.5">{shown.map(row)}</ul>
                {list.length > SHOWN && (
                  <button type="button" onClick={() => setMore((m) => ({ ...m, [name]: !all }))} className="mt-1.5 rounded-full px-3 py-1.5 text-small font-medium text-brand-strong hover:bg-surface-2">
                    {all ? "Show fewer" : `Show ${list.length - SHOWN} more`}
                  </button>
                )}
              </section>
            );
          })}
          {!alerts.length && <p className="px-3 py-6 text-center text-small text-ink-3">Nothing new.</p>}
        </Pop>
      )}
    </div>
  );
}

const MENU_ICON: Record<string, ReactNode> = {
  feedback: <path d="M21 12a8 8 0 0 1-11.6 7.1L4 20l1-4.6A8 8 0 1 1 21 12Z" />,
  people: <path d="M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8ZM4 21a8 8 0 0 1 16 0" />,
  tables: <path d="M3 5h18v14H3zM3 10h18M9 10v9" />,
  bin: <path d="M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3" />,
  board: <path d="M4 4h5v16H4zM10 4h5v10h-5zM16 4h4v7h-4z" />,
  dark: <path d="M21 13A9 9 0 1 1 11 3a7 7 0 0 0 10 10Z" />,
  pet: <path d="M12 21c-4 0-7-2.5-7-5.5S8 11 12 11s7 2.5 7 5.5S16 21 12 21ZM6 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM18 9a2 2 0 1 0 0-4 2 2 0 0 0 0 4ZM10 6a1.6 1.6 0 1 0 0-3 1.6 1.6 0 0 0 0 3ZM14 6a1.6 1.6 0 1 0 0-3 1.6 1.6 0 0 0 0 3Z" />,
  out: <path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10" />,
};

/** One line of the person's menu: icon, words, and who it is for (as drawn). */
function MenuRow({ icon, label, hint, href, onClick, away }: { icon: string; label: string; hint?: string; href?: string; onClick?: () => void; away?: boolean }) {
  const inner = (
    <>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="size-[max(1.25rem,16px)] shrink-0 text-ink-2" aria-hidden="true">
        {MENU_ICON[icon]}
      </svg>
      <span className="flex-1 text-small text-ink">{label}</span>
      {hint && <span className="text-caption text-ink-3">{hint}</span>}
    </>
  );
  const cls = "flex w-full items-center gap-3.5 rounded-sm px-2.5 py-[max(0.6rem,7px)] text-left transition-colors hover:bg-surface-2";
  return (
    <li data-row role="none">
      {href ? (
        <Link href={href} role="menuitem" onClick={onClick} className={cls} {...(away ? { target: "_blank", rel: "noopener" } : {})}>
          {inner}
        </Link>
      ) : (
        <button type="button" role="menuitem" onClick={onClick} className={cls}>
          {inner}
        </button>
      )}
    </li>
  );
}

export function Person() {
  const [open, setOpen] = useState<Place | null>(null);
  const role = useRole();
  const { pet, hidden: petHidden } = useMyPet();
  const signedIn = useSignedInPerson();
  const isAdmin = useIsAdmin();
  const signOut = useDoorSignOut();
  const me = personOf(role);
  // What the page is showing now (read when the menu opens; the boot script set it).
  const [dark, setDark] = useState(false);
  const initials = me.name
    .split(" ")
    .map((w) => w[0])
    .join("");
  const close = () => setOpen(null);

  return (
    <div className="relative ml-[max(1.125rem,10px)] shrink-0">
      <button
        type="button"
        aria-haspopup="menu"
        aria-expanded={!!open}
        aria-label={`${me.name}, ${me.title}: your menu`}
        onClick={(e) => {
          setDark(getTheme() === "dark");
          setOpen(open ? null : placeUnder(e.currentTarget));
        }}
        title="Your menu: feedback, Bin, dark mode, sign out"
        className={"flex items-center gap-[max(0.75rem,8px)] rounded-full py-1 pl-1 pr-1 text-left transition-colors hover:bg-surface-2 min-[1200px]:pr-[max(0.875rem,10px)] " + (open ? "bg-surface-2" : "")}
      >
        <span aria-hidden="true" className={CIRCLE + " bg-ink text-nav font-medium text-white"}>
          {initials}
        </span>
        <span className="hidden leading-tight min-[1200px]:block">
          <span className="block text-nav font-semibold">{me.name}</span>
          <span className="block text-nav text-ink-2">{me.title}</span>
        </span>
        {/* The arrow says it opens a menu; it turns when the menu is open. */}
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={"hidden size-[max(1rem,14px)] text-ink-3 transition-transform min-[1200px]:block " + (open ? "rotate-180" : "")}>
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <Pop pos={open} onClose={close} label="Your menu" className="w-[max(20rem,260px)] p-[max(0.875rem,8px)] pt-[max(1.375rem,12px)]">
          <p className="px-2.5 pb-3 leading-tight">
            <span className="block text-body font-medium text-ink">{me.name}</span>
            <span className="block text-caption text-ink-3">{me.title}</span>
          </p>
          <ul role="menu" className="flex flex-col">
            {/* Feedback lives here, not in the top bar (owner 14 Nov 2026): tell us something,
                and see where it is - a lead sees everyone's on the board. */}
            <MenuRow
              icon="feedback"
              label="Tell us something"
              onClick={() => {
                close();
                openTellUs();
              }}
            />
            <MenuRow icon="board" label={worksADay(role) ? "My feedback" : "Feedback board"} hint={worksADay(role) ? "where it is" : "everyone's"} href="/feedback" onClick={close} />
            <MenuRow icon="bin" label="Bin" hint="7 days" href="/bin" onClick={close} />
            {isAdmin && <MenuRow icon="people" label="People & roles" hint="admin" href="/people" onClick={close} />}
            {/* Not in new AURA yet: they open old AURA, kept on when its other pages are off (src/lib/oldUi.ts, 11 Dec 2026). */}
            {role !== "TA" && role !== "TA Support" && <MenuRow icon="board" label="Shortlist decisions" hint="old AURA" href={`${OLD_SERVER}/shortlist-decisions`} onClick={close} away />}
            {isAdmin && <MenuRow icon="tables" label="Settings" hint="old AURA" href={`${OLD_SERVER}/settings`} onClick={close} away />}
            {isAdmin && <MenuRow icon="tables" label="Export data" hint="admin" href={`${OLD_SERVER}/settings?tab=export`} onClick={close} away />}
            {isAdmin && <MenuRow icon="people" label="Desk settings" hint="old AURA" href={`${OLD_SERVER}/people`} onClick={close} away />}
            <li role="separator" className="mx-2.5 my-1.5 h-px bg-border" />
            {/* Until sign-in: see the app as each role (homes, rights). Signed in, the
                account decides who is looking, so it steps aside (18 Nov). */}
            {canViewAs() && <li data-row role="none" className="px-2.5 py-1.5">
              <p className="mb-1.5 text-caption text-ink-3">{signedIn ? "View as (admin, while we build)" : "View as (until sign-in)"}</p>
              <div className="flex flex-wrap gap-1.5">
                {ROLES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    role="menuitemradio"
                    aria-checked={role === r}
                    onClick={() => {
                      setRole(r);
                      close();
                    }}
                    className={"rounded-full px-3 py-1 text-caption transition-colors " + (role === r ? "bg-ink text-white" : "bg-surface-2 text-ink-2 hover:bg-surface-3")}
                  >
                    {r}
                  </button>
                ))}
              </div>
            </li>}
            <li role="separator" className="mx-2.5 my-1.5 h-px bg-border" />
            <MenuRow icon="pet" label="My pet" hint={petHidden ? "Hidden" : pet.name} onClick={() => { close(); openPetPicker(); }} />
            <MenuRow
              icon="dark"
              label="Dark mode"
              hint={dark ? "On" : "Off"}
              onClick={() => {
                const next = getTheme() === "dark" ? "light" : "dark";
                setTheme(next);
                setDark(next === "dark");
              }}
            />
            <MenuRow
              icon="out"
              label="Sign out"
              href={signOut ? undefined : "/signin"}
              onClick={() => {
                close();
                // A failed sign-out was swallowed and nothing happened (QA 9 Dec): whatever Clerk
                // answers, a fresh load of the sign-in page shows the real state.
                void signOut?.()
                  .catch(() => undefined)
                  .finally(() => window.location.replace("/signin"));
              }}
            />
          </ul>
        </Pop>
      )}
    </div>
  );
}
