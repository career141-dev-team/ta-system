"use client";

import { useMemo, useState } from "react";
import type { Person } from "../../database/aura";
import { collegeKey, degreeGroup, factIdOf, industryGroups, type ChipFacts } from "./filters";

const BOX = "rounded-[max(0.75rem,10px)] border border-border bg-surface";
const FOCUS = "focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15";
const PILL_ON = "bg-brand/10 font-medium text-brand";
const PILL_OFF = "border border-border text-ink-2 hover:border-border-strong";

type CollegeEntry = { key: string; label: string; count: number; degree: string };
type DegreeBucket = { group: string; count: number; colleges: CollegeEntry[] };

/** LinkedIn-style Education picker: degree groups with counts, expandable indented colleges
 *  (8, then "Show N more"), type-to-search dropdown, and missing-on-file count (14 Dec 2026). */
export function EducationPicker(props: {
  rows: Person[];
  facts?: ReadonlyMap<string, ChipFacts>;
  degrees: string[];
  colleges: string[];
  onDegrees: (next: string[]) => void;
  onColleges: (next: string[]) => void;
}) {
  const [q, setQ] = useState("");
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [showAllColleges, setShowAllColleges] = useState<Record<string, boolean>>({});

  const { buckets, noEduCount, allColleges } = useMemo(() => {
    const groupPeople = new Map<string, Set<string>>();
    // Track per-group college spellings -> most-used spelling wins.
    const groupCollegeCounts = new Map<string, Map<string, { counts: Map<string, number>; people: Set<string> }>>();
    let missing = 0;

    for (const p of props.rows) {
      const id = factIdOf(p);
      const chip = props.facts?.get(id);
      const rawDegs = [...(p.quals ?? []), ...(chip?.quals ?? [])].filter(Boolean);
      const groups = new Set(rawDegs.map((d) => degreeGroup(d)).filter(Boolean));
      const school = p.school?.trim() ?? "";
      const cKey = collegeKey(school);

      if (!groups.size && !cKey) {
        missing++;
        continue;
      }
      const targetGroups = groups.size ? [...groups] : ["Other"];
      for (const g of targetGroups) {
        let set = groupPeople.get(g);
        if (!set) groupPeople.set(g, (set = new Set()));
        set.add(id);

        if (cKey) {
          let cmap = groupCollegeCounts.get(g);
          if (!cmap) groupCollegeCounts.set(g, (cmap = new Map()));
          let entry = cmap.get(cKey);
          if (!entry) cmap.set(cKey, (entry = { counts: new Map(), people: new Set() }));
          entry.people.add(id);
          entry.counts.set(school, (entry.counts.get(school) ?? 0) + 1);
        }
      }
    }

    const bestSpelling = (counts: Map<string, number>) =>
      [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length || a[0].localeCompare(b[0]))[0]?.[0] ?? "";

    const out: DegreeBucket[] = [...groupPeople.entries()]
      .map(([group, people]) => {
        const cmap = groupCollegeCounts.get(group);
        const colleges: CollegeEntry[] = cmap
          ? [...cmap.entries()]
              .map(([key, e]) => ({ key, label: bestSpelling(e.counts), count: e.people.size, degree: group }))
              .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label))
          : [];
        return { group, count: people.size, colleges };
      })
      .sort((a, b) => b.count - a.count || a.group.localeCompare(b.group));

    const flat = out.flatMap((b) => b.colleges);
    return { buckets: out, noEduCount: missing, allColleges: flat };
  }, [props.rows, props.facts]);

  const toggleDeg = (g: string) =>
    props.onDegrees(props.degrees.includes(g) ? props.degrees.filter((x) => x !== g) : [...props.degrees, g]);

  const toggleCol = (label: string) => {
    const k = collegeKey(label);
    const has = props.colleges.some((x) => collegeKey(x) === k);
    props.onColleges(has ? props.colleges.filter((x) => collegeKey(x) !== k) : [...props.colleges, label]);
  };

  const t = q.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!t) return [];
    const degMatches = buckets
      .filter((b) => b.group.toLowerCase().includes(t))
      .map((b) => ({ kind: "degree" as const, id: `d:${b.group}`, label: b.group, count: b.count, value: b.group }));
    const colMatches = allColleges
      .filter((c) => c.label.toLowerCase().includes(t) || c.key.includes(t))
      .slice(0, 12)
      .map((c) => ({
        kind: "college" as const,
        id: `c:${c.degree}:${c.key}`,
        label: `${c.label} - ${c.degree}`,
        count: c.count,
        value: c.label,
      }));
    return [...degMatches, ...colMatches].slice(0, 15);
  }, [t, buckets, allColleges]);

  return (
    <div className="flex flex-col gap-2 pb-3">
      <div className={"flex items-center gap-2 px-2.5 py-1.5 " + BOX + " " + FOCUS}>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && matches.length > 0) {
              e.preventDefault();
              const first = matches[0];
              if (first.kind === "degree") toggleDeg(first.value);
              else toggleCol(first.value);
              setQ("");
            }
          }}
          placeholder="Search degree or college (e.g. b.te, kelan)…"
          aria-label="Search education"
          className="min-w-0 flex-1 bg-transparent text-small text-ink outline-none placeholder:text-ink-3"
        />
        {q && (
          <button type="button" onClick={() => setQ("")} aria-label="Clear search" className="text-caption text-ink-3 hover:text-ink">
            ×
          </button>
        )}
      </div>

      {t ? (
        <div className="flex max-h-56 flex-col gap-1 overflow-y-auto rounded-lg border border-border bg-canvas p-1.5">
          {matches.length === 0 ? (
            <p className="px-2 py-1 text-small text-ink-3">No matching degree or college in this list.</p>
          ) : (
            matches.map((m) => {
              const on =
                m.kind === "degree"
                  ? props.degrees.includes(m.value)
                  : props.colleges.some((x) => collegeKey(x) === collegeKey(m.value));
              return (
                <button
                  key={m.id}
                  type="button"
                  title={m.label}
                  onClick={() => {
                    if (m.kind === "degree") toggleDeg(m.value);
                    else toggleCol(m.value);
                    setQ("");
                  }}
                  className={
                    "flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-left text-small " +
                    (on ? "bg-brand/10 font-medium text-brand" : "text-ink-2 hover:bg-surface-2")
                  }
                >
                  <span className="min-w-0 truncate">{m.label}</span>
                  <span className="shrink-0 text-caption text-ink-3">{m.count}</span>
                </button>
              );
            })
          )}
        </div>
      ) : (
        <div className="flex flex-col gap-1">
          {buckets.length === 0 && <p className="text-small text-ink-3">No education on file for this list.</p>}
          {buckets.map((b) => {
            const on = props.degrees.includes(b.group);
            const isOpen = !!expanded[b.group];
            const showAll = !!showAllColleges[b.group];
            const shownColleges = showAll ? b.colleges : b.colleges.slice(0, 8);
            const hiddenCount = b.colleges.length - shownColleges.length;
            return (
              <div key={b.group} className="flex flex-col">
                <div className="flex items-center gap-1">
                  {b.colleges.length > 0 ? (
                    <button
                      type="button"
                      onClick={() => setExpanded((e) => ({ ...e, [b.group]: !e[b.group] }))}
                      aria-label={isOpen ? `Hide colleges for ${b.group}` : `Show colleges for ${b.group}`}
                      className="flex size-6 shrink-0 items-center justify-center rounded text-ink-3 hover:bg-surface-2 hover:text-ink"
                    >
                      <svg
                        viewBox="0 0 12 12"
                        className={"size-3 transition-transform " + (isOpen ? "rotate-90" : "")}
                        fill="none"
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                        aria-hidden="true"
                      >
                        <path d="M4.5 2.5 8 6l-3.5 3.5" />
                      </svg>
                    </button>
                  ) : (
                    <span className="size-6 shrink-0" aria-hidden="true" />
                  )}
                  <button
                    type="button"
                    title={`${b.group} (${b.count})`}
                    onClick={() => toggleDeg(b.group)}
                    className={"flex min-w-0 max-w-[min(16rem,100%)] items-center gap-1.5 rounded-full px-3 py-1 text-[max(0.8125rem,12px)] " + (on ? PILL_ON : PILL_OFF)}
                  >
                    <span className="truncate">{b.group}</span>
                    <span className="shrink-0 text-caption opacity-70">{b.count}</span>
                  </button>
                </div>

                {isOpen && b.colleges.length > 0 && (
                  <div className="ml-7 mt-1 flex flex-col gap-1 border-l border-border pl-2.5 pb-1">
                    {shownColleges.map((c) => {
                      const colOn = props.colleges.some((x) => collegeKey(x) === c.key);
                      return (
                        <button
                          key={c.key}
                          type="button"
                          title={`${c.label} (${c.count})`}
                          onClick={() => toggleCol(c.label)}
                          className={
                            "flex w-fit max-w-[min(15rem,100%)] items-center gap-1.5 rounded-full px-2.5 py-0.5 text-caption " +
                            (colOn ? PILL_ON : PILL_OFF)
                          }
                        >
                          <span className="truncate">{c.label}</span>
                          <span className="shrink-0 opacity-70">{c.count}</span>
                        </button>
                      );
                    })}
                    {hiddenCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setShowAllColleges((s) => ({ ...s, [b.group]: true }))}
                        className="w-fit px-1 text-caption font-medium text-brand hover:underline"
                      >
                        Show {hiddenCount} more
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {noEduCount > 0 && (
        <p className="text-caption text-ink-3">
          {noEduCount} {noEduCount === 1 ? "person" : "people"} with no education on file
        </p>
      )}
    </div>
  );
}

/** Grouped Industries picker: top 12 by count, rest behind "Show N more",
 *  type-to-search, single-line truncated pills, and missing-on-file count (14 Dec 2026). */
export function IndustriesPicker(props: {
  rows: Person[];
  values: string[];
  onChange: (next: string[]) => void;
}) {
  const [q, setQ] = useState("");
  const [showAll, setShowAll] = useState(false);

  const { groups, noIndCount } = useMemo(() => {
    const counts = new Map<string, Set<string>>();
    let missing = 0;
    for (const p of props.rows) {
      const id = factIdOf(p);
      const gs = new Set((p.industries ?? []).flatMap((i) => industryGroups(i)));
      if (!gs.size) {
        missing++;
        continue;
      }
      for (const g of gs) {
        let set = counts.get(g);
        if (!set) counts.set(g, (set = new Set()));
        set.add(id);
      }
    }
    const sorted = [...counts.entries()]
      .map(([group, set]) => ({ group, count: set.size }))
      .sort((a, b) => b.count - a.count || a.group.localeCompare(b.group));
    return { groups: sorted, noIndCount: missing };
  }, [props.rows]);

  const toggle = (g: string) =>
    props.onChange(props.values.includes(g) ? props.values.filter((x) => x !== g) : [...props.values, g]);

  const t = q.trim().toLowerCase();
  const filtered = t ? groups.filter((g) => g.group.toLowerCase().includes(t)) : groups;
  const shown = t || showAll ? filtered : filtered.slice(0, 12);
  const hiddenCount = filtered.length - shown.length;

  return (
    <div className="flex flex-col gap-2 pb-3">
      <div className={"flex items-center gap-2 px-2.5 py-1.5 " + BOX + " " + FOCUS}>
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && filtered.length > 0) {
              e.preventDefault();
              toggle(filtered[0].group);
              setQ("");
            }
          }}
          placeholder="Search industry (e.g. banking, apparel)…"
          aria-label="Search industries"
          className="min-w-0 flex-1 bg-transparent text-small text-ink outline-none placeholder:text-ink-3"
        />
        {q && (
          <button type="button" onClick={() => setQ("")} aria-label="Clear search" className="text-caption text-ink-3 hover:text-ink">
            ×
          </button>
        )}
      </div>

      <div className="flex flex-wrap gap-1.5">
        {shown.length === 0 && <p className="text-small text-ink-3">No matching industry in this list.</p>}
        {shown.map((g) => {
          const on = props.values.includes(g.group);
          return (
            <button
              key={g.group}
              type="button"
              title={`${g.group} (${g.count})`}
              onClick={() => toggle(g.group)}
              className={"flex max-w-[min(16rem,100%)] items-center gap-1.5 rounded-full px-3 py-1 text-[max(0.8125rem,12px)] " + (on ? PILL_ON : PILL_OFF)}
            >
              <span className="truncate">{g.group}</span>
              <span className="shrink-0 text-caption opacity-70">{g.count}</span>
            </button>
          );
        })}
      </div>

      {hiddenCount > 0 && (
        <button
          type="button"
          onClick={() => setShowAll(true)}
          className="w-fit text-caption font-medium text-brand hover:underline"
        >
          Show {hiddenCount} more
        </button>
      )}

      {noIndCount > 0 && (
        <p className="text-caption text-ink-3">
          {noIndCount} {noIndCount === 1 ? "person" : "people"} with no industry on file
        </p>
      )}
    </div>
  );
}
