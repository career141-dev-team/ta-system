// Bold and underline on any words of the Snippets card, like Word (owner, 10 Dec 2026:
// "click any words, select, bold; click bold again and it goes"). A card text keeps its
// marks inside the string: **bold** and __underline__ (they can nest). Everything that
// only needs the words (caption, file name, the refine) reads plain().

export type Ch = { c: string; b: boolean; u: boolean };
export type Run = { t: string; b: boolean; u: boolean };

/** The text, one letter at a time, each with its marks. */
export function chars(s: string): Ch[] {
  const out: Ch[] = [];
  let b = false;
  let u = false;
  for (let i = 0; i < s.length; i++) {
    const two = s.slice(i, i + 2);
    if (two === "**") {
      b = !b;
      i++;
    } else if (two === "__") {
      u = !u;
      i++;
    } else out.push({ c: s[i], b, u });
  }
  return out;
}

export const plain = (s: string) => chars(s).map((x) => x.c).join("");

/** Letters back into one string: a mark is written where it starts and where it ends. */
export function unchars(cs: Ch[]): string {
  let out = "";
  let b = false;
  let u = false;
  const flip = (nb: boolean, nu: boolean) => {
    // Close the inner mark first and open the outer one first, so they nest.
    if (u && !nu) {
      out += "__";
      u = false;
    }
    if (b !== nb) {
      out += "**";
      b = nb;
    }
    if (u !== nu) {
      out += "__";
      u = nu;
    }
  };
  for (const x of cs) {
    flip(x.b, x.u);
    out += x.c;
  }
  flip(false, false);
  return out;
}

function runsOfChars(cs: Ch[]): Run[] {
  const runs: Run[] = [];
  for (const x of cs) {
    const last = runs.at(-1);
    if (last && last.b === x.b && last.u === x.u) last.t += x.c;
    else runs.push({ t: x.c, b: x.b, u: x.u });
  }
  return runs;
}

export const runs = (s: string): Run[] => runsOfChars(chars(s));

/** Every place `phrase` stands in the plain text (any case). */
function spans(s: string, phrase: string): [number, number][] {
  const p = plain(s).toLowerCase();
  const q = phrase.toLowerCase().trim();
  const out: [number, number][] = [];
  if (!q) return out;
  for (let at = p.indexOf(q); at >= 0; at = p.indexOf(q, at + q.length)) out.push([at, at + q.length]);
  return out;
}

export const has = (s: string, phrase: string) => spans(s, phrase).length > 0;

/** Bold (or underline) the phrase on or off, wherever it stands; the whole text when no phrase. */
export function mark(s: string, what: "b" | "u", on: boolean, phrase?: string): string {
  const cs = chars(s);
  const where: [number, number][] = phrase ? spans(s, phrase) : [[0, cs.length]];
  for (const [a, z] of where) for (let i = a; i < z; i++) cs[i][what] = on;
  return unchars(cs);
}

/** Put new words in place of the phrase; they take the marks of its first letter. */
export function replace(s: string, phrase: string, by: string): string {
  const cs = chars(s);
  // Right to left, so earlier places do not move.
  for (const [a, z] of spans(s, phrase).reverse()) {
    const m = cs[a] ?? { b: false, u: false };
    cs.splice(a, z - a, ...[...by].map((c) => ({ c, b: m.b, u: m.u })));
  }
  return unchars(cs).replace(/\s{2,}/g, " ").trim();
}

// ---- The card's text boxes: what each letter wears, to marked lines and back.

/** One text box's words as marked lines (**bold**, __underline__), from what each letter wears. */
export function toMarked(text: string, at: (i: number) => { b: boolean; u: boolean }): string[] {
  const lines: Ch[][] = [[]];
  let i = 0;
  for (const c of text) {
    if (c === "\n") lines.push([]);
    else lines.at(-1)!.push({ c, ...at(i) });
    i++;
  }
  return lines.map(unchars);
}

/** The bold and underlined stretches of marked lines, as positions in the joined text. */
export function marksOf(lines: string[]) {
  const text: string[] = [];
  const marks: { at: number; b: boolean; u: boolean }[] = [];
  let at = 0;
  for (const line of lines) {
    const cs = chars(line);
    cs.forEach((x, i) => {
      if (x.b || x.u) marks.push({ at: at + i, b: x.b, u: x.u });
    });
    text.push(cs.map((x) => x.c).join(""));
    at += cs.length + 1;
  }
  return { text: text.join("\n"), marks };
}
