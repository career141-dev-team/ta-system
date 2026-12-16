// The CV highlight marks (16 Dec 2026) - pure, so tests/uicvmarks.test.ts holds the rules.

export type CvMark = { page: number; rects: { x: number; y: number; w: number; h: number }[]; text: string; note?: string; by?: string; at: number };

const MAX_MARKS = 60;
const MAX_RECTS = 40;
const frac = (n: unknown) => (typeof n === "number" && Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : null);

/** Only what a mark can hold: kept inside the page, sized, at most 60 marks. Bad ones dropped. */
export function cleanMarks(raw: unknown, by: string, now: number): CvMark[] {
  if (!Array.isArray(raw)) return [];
  const out: CvMark[] = [];
  for (const m of raw.slice(0, MAX_MARKS)) {
    if (!m || typeof m !== "object") continue;
    const r = m as Record<string, unknown>;
    const page = typeof r.page === "number" && Number.isInteger(r.page) && r.page >= 1 && r.page <= 200 ? r.page : null;
    if (!page || !Array.isArray(r.rects)) continue;
    const rects = r.rects
      .slice(0, MAX_RECTS)
      .map((b) => {
        const o = (b ?? {}) as Record<string, unknown>;
        const [x, y, w, h] = [frac(o.x), frac(o.y), frac(o.w), frac(o.h)];
        return x === null || y === null || w === null || h === null || w <= 0 || h <= 0 ? null : { x, y, w, h };
      })
      .filter((b): b is CvMark["rects"][number] => !!b);
    if (!rects.length) continue;
    const text = typeof r.text === "string" ? r.text.trim().slice(0, 500) : "";
    const note = typeof r.note === "string" ? r.note.trim().slice(0, 300) : "";
    const at = typeof r.at === "number" && Number.isFinite(r.at) && r.at <= now ? r.at : now;
    out.push({ page, rects, text, ...(note ? { note } : {}), by: typeof r.by === "string" && r.by ? r.by.slice(0, 80) : by, at });
  }
  return out;
}
