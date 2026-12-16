// AURA on the CV (owner, 16 Nov 2026: "not only chat - an agent: whatever the user
// wants done on the CV, it does, e.g. add the green box and put these details").
// The green box is the TA System's CAREER141 box on the Prepared CV
// (src/lib/preparedCv.ts + career141Box.ts there): a green-bordered box on page 1
// headed "CAREER141 CANDIDATE", then designation, company, current and expected
// salary, notice period and a "NOTE:-" list, empty lines left out; the TA drags it
// into place and sets its width (180 to 380 points on a 595-point page).
// Until the backend model is wired the agent reads plain commands; anything that is
// not a command is a question, answered off the CV's own text (cvAsk).
// Check: node "src/app/openings/[id]/cvAgent.check.ts"

export type BoxContent = {
  designation?: string;
  company?: string;
  currentSalary?: string;
  expectedSalary?: string;
  notice?: string;
  age?: string;
  /** Degree and school, one line (16 Dec 2026); printed as "EDUCATION - ...". */
  education?: string;
  /** Kept with the details; never printed in the box (owner, 11 Dec 2026). */
  gender?: string;
  /** Fields the TA adds by name on a card with no CV ("Visa status"...). */
  extra?: { name: string; value: string }[];
  notes: string[];
};
/** Where the box sits on page 1, in % of the page: left, top, width. */
export type Box = { x: number; y: number; w: number; content: BoxContent };

/** A page's size, and a box position as the TA System saves it, both in points. */
export type Page = { width: number; height: number };
export type Saved = { x: number; y: number; width?: number };
export const toSaved = (b: Box, p: Page) => ({ x: (b.x * p.width) / 100, y: (b.y * p.height) / 100, width: (b.w * p.width) / 100 });
export const fromSaved = (at: Saved, p: Page, content: BoxContent): Box => ({
  x: (at.x / p.width) * 100,
  y: (at.y / p.height) * 100,
  w: ((at.width ?? 260) / p.width) * 100,
  content,
});

const PAGE = 595; // an A4 page in points, as the TA System lays the box out
export const MIN_W = (180 / PAGE) * 100;
export const MAX_W = (380 / PAGE) * 100;
const START_W = (260 / PAGE) * 100;
const clampW = (w: number) => Math.min(MAX_W, Math.max(MIN_W, w));
const clampXY = (b: Box): Box => ({ ...b, x: Math.min(Math.max(2, b.x), 98 - b.w), y: Math.min(Math.max(1.5, b.y), 85) });

/** The box's lines, as the TA System writes them. */
export function boxLines(c: BoxContent): string[] {
  const l = ["CAREER141 CANDIDATE"];
  if (c.designation) l.push(`CURRENT DESIGNATION - ${c.designation}`);
  if (c.company) l.push(`CURRENT COMPANY - ${c.company}`);
  if (c.currentSalary) l.push(`CURRENT SALARY - ${c.currentSalary}`);
  if (c.expectedSalary) l.push(`EXPECTED SALARY - ${c.expectedSalary}`);
  if (c.notice) l.push(`NOTICE PERIOD - ${c.notice}`);
  if (c.age) l.push(`AGE - ${c.age}`);
  if (c.education) l.push(`EDUCATION - ${c.education}`);
  for (const e of c.extra ?? []) if (e.value) l.push(`${e.name.toUpperCase()} - ${e.value}`);
  // The notes' own marks (==highlight==, **bold**) are for the email; the box prints the words.
  if (c.notes.length) l.push("NOTE:-", ...c.notes.map((n) => `- ${n.replace(/==([^=]+)==/g, "$1").replace(/\*\*([^*]+)\*\*/g, "$1")}`));
  return l;
}

/** One note as typed, made into the notes it holds (QA 11 Dec 2026: "note x / y", or two
 *  lines, or two details with a gap, went in as one note). A new line, a slash with a
 *  space beside it, a bullet or a gap of two spaces starts a new note; "- " in front goes. */
export function splitNote(s: string): string[] {
  return s
    .split(/\n|\s\/|\/\s|\s*[•·]\s*|\s{2,}/)
    .map((n) => n.replace(/^\s*(?:[-*–>]+|\d+[.)])\s*/, "").trim())
    .filter(Boolean);
}
export const tidyNotes = (c: BoxContent): BoxContent => ({ ...c, notes: c.notes.flatMap(splitNote) });

const LINE_KEYS: [string, keyof Omit<BoxContent, "notes" | "extra">][] = [
  ["CURRENT DESIGNATION", "designation"],
  ["CURRENT COMPANY", "company"],
  ["CURRENT SALARY", "currentSalary"],
  ["EXPECTED SALARY", "expectedSalary"],
  ["NOTICE PERIOD", "notice"],
  ["AGE", "age"],
  ["EDUCATION", "education"],
];
/** The box as the TA typed it in place, read back into its details: "LABEL - value"
 *  lines, and everything under "NOTE:-" a note each. A line taken out empties its detail. */
export function fromLines(text: string, was: BoxContent): BoxContent {
  const out: BoxContent = { notes: [], ...(was.gender ? { gender: was.gender } : {}) };
  const extra: { name: string; value: string }[] = [];
  let inNotes = false;
  for (const raw of text.split("\n")) {
    const l = raw.trim();
    if (!l || /^CAREER141 CANDIDATE$/i.test(l)) continue;
    if (/^NOTES?\s*:?-?$/i.test(l)) {
      inNotes = true;
      continue;
    }
    if (inNotes) {
      out.notes.push(...splitNote(l));
      continue;
    }
    const m = l.match(/^([^-:]+?)\s*[-:]\s*(.*)$/);
    const key = m && LINE_KEYS.find(([label]) => label === m[1].trim().toUpperCase());
    if (m && key) out[key[1]] = m[2].trim() || undefined;
    else if (m) {
      const name = (was.extra ?? []).find((e) => e.name.toUpperCase() === m[1].trim().toUpperCase())?.name ?? m[1].trim();
      extra.push({ name, value: m[2].trim() });
    } else out.notes.push(...splitNote(l));
  }
  // Fields added by name and left empty are kept, as the details below the CV show them.
  for (const e of was.extra ?? []) if (!e.value && !extra.some((x) => x.name === e.name)) extra.push(e);
  if (extra.length) out.extra = extra;
  return out;
}

// The details a TA names in a sentence: "expected salary 600k, notice 1 month".
const FIELDS: [keyof Omit<BoxContent, "notes">, RegExp][] = [
  ["currentSalary", /current\s+(?:salary|pay|package)/],
  ["expectedSalary", /expect(?:ed|ing)?\s+(?:salary|pay|package)|expected/],
  ["notice", /notice(?:\s+period)?/],
  ["designation", /designation|title|position|role/],
  ["company", /company|employer|works?\s+at/],
  ["age", /\bage\b/],
];
const LABEL: Record<string, string> = {
  currentSalary: "current salary",
  expectedSalary: "expected salary",
  notice: "notice period",
  designation: "designation",
  company: "company",
  age: "age",
};

function readDetails(text: string): Partial<BoxContent> {
  const out: Partial<BoxContent> = {};
  let inNotes = false;
  for (const part of text.split(/,|;|\n|\band\b(?=\s+(?:current|expected|notice|designation|company|title|note))/i)) {
    const p = part.trim();
    const low = p.toLowerCase();
    const note = low.match(/\bnote[s]?\s*(?:[:=-]|to say|that|is)?\s*(.+)/i);
    if (note) {
      inNotes = true;
      out.notes = [...(out.notes ?? []), ...splitNote(p.slice(p.length - note[1].length))];
      continue;
    }
    for (const [key, re] of FIELDS) {
      const m = low.match(re);
      if (!m) continue;
      const v = p
        .slice((m.index ?? 0) + m[0].length)
        .replace(/^\s*(?:is|=|:|-|to|as|of|at)\s*/i, "")
        .trim();
      if (v) (out as Record<string, string>)[key] = v;
      inNotes = false;
      break;
    }
    // After "note ...", the next lines that name no detail are more notes (QA 11 Dec 2026).
    if (inNotes && p && !FIELDS.some(([, re]) => re.test(low))) out.notes = [...(out.notes ?? []), ...splitNote(p)];
  }
  return out;
}

/** `asked`: no command was read, so the reply is only a guess off the CV's text -
 *  signed in, AURA (Haiku) answers instead (D11 item 4). */
const ORDINAL: Record<string, number> = { first: 1, second: 2, third: 3, fourth: 4, fifth: 5 };

export type AgentResult = { box: Box | null; reply: string; asked?: true };

export function runAgent(input: string, box: Box | null, start: BoxContent, cvText: string): AgentResult {
  const say = input.trim();
  const q = say.toLowerCase();
  const isBox = /\b(green\s+)?box\b|career141/.test(q);
  const nudge = /\bbit|little|slightly\b/.test(q) ? 3 : 0;

  // Take it off.
  if ((isBox || /^(remove|delete|clear|hide)\s+(it|this)$/.test(q)) && /\b(remove|delete|take (?:it )?off|clear|hide|get rid of)\b/.test(q) && !/note/.test(q)) {
    return box ? { box: null, reply: "Took the green box off the CV. Say “undo” to bring it back." } : { box: null, reply: "There is no green box on this CV yet." };
  }

  // Put it on, with what the desk holds plus anything said.
  if (/\b(add|put|place|create|insert|make|show)\b/.test(q) && isBox && !box) {
    const said = readDetails(say.replace(/^.*?\bbox\b\s*(?:with|and put|showing|having|:)?/i, ""));
    const content: BoxContent = { ...start, ...said, notes: [...start.notes, ...(said.notes ?? [])] };
    const next: Box = { x: 98 - START_W - 2, y: 3, w: START_W, content };
    const lines = boxLines(content).filter((l, i) => i > 0 && l !== "NOTE:-").length;
    return {
      box: next,
      reply: lines
        ? `Added the green box at the top right of page 1 with ${lines} detail${lines === 1 ? "" : "s"}. Drag it to move it, or tell me where.`
        : "Added the green box, but nothing is on record for it yet. Tell me the details - e.g. “expected salary 550k, notice 1 month”.",
    };
  }

  if (!box && (isBox || /\b(move|wider|narrower|bigger|smaller|note)\b/.test(q)))
    return { box: null, reply: "There is no green box yet. Say “add the green box” first." };

  if (box) {
    // Where it goes.
    const place: [RegExp, Partial<Box>][] = [
      [/top\s*right|right\s*top/, { x: 98 - box.w, y: 3 }],
      [/top\s*left|left\s*top/, { x: 2, y: 3 }],
      [/bottom\s*right/, { x: 98 - box.w, y: 80 }],
      [/bottom\s*left/, { x: 2, y: 80 }],
      [/\b(middle|cent(?:er|re))\b/, { x: 50 - box.w / 2, y: 40 }],
    ];
    if (/\b(move|put|place|drag|shift|send)\b/.test(q) || /^(up|down|left|right)\b/.test(q)) {
      for (const [re, at] of place) if (re.test(q)) return { box: clampXY({ ...box, ...at }), reply: "Moved the green box." };
      const step = nudge || 8;
      const d: Partial<Box> = /\bup\b/.test(q)
        ? { y: box.y - step }
        : /\bdown\b|bottom/.test(q)
          ? { y: /bottom/.test(q) && !nudge ? 80 : box.y + step }
          : /\bleft\b/.test(q)
            ? { x: /\bleft\b/.test(q) && !nudge && /\bto the left|left side|left edge\b/.test(q) ? 2 : box.x - step }
            : /\bright\b/.test(q)
              ? { x: /\bto the right|right side|right edge\b/.test(q) && !nudge ? 98 - box.w : box.x + step }
              : /\btop\b/.test(q)
                ? { y: 3 }
                : {};
      if (Object.keys(d).length) return { box: clampXY({ ...box, ...d }), reply: "Moved the green box." };
    }
    // How wide.
    if (/\b(wider|bigger|larger|widen)\b/.test(q)) {
      const w = clampW(box.w + (nudge || 6));
      return { box: clampXY({ ...box, w }), reply: w === box.w ? "It is already as wide as it goes (380 points)." : "Made the green box wider." };
    }
    if (/\b(narrower|smaller|thinner)\b/.test(q)) {
      const w = clampW(box.w - (nudge || 6));
      return { box: clampXY({ ...box, w }), reply: w === box.w ? "It is already as narrow as it goes (180 points)." : "Made the green box narrower." };
    }
    // Notes.
    if (/\b(clear|remove|delete|take out|drop)\b.*\bnotes?\b/.test(q)) {
      // One note when the words name it (QA 11 Dec 2026: "remove the notes" took them
      // all when one was meant): the last / first / second note, note 2, or its words.
      const notes = box.content.notes;
      const nth = q.match(/\b(last|first|second|third|fourth|fifth|\d+)(?:st|nd|rd|th)?\s+notes?\b|\bnotes?\s+(?:no\.?\s*)?(\d+)\b/);
      const words = ORDINAL[nth?.[1] ?? ""] ?? (nth?.[2] ? Number(nth[2]) : nth?.[1] && /^\d+$/.test(nth[1]) ? Number(nth[1]) : undefined);
      const at = nth?.[1] === "last" ? notes.length - 1 : words !== undefined ? words - 1 : -1;
      const named = q.match(/\bnotes?\s*(?:that says|saying|about|:|-)?\s*["“]?([^"”]{3,})["”]?$/)?.[1]?.trim();
      const byText = at < 0 && named && !/^(all|the|them|everything)$/.test(named) ? notes.findIndex((n) => n.toLowerCase().includes(named)) : -1;
      const one = at >= 0 && at < notes.length ? at : byText;
      if (one >= 0)
        return { box: { ...box, content: { ...box.content, notes: notes.filter((_, i) => i !== one) } }, reply: `Took the note “${notes[one]}” out. Say “undo” to bring it back.` };
      if (!/\b(all|every|the notes|notes)\b/.test(q) && notes.length > 1)
        return { box, reply: `Which note? Say “remove the last note”, “remove note 2”, or “remove all notes”.` };
      return { box: { ...box, content: { ...box.content, notes: [] } }, reply: "Took the notes out of the box. Say “undo” to bring them back." };
    }
    // A detail named: change it, or add it. Plain details with no verb count too
    // ("expected salary 550k, notice 1 month" - 10 Dec 2026, a card with no CV is
    // filled this way); a question ("what is the notice period?") is never read as one.
    const asking = /\?\s*$|^(what|how|who|which|when|where|why|does|do|is|are|can|tell)\b/.test(q);
    if (/\b(set|change|update|make|put|add|write|replace|edit)\b/.test(q) || /\bnote\b/.test(q) || !asking) {
      const said = readDetails(say.replace(/^.*?\b(set|change|update|make|put|add|write|replace|edit)\b\s*(?:the\s+)?/i, ""));
      const keys = Object.keys(said).filter((k) => k !== "notes");
      if (keys.length || said.notes?.length) {
        const content = { ...box.content, ...said, notes: [...box.content.notes, ...(said.notes ?? [])] };
        const what = [...keys.map((k) => LABEL[k]), ...(said.notes?.length ? ["a note"] : [])].join(", ");
        return { box: { ...box, content }, reply: `Put ${what} in the green box.` };
      }
    }
    if (/\b(remove|delete|take out|clear)\b/.test(q)) {
      for (const [key, re] of FIELDS)
        if (re.test(q)) {
          const content = { ...box.content };
          delete content[key];
          return { box: { ...box, content }, reply: `Took ${LABEL[key]} out of the green box.` };
        }
    }
  }

  return { box, reply: askCv(cvText, say), asked: true };
}

// "Ask about this CV" (owner, 16 Nov 2026: no separate candidate page - the card
// shows the details, and in the CV a TA can ask what they want). Until the backend
// model is wired, the answer is read straight off the CV's own text: an email,
// a phone number, the years, or the lines that share the most words with the
// question. It never makes anything up: nothing found says so.

const STOP = new Set(
  "a an the is are was were do does did has have had what which who whom how when where why tell me about this cv candidate they them their he she his her of in on at to for with and or any please give show list does".split(" "),
);

const words = (s: string) => s.toLowerCase().match(/[a-z0-9+#/.]+/g)?.map((w) => w.replace(/\.$/, "")).filter((w) => w.length > 1 && !STOP.has(w)) ?? [];

// A few everyday words a TA asks with, and the words a CV uses for them.
const ALSO: Record<string, string[]> = {
  degree: ["education", "bsc", "msc", "mba", "university", "diploma", "degree"],
  study: ["education", "university", "degree"],
  qualification: ["education", "degree", "certificate", "diploma"],
  job: ["experience", "role", "present", "current"],
  work: ["experience", "role", "present"],
  salary: ["salary", "lkr", "package", "remuneration"],
  notice: ["notice"],
  language: ["english", "sinhala", "tamil", "language"],
};

/** A word and its plain stem, so "skills" finds "skill" and "designing" finds "design". */
const stem = (w: string) => w.replace(/(ing|ed|es|s)$/, "");

export function askCv(text: string, question: string): string {
  const q = question.toLowerCase();
  const flat = text.replace(/\s+/g, " ").trim();
  if (!flat) return "I could not read any text in this CV. It may be a scanned picture.";

  if (/e-?mail/.test(q)) {
    const m = flat.match(/[\w.+-]+@[\w-]+\.[\w.]+/);
    return m ? `Email on the CV: ${m[0]}` : "There is no email on this CV.";
  }
  if (/phone|number|mobile|contact/.test(q)) {
    const m = flat.match(/\+?\d[\d ()-]{7,}\d/);
    return m ? `Phone on the CV: ${m[0].trim()}` : "There is no phone number on this CV.";
  }
  if (/how (many|long)|years|experience/.test(q)) {
    const m = flat.match(/\d+\+?\s*(?:years?|yrs)[^.]{0,60}/i);
    if (m) return `The CV says: “${m[0].trim()}”`;
  }

  const want = words(question).flatMap((w) => [w, ...(ALSO[w] ?? ALSO[stem(w)] ?? [])]).map(stem);
  if (!want.length) return "Ask about something in the CV - for example their skills, last job, education or notice period.";
  const lines = flat.split(/(?<=[.!?•])\s+|\s{2,}|\s•\s/).map((l) => l.trim()).filter((l) => l.length > 3);
  const scored = lines
    .map((l, i) => ({ l, i, n: new Set(words(l).map(stem).filter((w) => want.includes(w))).size }))
    .filter((x) => x.n > 0)
    .sort((a, b) => b.n - a.n || a.i - b.i)
    .slice(0, 3)
    .sort((a, b) => a.i - b.i);
  if (!scored.length) return "I could not find that in this CV.";
  return "From the CV:\n" + scored.map((x) => "• " + (x.l.length > 220 ? x.l.slice(0, 217) + "…" : x.l)).join("\n");
}
