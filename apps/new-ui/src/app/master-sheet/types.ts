// The shapes the Master Sheet door answers with (convex/ui/masterSheet.ts).
export type Refused = { ok: false; message: string };
export type Paging = { page: number; pages: number; total: number };
export type Outcome = "interested" | "cv" | "not" | "noAnswer" | "unknown";
export type Outcomes = Record<Outcome, number>;
export type PastList = { id: string; position: string; client?: string; year?: number; people: number; check: boolean; similar?: boolean; why?: string; outcomes?: Outcomes };
export type Row = { name: string; lists: number; people: number };
export type Overview = { ok: true; lists: number; people: number; clients: number; positions: number; check: number; byYear: Row[]; topClients: Row[]; topPositions: Row[] };
export type Search = { ok: true; people: number; similar: number; years: number[]; lists: PastList[] } & Paging;
export type Detail = { tab: string; k: string; v: string };
export type Person = { id: string; name?: string; title?: string; company?: string; comment?: string; tabs: string[]; details: Detail[]; outcome: Outcome; usedBy?: string; hasLink: boolean; hasPhone: boolean };
export type OneList = { ok: true; list: PastList; tabs: { name: string; people: number; top: string[] }[]; outcomes: Outcomes; people: Person[] } & Paging;
/** One of my openings, to take old prospects for. */
export type MyOpening = { id: string; title: string; client: string };
export type Used = { ok: true; url?: string; phone?: string; name?: string; opening: string; added: string } | Refused;
export type Found = { id: string; name?: string; title?: string; company?: string; comment?: string; lists: PastList[]; hasLink: boolean; hasPhone: boolean };
export type People = { ok: true; capped: boolean; people: Found[] } & Paging;
export type Saved = { ok: true; saved: { id: string; label: string; ask?: string; list?: PastList; at: number }[] };
/** One person headhunted before, with every old list they were on. */
export type HuntedPerson = {
  id: string; name?: string; title?: string; company?: string; url?: string; phone?: string; comment?: string;
  details: Detail[]; outcome: Outcome; candidateId?: string;
  lists: { id: string; position: string; client?: string; year?: number; tabs: string[]; why: string }[];
};
export type Hunted = { ok: true; lists: number; similar: number; outcomes: Outcomes; people: HuntedPerson[] } & Paging;
export type Idea = { id: string; position: string; text: string; by: string; at: number; helped: number; mine: boolean };
export type Ideas = { ok: true; ideas: Idea[] };
/** What a number on the warehouse opens to; `take` grows with "Load more". */
export type Browse =
  | { ok: true; kind: "lists"; total: number; lists: PastList[] }
  | { ok: true; kind: "clients"; total: number; clients: Row[] }
  | { ok: true; kind: "people"; total: number; people: HuntedPerson[] };
export type BrowseKind = Browse["kind"];
