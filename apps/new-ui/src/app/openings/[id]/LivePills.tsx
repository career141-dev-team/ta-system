"use client";

// The opening's Status and Stage pills: the design's sample values in a preview;
// signed in (19 Nov, D4) the real ones from ui/opening:summary. The Stage pill is
// this person's own working stage on the opening and saves through
// ui/day:setWorkingStage (the backend's own rule). The status changes through old
// AURA's own setOpeningStatus (POST /api/ui/openings do:status, 11 Dec 2026), which
// checks opening.manage; a refusal puts the pill back and says why.
import { useState } from "react";
import { createPortal } from "react-dom";
import { cvHeaders, door, jobFromAddress, OLD_SERVER, useDoorMutation, useDoorQuery, useLive, useSignedIn, type Answer, type DoorDone } from "@/lib/backend";
import { sendOpenings } from "../openingsLive";
import PillMenu, { type MenuOption } from "./PillMenu";

type Summary = Answer<{ opening: { status: string | null; team: { id: string; workingStage: string | null }[] } }>;
const STATUS_WORD: Record<string, string> = { active: "Active", draft: "Draft", on_hold: "On hold", filled: "Placed", cancelled: "Closed / Lost" };
/** The pill's word -> old setOpeningStatus's value. */
const STATUS_VALUE: Record<string, string> = { Active: "open", "On hold": "on_hold", Placed: "filled", "Closed / Lost": "closed" };

function useSummary() {
  const live = useLive();
  const job = live ? jobFromAddress() : null;
  return { live, job, got: useDoorQuery(door.summary, job ? { openingId: job } : "skip") as Summary | undefined };
}

export function StatusPill({ options, sample, pillClass }: { options: MenuOption[]; sample: string; pillClass: string }) {
  const { live, job, got } = useSummary();
  const [why, setWhy] = useState("");
  const [round, setRound] = useState(0);
  if (!live) return <PillMenu options={options} initial={sample} pillClass={pillClass} />;
  const word = got?.ok ? STATUS_WORD[got.opening.status ?? ""] ?? "" : "";
  if (!word || !job) {
    return <span className={pillClass}>{got ? "Not known" : <span className="shimmer inline-block h-[0.8em] w-[6ch] rounded-md" />}</span>;
  }
  return (
    <>
      <PillMenu
        key={`${word}-${round}`}
        options={options}
        initial={word}
        pillClass={pillClass}
        onChange={(w) => {
          setWhy("");
          void sendOpenings({ do: "status", openingId: job, status: STATUS_VALUE[w] ?? "open" }).then((r) => {
            if (!r.ok) {
              setWhy(r.message);
              setRound((n) => n + 1);
            }
          });
        }}
      />
      {why && <span className="text-small text-danger">{why}</span>}
    </>
  );
}

type Details = Record<"title" | "salaryMin" | "salaryMax" | "salaryCurrency" | "packageNotes" | "locations" | "targetNationalities" | "headcount" | "priorityTier", string>;
const FIELDS: [keyof Details, string][] = [
  ["title", "Title"],
  ["priorityTier", "Priority (P1-P5)"],
  ["salaryMin", "Salary from"],
  ["salaryMax", "Salary to"],
  ["salaryCurrency", "Currency"],
  ["packageNotes", "Package notes"],
  ["targetNationalities", "Nationalities (comma separated)"],
];

/** "Edit details": old AURA's opening edit (updateOpening), signed in only. Locations and
 *  headcount go back as saved; work locations are changed on the Placed chip. */
export function EditDetails({ pillClass }: { pillClass: string }) {
  const { live, job } = useSummary();
  const [form, setForm] = useState<Details | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  if (!live || !job) return null;
  const open = async () => {
    const url = `${OLD_SERVER}/api/ui/openings?${new URLSearchParams({ part: "details", opening: job })}`;
    const res = await fetch(url, { headers: await cvHeaders(url) }).catch(() => null);
    const got = (await res?.json().catch(() => null)) as { ok?: boolean; canEdit?: boolean; message?: string; details?: Details } | null;
    if (!got?.ok || !got.details) return setNote(got?.message ?? "Could not reach the TA System. Try again.");
    if (!got.canEdit) return setNote("Only the TA Lead or an admin can edit this opening.");
    setNote("");
    setForm(got.details);
  };
  const save = async () => {
    if (!form) return;
    setBusy(true);
    const r = await sendOpenings({ do: "details", openingId: job, ...form });
    setBusy(false);
    setNote(r.message);
    if (r.ok) setForm(null);
  };
  return (
    <>
      <button type="button" onClick={() => void open()} className={pillClass}>Edit details</button>
      {note && !form && <span className="text-small text-ink-2">{note}</span>}
      {form &&
        createPortal(
          <div className="fixed inset-0 z-[80] flex justify-end bg-ink/20" onPointerDown={(e) => e.target === e.currentTarget && setForm(null)}>
            <aside aria-label="Edit opening details" className="flex h-full w-[min(28rem,100%)] flex-col gap-3 overflow-y-auto border-l border-border bg-surface px-5 py-4 shadow-float">
              <div className="flex items-center">
                <h2 className="flex-1 text-h3 text-ink">Edit details</h2>
                <button type="button" onClick={() => setForm(null)} aria-label="Close" className="rounded-pill px-2 py-1 text-ink-2 hover:bg-surface-2">✕</button>
              </div>
              {FIELDS.map(([k, label]) => (
                <label key={k} className="flex flex-col gap-1 text-small text-ink-2">
                  {label}
                  <input value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })} className="rounded-sm border border-border bg-surface px-3 py-2 text-small text-ink outline-none focus:border-brand" />
                </label>
              ))}
              <p className="text-caption text-ink-3">Locations: {form.locations || "none"} · {form.headcount} to hire. Change them on the Placed chip.</p>
              {note && <p className="text-small text-warn">{note}</p>}
              <button type="button" disabled={busy} onClick={() => void save()} className="self-start rounded-pill bg-ink px-4 py-2 text-small font-medium text-white disabled:opacity-50">
                {busy ? "Saving…" : "Save"}
              </button>
            </aside>
          </div>,
          document.body,
        )}
    </>
  );
}

export function StagePill({ options, sample, pillClass }: { options: MenuOption[]; sample: string; pillClass: string }) {
  const { live, job, got } = useSummary();
  const me = useSignedIn();
  const save = useDoorMutation(door.setWorkingStage);
  const [why, setWhy] = useState("");
  // A refused change puts the pill back by drawing it afresh from the saved value.
  const [round, setRound] = useState(0);
  if (!live) return <PillMenu options={options} initial={sample} prefix="Stage:" title="Working Stage" pillClass={pillClass} />;
  const mine = got?.ok && me?.ok ? got.opening.team.find((t) => t.id === me.id) : undefined;
  if (!mine) return <span className={pillClass}>Stage: {got ? "not on this opening" : <span className="shimmer inline-block h-[0.8em] w-[5ch] rounded-md align-middle" />}</span>;
  const value = mine.workingStage ?? "100%";
  return (
    <>
      <PillMenu
        key={`${value}-${round}`}
        options={options}
        initial={value}
        prefix="Stage:"
        title="Working Stage"
        pillClass={pillClass}
        onChange={(stage) => {
          setWhy("");
          void (save({ openingId: job!, stage }) as Promise<DoorDone | undefined>).then((d) => {
            if (d && !d.ok) {
              setWhy(d.message);
              setRound((n) => n + 1);
            }
          });
        }}
      />
      {why && <span className="text-small text-danger">{why}</span>}
    </>
  );
}
