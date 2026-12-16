/**
 * Highlight / Bold on words in the green box notes (16 Dec 2026). The marks are the
 * email's own (==highlight==, **bold**); pressing the button on words already marked
 * takes the mark off, so a highlight can be removed the way it was put on.
 */
type Mark = "==" | "**";

/** The words a..b sit inside this mark: the marks just outside them, or selected with them. */
export function isMarked(t: string, a: number, b: number, m: Mark): boolean {
  const w = t.slice(a, b);
  if (w.startsWith(m) && w.endsWith(m) && w.length >= 2 * m.length) return true;
  return t.slice(Math.max(0, a - m.length), a) === m && t.slice(b, b + m.length) === m;
}

export function toggleMark(t: string, a: number, b: number, m: Mark): string {
  const w = t.slice(a, b);
  if (w.startsWith(m) && w.endsWith(m) && w.length >= 2 * m.length) return t.slice(0, a) + w.slice(m.length, -m.length) + t.slice(b);
  if (isMarked(t, a, b, m)) return t.slice(0, a - m.length) + w + t.slice(b + m.length);
  return t.slice(0, a) + m + w + m + t.slice(b);
}
