// Made-up rows for the signed-out look. Nobody here is real.
import type { Browse, BrowseKind, Found, Hunted, HuntedPerson, Idea, MyOpening, OneList, Outcome, Outcomes, Overview, PastList, People, Person, Saved, Search, Used } from "./types";

const TITLES = ["Finance Manager", "Financial Controller", "HR Manager", "Accountant", "Brand Manager", "Head of Supply Chain", "IT Manager", "Sales Manager"];
const CLIENTS = ["Sample Holdings", "Example Apparel", "Demo Foods", "Test Logistics", "Placeholder Bank"];
const NAMES = ["Sample Person", "Another Person", "Third Person", "Example Candidate", "Demo Profile"];
const COMMENTS: [Outcome, string | undefined][] = [
  ["interested", "Interested, asked to call after 5"],
  ["noAnswer", "No answer x2"],
  ["not", "Not interested, happy where he is"],
  ["cv", "CV received"],
  ["unknown", undefined],
  ["noAnswer", "Switched off"],
];

const LISTS: PastList[] = Array.from({ length: 34 }, (_, i) => ({
  id: String(i + 1),
  position: TITLES[i % TITLES.length],
  client: CLIENTS[i % CLIENTS.length],
  year: 2025 - (i % 4),
  people: 12 + ((i * 17) % 90),
  check: i % 9 === 0,
}));

const PEOPLE: Person[] = Array.from({ length: 47 }, (_, i) => {
  const [outcome, comment] = COMMENTS[i % COMMENTS.length];
  return {
    id: "p" + i,
    name: `${NAMES[i % NAMES.length]} ${i + 1}`,
    title: i % 7 === 6 ? undefined : TITLES[i % TITLES.length],
    company: i % 7 === 6 ? undefined : CLIENTS[(i + 2) % CLIENTS.length],
    comment,
    outcome,
    usedBy: i === 3 ? "Hasini" : undefined,
    tabs: i % 4 ? ["L1"] : ["L1", "L2"],
    details: i % 2 ? [] : [{ tab: "L1", k: "Calls 1", v: "03/01/2023" }, { tab: "L1", k: "Mutuals", v: "Example Mutual" }, { tab: "L1", k: "Notice", v: "1 month" }],
    hasLink: i % 5 !== 0,
    hasPhone: i % 3 === 0,
  };
});

const count = (rows: { outcome: Outcome }[]): Outcomes => {
  const out: Outcomes = { interested: 0, cv: 0, not: 0, noAnswer: 0, unknown: 0 };
  for (const r of rows) out[r.outcome] += 1;
  return out;
};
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
  const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 2 && !/manager|head|senior/.test(w));
  const hits = LISTS.flatMap((l) => {
    if (has(q, `${l.position} ${l.client}`)) return [{ ...l, why: q.trim() ? "Same position" : "" }];
    const shared = words.filter((w) => l.position.toLowerCase().includes(w.slice(0, 5)));
    return shared.length ? [{ ...l, similar: true, why: `Similar: ${shared.join(", ")}` }] : [];
  }).sort((a, b) => Number(!!a.similar) - Number(!!b.similar));
  const kept = (year ? hits.filter((l) => l.year === year) : hits).map((l) => ({ ...l, outcomes: count(PEOPLE.slice(0, Math.min(PEOPLE.length, l.people))) }));
  const { rows, ...paging } = page(kept, at, 6);
  return { ok: true, ...paging, people: total(kept), similar: kept.filter((l) => l.similar).length, years: [2025, 2024, 2023, 2022], lists: rows };
}

export function sampleList(id: string, q: string, tab: string | undefined, outcome: Outcome | undefined, at: number): OneList {
  const inTab = PEOPLE.filter((p) => (!tab || p.tabs.includes(tab)) && has(q, `${p.name} ${p.title} ${p.company} ${p.comment}`));
  const kept = outcome ? inTab.filter((p) => p.outcome === outcome) : inTab;
  const { rows, ...paging } = page(kept, at, 10);
  return {
    ok: true,
    list: LISTS.find((l) => l.id === id) ?? LISTS[0],
    tabs: [
      { name: "L1", people: PEOPLE.length, top: ["Client Name | Sample Holdings", "Assigned | Example TA", "Date | 03/01/2023"] },
      { name: "L2", people: PEOPLE.filter((p) => p.tabs.includes("L2")).length, top: [] },
    ],
    outcomes: count(inTab),
    ...paging,
    people: rows,
  };
}

export function samplePeople(by: "name" | "title" | "company", q: string, at: number): People {
  const kept: Found[] = PEOPLE.filter((p) => has(q.replace(/s$/i, ""), p[by] ?? "")).map((p) => ({ ...p, lists: LISTS.slice(0, p.tabs.length) }));
  const { rows, ...paging } = page(kept, at, 6);
  return { ok: true, ...paging, capped: false, people: rows };
}

export const sampleOpenings: MyOpening[] = [
  { id: "o1", title: "Finance Manager", client: "Sample Holdings" },
  { id: "o2", title: "HR Manager", client: "Demo Foods" },
  { id: "o3", title: "Brand Manager", client: "Example Apparel" },
];

/** Signed out: nothing is recorded or added; a made-up link shows what would open. */
export const sampleUse = (personId: string, opening: MyOpening): Used => {
  const p = PEOPLE.find((x) => x.id === personId);
  return {
    ok: true,
    url: p?.hasLink ? "https://www.linkedin.com/in/sample-person" : undefined,
    phone: p?.hasPhone ? "+94 77 000 0000" : undefined,
    name: p?.name,
    opening: opening.title,
    added: p?.hasLink ? `Sample only: not added to ${opening.title}'s Excel Table.` : "No LinkedIn link to add.",
  };
};

export const sampleSaved = (rows: Saved["saved"]): Saved => ({ ok: true, saved: rows });
export const sampleCard = (id: string) => LISTS.find((l) => l.id === id);

const HUNTED: HuntedPerson[] = PEOPLE.map((p, i) => ({
  id: p.id, name: p.name, title: p.title, company: p.company, comment: p.comment, details: p.details, outcome: p.outcome,
  url: p.hasLink ? `https://www.linkedin.com/in/sample-person-${i + 1}` : undefined,
  phone: p.hasPhone ? "+94 77 000 0000" : undefined,
  candidateId: i % 4 === 0 ? `sample-${i}` : undefined,
  lists: LISTS.slice(i % 5, (i % 5) + (i % 3) + 1).map((l) => ({ id: l.id, position: l.position, client: l.client, year: l.year, tabs: p.tabs, why: "Same position" })),
}));

export function sampleHunted(q: string, outcome: Outcome | undefined, at: number, all = false, with_?: "phone" | "link", where?: string): Hunted {
  const hit = LISTS.filter((l) => has(q, `${l.position} ${l.client}`));
  const everyone = (hit.length || !q.trim() ? HUNTED : [])
    .filter((p) => !with_ || (with_ === "phone" ? p.phone : p.url))
    .filter((p) => !where || has(where, [p.name, p.title, p.company, p.comment, ...p.details.map((d) => d.v)].join(" ")));
  const kept = outcome ? everyone.filter((p) => p.outcome === outcome) : everyone;
  const { rows, ...paging } = all ? { rows: kept, page: 1, pages: 1, total: kept.length } : page(kept, at, 24);
  return { ok: true, ...paging, lists: hit.length, similar: 0, outcomes: count(everyone), people: rows };
}

let ideas: Idea[] = [
  { id: "i1", position: "Finance Manager", text: "Search CIMA members' LinkedIn group first; most good ones are in apparel groups.", by: "Hasini", at: 0, helped: 3, mine: false },
];
export const sampleIdeas = (q: string) => ({ ok: true as const, ideas: ideas.filter((i) => has(q.split(/\s+/)[0] ?? "", i.position)) });
export const sampleAddIdea = (position: string, text: string) => {
  ideas = [{ id: `i${ideas.length + 1}`, position, text, by: "You", at: 0, helped: 0, mine: false }, ...ideas];
};

export function sampleBrowse(kind: BrowseKind, take: number, client?: string, check?: boolean): Browse {
  if (kind === "clients") {
    const clients = sampleOverview().topClients;
    return { ok: true, kind, total: clients.length, clients: clients.slice(0, take) };
  }
  if (kind === "lists") {
    const kept = LISTS.filter((l) => (!client || l.client === client) && (!check || l.check));
    return { ok: true, kind, total: kept.length, lists: kept.slice(0, take) };
  }
  return { ok: true, kind, total: total(LISTS), people: HUNTED.slice(0, take) };
}
