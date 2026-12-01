"use client";

// Editing "What we match candidates on" (1 Dec 2026, meeting 4.1): add, change and
// remove what matching reads. Saved by ui/opening:saveRequirements; the rules (who may,
// the limits) are the backend's. Free-text criteria are not offered: matching reads
// only these fields.
import { useState } from "react";
import { door, useDoorMutation, type DoorDone } from "@/lib/backend";
import { changesOf, draftOf, LEVELS, type Requirements } from "./jdCriteria";

const FIELD = "min-w-0 rounded-sm border border-border bg-surface px-3 py-1.5 text-small text-ink outline-none placeholder:text-ink-3 focus:border-brand focus:ring-2 focus:ring-brand/20";
const LABEL = "text-caption font-medium text-ink-3";

export default function MatchCriteria({ openingId, requirements, onClose }: { openingId: string; requirements: Requirements | null; onClose: (said?: string) => void }) {
  const save = useDoorMutation(door.saveRequirements);
  // The form's start, kept: a live update while typing must not change what counts as edited.
  const [was] = useState(() => draftOf(requirements));
  const [d, setD] = useState(was);
  const [why, setWhy] = useState("");
  const [busy, setBusy] = useState(false);
  // A skill typed but not yet added, per list: Save takes it too.
  const [typing, setTyping] = useState({ skills: "", nice: "" });
  const added = (list: string[], words: string) => {
    const w = words.trim();
    return w && !list.some((x) => x.toLowerCase() === w.toLowerCase()) ? [...list, w] : list;
  };

  const submit = async () => {
    const got = changesOf(was, { ...d, skills: added(d.skills, typing.skills), nice: added(d.nice, typing.nice) });
    if (!got.ok) return setWhy(got.message);
    if (!Object.keys(got.changes).length) return onClose();
    setWhy("");
    setBusy(true);
    const r = (await (save({ openingId, ...got.changes }) as Promise<DoorDone | undefined>).catch(() => undefined));
    setBusy(false);
    if (!r?.ok) return setWhy(r?.message ?? "Could not save the criteria. Check your connection and try again.");
    onClose(r.message);
  };

  const skills = (key: "skills" | "nice", label: string) => (
    <div className="flex flex-col gap-1.5">
      <span className={LABEL}>{label}</span>
      {d[key].length > 0 && (
        <ul className="flex flex-wrap gap-2">
          {d[key].map((s) => (
            <li key={s} className="flex items-center gap-1 rounded-full bg-surface-2 py-1 pl-3 pr-1 text-caption font-medium text-ink-2">
              {s}
              <button
                type="button"
                onClick={() => setD((x) => ({ ...x, [key]: x[key].filter((o) => o !== s) }))}
                aria-label={`Remove ${s}`}
                className="flex size-6 items-center justify-center rounded-full hover:bg-surface-3 hover:text-ink"
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <input
        value={typing[key]}
        onChange={(e) => setTyping((t) => ({ ...t, [key]: e.target.value }))}
        onKeyDown={(e) => {
          if (e.key !== "Enter" || e.nativeEvent.isComposing) return;
          e.preventDefault();
          setD((x) => ({ ...x, [key]: added(x[key], typing[key]) }));
          setTyping((t) => ({ ...t, [key]: "" }));
        }}
        aria-label={`Add to ${label.toLowerCase()}`}
        placeholder="Type a skill and press Enter"
        className={FIELD}
      />
    </div>
  );
  const box = (key: "yearsMin" | "yearsMax" | "salaryMin" | "salaryMax" | "currency", hint: string, wide = "flex-1") => (
    <input
      value={d[key]}
      onChange={(e) => setD((x) => ({ ...x, [key]: e.target.value }))}
      inputMode={key === "currency" ? "text" : "numeric"}
      maxLength={key === "currency" ? 3 : 12}
      aria-label={hint}
      placeholder={hint}
      className={FIELD + " " + wide}
    />
  );

  return (
    <form
      className="flex max-h-[max(26rem,320px)] flex-col gap-3 overflow-y-auto p-1"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      {skills("skills", "Must-have skills")}
      {skills("nice", "Nice to have")}
      <label className="flex flex-col gap-1.5">
        <span className={LABEL}>Level</span>
        <select value={d.seniority} onChange={(e) => setD((x) => ({ ...x, seniority: e.target.value }))} className={FIELD}>
          <option value="" disabled>Not set</option>
          {LEVELS.map(([value, name]) => (
            <option key={value} value={value}>{name}</option>
          ))}
        </select>
      </label>
      <div className="flex flex-col gap-1.5">
        <span className={LABEL}>Years of experience</span>
        <div className="flex gap-2">
          {box("yearsMin", "Minimum years")}
          {box("yearsMax", "Maximum years")}
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <span className={LABEL}>Salary</span>
        <div className="flex gap-2">
          {box("currency", "LKR", "w-16 uppercase")}
          {box("salaryMin", "From")}
          {box("salaryMax", "To")}
        </div>
      </div>
      {why && <p role="alert" className="text-small text-danger">{why}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={() => onClose()} className="rounded-full px-4 py-2 text-small font-medium text-ink-2 hover:bg-surface-2 hover:text-ink">
          Cancel
        </button>
        <button type="submit" disabled={busy} className="rounded-full bg-brand px-5 py-2 text-small font-medium text-white hover:bg-brand-strong disabled:opacity-50">
          {busy ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}
