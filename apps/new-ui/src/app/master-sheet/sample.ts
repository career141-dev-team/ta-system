// Made-up rows for the signed-out look. Nobody here is real.
import type { Found, OneList, Overview, PastList, People, Person, Saved, Search } from "./types";

const TITLES = ["Finance Manager", "Financial Controller", "HR Manager", "Accountant", "Brand Manager", "Head of Supply Chain", "IT Manager", "Sales Manager"];
const CLIENTS = ["Sample Holdings", "Example Apparel", "Demo Foods", "Test Logistics", "Placeholder Bank"];
const NAMES = ["Sample Person", "Another Person", "Third Person", "Example Candidate", "Demo Profile"];

const LISTS: PastList[] = Array.from({ length: 34 }, (_, i) => ({
  id: String(i + 1),
  position: TITLES[i % TITLES.length],
  client: CLIENTS[i % CLIENTS.length],
  year: 2025 - (i % 4),
  people: 12 + ((i * 17) % 90),
  check: i % 9 === 0,
}));

const PEOPLE: Person[] = Array.from({ length: 47 }, (_, i) => ({
  id: "p" + i,
  name: `${NAMES[i % NAMES.length]} ${i + 1}`,
  title: TITLES[i % TITLES.length],
  company: CLIENTS[(i + 2) % CLIENTS.length],
  comment: i % 3 ? undefined : "Interested, asked to call after 5",
  tabs: i % 4 ? ["L1"] : ["L1", "L2"],
  details: i % 2 ? [] : [{ tab: "L1", k: "calls -1", v: "03/01/2023" }, { tab: "L1", k: "Mutuals", v: "Example Mutual" }, { tab: "L1", k: "Notice", v: "1 month" }],
  hasLink: i % 5 !== 0,
  hasPhone: i % 3 === 0,
}));

const page = <T,>(all: T[], at: number, size: number) => {
  const pages = Math.max(1, Math.ceil(all.length / size));
  const p = Math.min(pages, Math.max(1, at));
  return { rows: all.slice((p - 1) * size, p * size), page: p, pages, total: all.length };
};
const has = (q: string, s: string) => q.toLowerCase().split(/\s+/).filter(Boolean).every((w) => s.toLowerCase().includes(w));
const total = (all: PastList[]) => all.reduce((n, l) => n + l.people, 0);
const group = (key: (l: PastList) => string) =>
  [...new Set(LISTS.map(key))].map((name) => {
    const mine = LISTS.filter((l) => key(l) === name);
    return { name, lists: mine.length, people: total(mine) };
  });

export const sampleOverview = (): Overview => ({
  ok: true,
  lists: LISTS.length,
  people: total(LISTS),
  clients: CLIENTS.length,
  positions: TITLES.length,
  check: LISTS.filter((l) => l.check).length,
  byYear: group((l) => String(l.year)).sort((a, b) => a.name.localeCompare(b.name)),
  topClients: group((l) => l.client!),
  topPositions: group((l) => l.position),
});

export function sampleSearch(q: string, year: number | undefined, at: number): Search {
  const hits = LISTS.filter((l) => has(q, `${l.position} ${l.client}`));
  const kept = year ? hits.filter((l) => l.year === year) : hits;
  const { rows, ...paging } = page(kept, at, 10);
  return { ok: true, ...paging, people: total(kept), similar: 0, years: [2025, 2024, 2023, 2022], lists: rows };
}

export function sampleList(id: string, q: string, tab: string | undefined, at: number): OneList {
  const kept = PEOPLE.filter((p) => (!tab || p.tabs.includes(tab)) && has(q, `${p.name} ${p.title} ${p.company}`));
  const { rows, ...paging } = page(kept, at, 20);
  return {
    ok: true,
    list: LISTS.find((l) => l.id === id) ?? LISTS[0],
    tabs: [
      { name: "L1", people: PEOPLE.length, top: ["Client Name | Sample Holdings", "Assigned | Example TA", "Date | 03/01/2023"] },
      { name: "L2", people: PEOPLE.filter((p) => p.tabs.includes("L2")).length, top: [] },
    ],
    ...paging,
    people: rows,
  };
}

export function samplePeople(by: "name" | "title" | "company", q: string, at: number): People {
  const kept: Found[] = PEOPLE.filter((p) => has(q.replace(/s$/i, ""), p[by] ?? "")).map((p) => ({ ...p, lists: LISTS.slice(0, p.tabs.length) }));
  const { rows, ...paging } = page(kept, at, 10);
  return { ok: true, ...paging, capped: false, people: rows };
}

export const sampleSaved = (rows: Saved["saved"]): Saved => ({ ok: true, saved: rows });
export const sampleCard = (id: string) => LISTS.find((l) => l.id === id);
