// The shapes the Master Sheet door answers with (convex/ui/masterSheet.ts).
export type Refused = { ok: false; message: string };
export type Paging = { page: number; pages: number; total: number };
export type PastList = { id: string; position: string; client?: string; year?: number; people: number; check: boolean; similar?: boolean };
export type Row = { name: string; lists: number; people: number };
export type Overview = { ok: true; lists: number; people: number; clients: number; positions: number; check: number; byYear: Row[]; topClients: Row[]; topPositions: Row[] };
export type Search = { ok: true; people: number; similar: number; years: number[]; lists: PastList[] } & Paging;
export type Detail = { tab: string; k: string; v: string };
export type Person = { id: string; name?: string; title?: string; company?: string; comment?: string; tabs: string[]; details: Detail[]; hasLink: boolean; hasPhone: boolean };
export type OneList = { ok: true; list: PastList; tabs: { name: string; people: number; top: string[] }[]; people: Person[] } & Paging;
export type Found = { id: string; name?: string; title?: string; company?: string; comment?: string; lists: PastList[]; hasLink: boolean; hasPhone: boolean };
export type People = { ok: true; capped: boolean; people: Found[] } & Paging;
export type Saved = { ok: true; saved: { id: string; label: string; ask?: string; list?: PastList; at: number }[] };
