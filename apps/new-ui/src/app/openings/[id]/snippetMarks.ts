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

// ---- The typing box on the card is a little rich-text box (contentEditable): HTML in, marks out.

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

/** One or more card texts as the box's HTML, one per line. */
export function toHtml(lines: string[]): string {
  return lines
    .map((l) => runs(l).map((r) => {
      let h = esc(r.t);
      if (r.u) h = `<u>${h}</u>`;
      if (r.b) h = `<b>${h}</b>`;
      return h;
    }).join("") || "<br>")
    .join("<br>");
}

/** The box's HTML back as card texts, one per line, with their marks. */
export function fromHtml(root: Node): string[] {
  const lines: Ch[][] = [[]];
  const walk = (n: Node, b: boolean, u: boolean) => {
    if (n.nodeType === 3) {
      for (const c of (n.textContent ?? "").replace(/ /g, " ")) lines.at(-1)!.push({ c, b, u });
      return;
    }
    if (n.nodeType !== 1) return;
    const el = n as HTMLElement;
    const tag = el.tagName;
    if (tag === "BR") return void lines.push([]);
    const weight = el.style?.fontWeight;
    const nb = b || tag === "B" || tag === "STRONG" || weight === "bold" || Number(weight) >= 600;
    const nu = u || tag === "U" || /underline/.test(el.style?.textDecoration ?? "");
    // A new block (Chrome's Enter makes a <div>) starts a new line.
    const block = tag === "DIV" || tag === "P";
    if (block && lines.at(-1)!.length) lines.push([]);
    el.childNodes.forEach((c) => walk(c, nb, nu));
  };
  root.childNodes.forEach((c) => walk(c, false, false));
  return lines.map((l) => unchars(l).trim()).filter((l, i, all) => l || i < all.length - 1);
}
