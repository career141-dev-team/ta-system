"use client";

// The card itself, edited in place like Canva (owner, 11 Dec 2026: "drag and drop,
// select within a section and change the selected text, add points and text, without
// constraints"). Every text is its own box on a Fabric canvas: click to select, click
// again to type, drag to move, side handles re-wrap, corners scale. The picture on
// screen is the picture downloaded. Edits are kept in this browser, per job.

import { useEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ActiveSelection, cache, Canvas, classRegistry, FabricImage, Textbox, util, type FabricObject, type TextboxProps } from "fabric";
import { chars, mark, marksOf, plain, toMarked, unchars } from "./snippetMarks";
import {
  BIGGER, COLOURS, contactLine, emailIn, FACT_LABELS, FACT_ROLES, FONTS, INKS, LEVELS, paintGround, phoneIn, SMALLER,
  type Patch, type Snip,
} from "./snippetCard";

const K = 1080 / 660;
const KEPT = ["role", "pill", "dots", "light"];

/** A text box that may wear a white pill behind it, or a dot on each new line. */
class CardText extends Textbox {
  static type = "CardText";
  declare role?: string;
  declare pill?: boolean;
  declare dots?: boolean;
  /** The weight the box was made in: what bold goes back to when it is taken off. */
  declare light?: number;
  _renderBackground(ctx: CanvasRenderingContext2D) {
    if (this.pill) {
      const h = Math.max(35, this.height + 22);
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.roundRect(-this.width / 2 - 15, -h / 2, this.width + 30, h, 17.5);
      ctx.fill();
    }
    super._renderBackground(ctx);
  }
  _render(ctx: CanvasRenderingContext2D) {
    super._render(ctx);
    if (!this.dots) return;
    let top = -this.height / 2;
    for (let i = 0; i < this._textLines.length; i++) {
      const h = this.getHeightOfLine(i);
      // A dot where a point starts, not on the lines it wraps onto.
      if (this._textLines[i].length && (i === 0 || this.isEndOfWrapping(i - 1))) {
        ctx.fillStyle = this.fill as string;
        ctx.beginPath();
        ctx.arc(-this.width / 2 - 13, top + h / this.lineHeight / 2, this.fontSize * 0.15, 0, Math.PI * 2);
        ctx.fill();
      }
      top += h;
    }
  }
}
classRegistry.setClass(CardText);

const isText = (o: FabricObject | undefined): o is CardText => o instanceof CardText;
const HANDLES = { cornerStyle: "circle", cornerSize: 18, touchCornerSize: 44, transparentCorners: false, cornerColor: "#ffffff", cornerStrokeColor: "#165b42", borderColor: "#165b42", borderScaleFactor: 2, lockScalingFlip: true } as const;

function box(text: string, o: Partial<TextboxProps> & { role?: string; pill?: boolean; dots?: boolean }) {
  const t = new CardText(text, { originX: "left", originY: "top", fontFamily: "Poppins", fontWeight: 400, fill: "#000000", ...HANDLES, ...o } as Partial<TextboxProps>);
  t.light = Number(o.fontWeight ?? 400);
  tidy(t);
  return t;
}
/** A text box's handles: width from the sides, scale from the corners (height follows the words). */
function tidy(o: FabricObject) {
  o.set(HANDLES);
  o.setControlsVisibility({ mt: false, mb: false });
  o.objectCaching = false; // the pill and the dots are drawn outside the box
}
/** Shrunk once, as the card is first made, until it fits (a long real title ran off the card, 23 Nov). */
function fit(t: CardText, least: number, fits = () => t.textLines.length <= 1) {
  while (t.fontSize > least && !fits()) {
    t.set("fontSize", t.fontSize - 0.25);
    t.initDimensions();
  }
}

/** The points kept inside the panel (its foot is y 604). */
const fitPoints = (t: CardText) => fit(t, 8, () => t.top + t.height <= 608);

/** Marked lines (**bold**, __underline__) put into a box. Only the letters that change are
 *  touched, so a size, colour or font given by hand stays. */
function write(t: CardText, lines: string[]) {
  const { text, marks } = marksOf(lines);
  const old = Array.from(t.text);
  const next = Array.from(text);
  let from = 0;
  while (from < old.length && from < next.length && old[from] === next[from]) from++;
  let end = 0;
  while (end < old.length - from && end < next.length - from && old[old.length - 1 - end] === next[next.length - 1 - end]) end++;
  const fresh = next.slice(from, next.length - end);
  if (fresh.length || old.length - end > from) {
    // The new words wear what the first replaced letter wore (or its neighbour).
    const at = from < old.length - end ? from : Math.max(0, from - 1);
    const worn = t.getSelectionStyles(at, at + 1)[0] ?? {};
    if (old.length - end > from) t.removeChars(from, old.length - end);
    if (fresh.length) t.insertChars(fresh.join(""), fresh.map(() => ({ ...worn })), from);
    t.set("dirty", true);
    t.initDimensions();
  }
  const wanted = new Map(marks.map((m) => [m.at, m]));
  next.forEach((c, i) => {
    if (c === "\n") return;
    const now = t.getSelectionStyles(i, i + 1, true)[0] ?? {};
    const b = Number(now.fontWeight) >= 600 || now.fontWeight === "bold";
    const want = wanted.get(i);
    if (b !== !!want?.b) t.setSelectionStyles({ fontWeight: want?.b ? 700 : (t.light ?? 400) }, i, i + 1);
    if (!!now.underline !== !!want?.u) t.setSelectionStyles({ underline: !!want?.u }, i, i + 1);
  });
  t.initDimensions();
  t.setCoords();
  t.dirty = true;
}
/** The smallest size each one-line part shrinks to. */
const LEAST: Record<string, number> = { sector: 14, title1: 20, title2: 20, location: 7, company: 7, salary: 7, gender: 7, contact: 8 };
/** A box's words back as marked lines. */
function read(t: CardText | undefined): string[] {
  if (!t) return [""];
  // One entry for every position, line breaks included.
  const at = t.getSelectionStyles(0, t.text.length, true);
  return toMarked(t.text, (i) => ({ b: Number(at[i]?.fontWeight) >= 600 || at[i]?.fontWeight === "bold", u: !!at[i]?.underline }));
}

async function logoBox() {
  const logo = await FabricImage.fromURL("/career141-lockup.png").catch(() => null);
  if (!logo) return [];
  logo.set({ originX: "left", originY: "top", left: 57, top: 22, scaleX: 295 / logo.width, scaleY: 93 / logo.height, ...HANDLES });
  (logo as FabricImage & { role: string }).role = "logo";
  return [logo];
}

/** The card as designed, from the opening's words. */
async function build(s: Snip): Promise<FabricObject[]> {
  const font = { fontFamily: s.font };
  const lined = (text: string, o: Parameters<typeof box>[1]) => {
    const t = box("", { ...font, ...o });
    write(t, text.split("\n"));
    return t;
  };
  const level = box(LEVELS[s.level].pill.toUpperCase(), { ...font, role: "level", left: 401, top: 24, width: 237, fontSize: 18, fontWeight: 500, fill: "#ffffff", textAlign: "center", charSpacing: 94 });
  const sector = lined(s.sector, { role: "sector", left: 55, top: 149, width: 480, fontSize: 24, fontWeight: 500, fill: "#ffffff" });
  const title1 = lined(s.line1, { role: "title1", left: 57, top: 213, width: 560, fontSize: 42, fontWeight: 300, fill: INKS[s.ink] });
  const title2 = lined(s.line2, { role: "title2", left: 57, top: 258, width: 560, fontSize: 52.7, fontWeight: 300, fill: INKS[s.ink] });
  fit(title1, 20);
  fit(title2, 20);
  const facts = FACT_LABELS.map((label, i) => {
    const t = lined(`${label} : ${unchars(chars(s.facts[i]).map((c) => ({ ...c, b: true })))}`, { role: FACT_ROLES[i], pill: true, left: i % 2 ? 331 : 72, top: i < 2 ? 348 : 392, width: 219, fontSize: 11, padding: 12 });
    fit(t, 7);
    return t;
  });
  const requirements = lined(s.bullets.join("\n"), { role: "requirements", dots: true, left: 78, top: 453, width: 530, fontSize: 12.3, fill: "#ffffff", lineHeight: 1.85, padding: 6 });
  fitPoints(requirements);
  const contact = lined(contactLine(s.email, s.phone), { role: "contact", left: 55, top: 627, width: 590, fontSize: 15, fontWeight: 500 });
  fit(contact, 8);
  return [...(await logoBox()), level, sector, title1, title2, ...facts, requirements, contact];
}

export type CardApi = {
  /** A change from the chat, the level buttons or the polish. False when its box is no longer on the card. */
  apply: (p: Patch) => boolean;
  read: () => Snip;
  download: () => string;
  reset: () => void;
};

type Doc = { level: number; colour: number; source: string; objects: Record<string, unknown>[] };
type Sel = { any: boolean; text: boolean; family: string; size: number; colour: string; b: boolean; i: boolean; u: boolean; align: string };
const NONE: Sel = { any: false, text: false, family: "", size: 0, colour: "#000000", b: false, i: false, u: false, align: "" };

const loadFont = async (font: string) => {
  await Promise.all([300, 400, 500, 700].map((w) => document.fonts.load(`${w} 16px "${font}"`))).catch(() => {});
  cache.clearFontCache(font);
};

const TOOL = "flex h-8 min-w-8 items-center justify-center rounded-full px-2 text-small font-medium text-ink hover:bg-surface-2 disabled:opacity-35 disabled:hover:bg-transparent";
const ON = " bg-brand-soft text-brand";

/** A toolbar button. The press must not take the focus, or the selected words would be let go. */
function Btn({ name, on, disabled, onClick, children }: { name: string; on?: boolean; disabled: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button type="button" aria-label={name} title={name} aria-pressed={on || undefined} disabled={disabled} onMouseDown={(e) => e.preventDefault()} onClick={onClick} className={TOOL + (on ? ON : "")}>
      {children}
    </button>
  );
}

export default function SnippetCanvas({ apiRef, seed, storageKey, toolbar, label, onChange, onPhone, onStale }: {
  apiRef: RefObject<CardApi | null>;
  /** The opening's words; read once, as the card is made. */
  seed: Snip;
  storageKey: string;
  /** Where the toolbar is drawn, beside the card. */
  toolbar: HTMLElement | null;
  label: string;
  onChange: (s: Snip) => void;
  onPhone: (phone: string) => void;
  onStale: () => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [sel, setSel] = useState<Sel>(NONE);
  const [past, setPast] = useState({ undo: false, redo: false });
  const actions = useRef<{ style: (patch: Record<string, unknown>, tag?: string) => void; toggle: (what: "b" | "i" | "u") => void; grow: (by: number) => void; add: (dots: boolean) => void; copy: () => void; remove: () => void; step: (d: number) => void; key: (e: React.KeyboardEvent) => void } | null>(null);
  const calls = useRef({ onChange, onPhone, onStale });
  useEffect(() => {
    calls.current = { onChange, onPhone, onStale };
  });

  useEffect(() => {
    const at = host.current!;
    // Its own wrapper: tearing one editor down must not take the next one's canvas (dev mounts twice).
    const own = at.appendChild(Object.assign(document.createElement("div"), { className: "size-full" }));
    const el = own.appendChild(document.createElement("canvas"));
    const c = new Canvas(el, { width: 1080, height: 1080, enableRetinaScaling: false, preserveObjectStacking: true });
    c.setZoom(K);
    c.setDimensions({ width: "100%", height: "100%" }, { cssOnly: true });
    let dead = false;
    let loading = true;
    let level = seed.level;
    let colour = seed.colour;
    let phone = seed.phone;
    // The email and phone are the signed-in person's own, not the job's: a change there is not stale.
    const source = JSON.stringify({ ...seed, email: "", phone: "" });
    const history: string[] = [];
    let now = -1;
    let lastTag = "";
    let lastAt = 0;

    const texts = () => c.getObjects().filter(isText);
    const find = (role: string) => texts().find((t) => t.role === role);
    const ground = () => {
      const off = Object.assign(document.createElement("canvas"), { width: 1080, height: 1080 });
      const ctx = off.getContext("2d")!;
      ctx.scale(K, K);
      paintGround(ctx, colour);
      c.backgroundImage = new FabricImage(off, { originX: "left", originY: "top", scaleX: 1 / K, scaleY: 1 / K });
      c.requestRenderAll();
    };
    const doc = (): Doc => ({ level, colour, source, objects: c.getObjects().map((o) => (o as unknown as { toObject: (k: string[]) => Record<string, unknown> }).toObject(KEPT)) });
    const snip = (): Snip => {
      const contact = find("contact")?.text ?? "";
      return {
        level,
        colour,
        font: find("title2")?.fontFamily ?? seed.font,
        ink: Math.max(0, INKS.indexOf(String(find("title2")?.fill))),
        line1: read(find("title1")).join(" "),
        line2: read(find("title2")).join(" "),
        sector: read(find("sector")).join(" "),
        facts: FACT_ROLES.map((role, i) => {
          const line = read(find(role)).join(" ");
          const label = new RegExp(`^\\s*${FACT_LABELS[i]}\\s*:\\s*`).exec(plain(line))?.[0].length ?? 0;
          return unchars(chars(line).slice(label));
        }),
        bullets: read(find("requirements")).filter((l) => plain(l).trim()),
        email: emailIn(contact),
        phone: phoneIn(contact),
      };
    };
    const keep = () => {
      try {
        localStorage.setItem(storageKey, JSON.stringify(doc()));
      } catch {
        // Storage full or blocked: the card still works, it is only not kept.
      }
    };
    const arrows = () => setPast({ undo: now > 0, redo: now < history.length - 1 });
    /** Keep the card as it now is, as one step for Undo. Same `tag` in quick succession is one step. */
    const commit = (tag = "") => {
      if (dead || loading) return;
      const snap = JSON.stringify(doc());
      if (snap !== history[now]) {
        const joined = !!tag && tag === lastTag && Date.now() - lastAt < 800 && now > 0;
        history.splice(joined ? now : now + 1, Infinity, snap);
        if (history.length > 40) history.shift();
        now = history.length - 1;
        lastTag = tag;
        lastAt = Date.now();
      }
      keep();
      arrows();
      calls.current.onChange(snip());
    };

    const load = async (d: Doc) => {
      loading = true;
      const objects = (await util.enlivenObjects(d.objects)) as FabricObject[];
      await Promise.all([...new Set(objects.filter(isText).map((o) => o.fontFamily))].map(loadFont));
      if (dead) return;
      c.discardActiveObject();
      c.remove(...c.getObjects());
      for (const o of objects) {
        if (isText(o)) {
          tidy(o);
          o.initDimensions();
        } else o.set(HANDLES);
        c.add(o);
      }
      level = d.level;
      colour = d.colour;
      ground();
      loading = false;
    };
    const fresh = async () => {
      loading = true;
      await loadFont(seed.font);
      const objects = await build({ ...seed, phone });
      if (dead) return;
      c.discardActiveObject();
      c.remove(...c.getObjects());
      c.add(...objects);
      level = seed.level;
      colour = seed.colour;
      ground();
      loading = false;
      commit();
    };

    const setContact = (email: string, mobile: string) => {
      const t = find("contact");
      if (!t) return false;
      if (t.text !== contactLine(email, mobile)) {
        write(t, [contactLine(email, mobile)]);
        fit(t, LEAST.contact);
      }
      return true;
    };

    void (async () => {
      let saved: Doc | null = null;
      try {
        saved = JSON.parse(localStorage.getItem(storageKey) ?? "null") as Doc | null;
      } catch {}
      if (!saved?.objects) return fresh();
      await load(saved).catch(() => fresh());
      if (dead) return;
      // The mobile on your record wins over the one saved with the card.
      const kept = phoneIn(find("contact")?.text ?? "");
      if (seed.phone && kept !== seed.phone) setContact(emailIn(find("contact")?.text ?? "") || seed.email, seed.phone);
      commit();
      if (saved.source !== source) calls.current.onStale();
    })();

    // ---- The toolbar acts on the selected words, else on the selected boxes.
    const chosen = () => c.getActiveObjects().filter(isText);
    const look = (): Sel => {
      const t = chosen()[0];
      if (!t) return { ...NONE, any: !!c.getActiveObject() };
      const picked = t.isEditing && t.selectionStart !== t.selectionEnd;
      const one = (picked ? t.getSelectionStyles(t.selectionStart, t.selectionStart + 1, true)[0] : t) as unknown as CardText;
      const all = picked ? t.getSelectionStyles(t.selectionStart, t.selectionEnd, true) : [one];
      const every = (f: (x: CardText) => boolean) => all.every((x) => f(x as unknown as CardText));
      return {
        any: true,
        text: true,
        family: one.fontFamily,
        size: Math.round(one.fontSize * K * 2) / 2,
        colour: /^#[0-9a-f]{6}$/i.test(String(one.fill)) ? String(one.fill) : "#000000",
        b: every((x) => Number(x.fontWeight) >= 600 || x.fontWeight === "bold"),
        i: every((x) => x.fontStyle === "italic"),
        u: every((x) => !!x.underline),
        align: t.textAlign,
      };
    };
    const refresh = () => setSel(look());
    const restyle = (t: CardText, patch: Record<string, unknown>) => {
      if (t.isEditing && t.selectionStart !== t.selectionEnd) t.setSelectionStyles(patch, t.selectionStart, t.selectionEnd);
      else {
        // The whole box: what single letters wore gives way to it.
        for (const key of Object.keys(patch)) t.removeStyle(key as "fill");
        t.set(patch);
      }
      t.initDimensions();
      t.setCoords();
      t.dirty = true;
      c.requestRenderAll();
    };
    const done = (tag?: string) => {
      c.requestRenderAll();
      refresh();
      commit(tag);
    };
    const style = async (patch: Record<string, unknown>, tag?: string) => {
      if (typeof patch.fontFamily === "string") await loadFont(patch.fontFamily);
      for (const t of chosen()) restyle(t, patch);
      done(tag);
    };
    const toggle = (what: "b" | "i" | "u") => {
      const on = !look()[what];
      if (what === "i") return void style({ fontStyle: on ? "italic" : "normal" });
      if (what === "u") return void style({ underline: on });
      for (const t of chosen()) restyle(t, { fontWeight: on ? 700 : (t.light ?? 400) });
      done();
    };
    /** Size up or down by `by` PNG pixels (the selected words, each box, or every box). */
    const resize = (list: CardText[], by: number) => {
      for (const t of list) {
        const picked = t.isEditing && t.selectionStart !== t.selectionEnd;
        const size = picked ? (t.getSelectionStyles(t.selectionStart, t.selectionStart + 1, true)[0].fontSize ?? t.fontSize) : t.fontSize;
        restyle(t, { fontSize: Math.max(6 / K, size + by / K) });
      }
    };
    const place = (t: CardText) => {
      c.add(t);
      c.setActiveObject(t);
      t.enterEditing();
      t.selectAll();
      done();
    };
    const remove = () => {
      const list = c.getActiveObjects();
      if (!list.length) return;
      c.discardActiveObject();
      c.remove(...list);
      done();
    };
    const copy = async () => {
      const list = c.getActiveObjects();
      if (!list.length) return;
      c.discardActiveObject(); // so each box's place is its own again
      const twins = await Promise.all(
        list.map(async (o) => {
          const [t] = (await util.enlivenObjects([(o as unknown as { toObject: (k: string[]) => Record<string, unknown> }).toObject(KEPT)])) as FabricObject[];
          // A copy is the TA's own box: the chat keeps talking to the first one.
          (t as CardText).role = undefined;
          if (isText(t)) tidy(t);
          else t.set(HANDLES);
          t.set({ left: o.left + 12, top: o.top + 12 });
          return t;
        }),
      );
      c.add(...twins);
      c.setActiveObject(twins.length > 1 ? new ActiveSelection(twins, { canvas: c }) : twins[0]);
      done();
    };
    const step = async (d: number) => {
      const next = history[now + d];
      if (!next) return;
      now += d;
      await load(JSON.parse(next) as Doc);
      if (dead) return;
      lastTag = "";
      keep();
      arrows();
      refresh();
      calls.current.onChange(snip());
    };

    actions.current = {
      style: (patch, tag) => void style(patch, tag),
      toggle,
      grow: (by) => {
        resize(chosen(), by);
        done("size");
      },
      add: (dots) =>
        place(
          box(dots ? "First point\nSecond point" : "Your text", {
            fontFamily: find("title2")?.fontFamily ?? seed.font,
            left: 90, top: 200, width: 280, fontSize: 18,
            ...(dots ? { dots: true, lineHeight: 1.6 } : {}),
          }),
        ),
      copy: () => void copy(),
      remove,
      step: (d) => void step(d),
      key: (e) => {
        const o = c.getActiveObject();
        const k = e.key;
        if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === "d") {
          e.preventDefault();
          return void copy();
        }
        if (k === "Tab") {
          const all = c.getObjects();
          const next = all[(o ? all.indexOf(o) : e.shiftKey ? all.length : -1) + (e.shiftKey ? -1 : 1)];
          // Past either end, Tab leaves the card.
          if (!next) return void (c.discardActiveObject(), c.requestRenderAll());
          e.preventDefault();
          c.setActiveObject(next);
          return void c.requestRenderAll();
        }
        if (!o) return;
        if (k === "Delete" || k === "Backspace") {
          e.preventDefault();
          return remove();
        }
        if (k === "Escape") return void (c.discardActiveObject(), c.requestRenderAll());
        if (k === "Enter" && isText(o)) {
          e.preventDefault();
          o.enterEditing();
          return o.selectAll();
        }
        const by = e.shiftKey ? 10 : 2;
        const move = ({ ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, -by], ArrowDown: [0, by] } as Record<string, [number, number]>)[k];
        if (!move) return;
        // The arrows otherwise move between the opening's views.
        e.preventDefault();
        o.set({ left: o.left + move[0], top: o.top + move[1] });
        o.setCoords();
        c.requestRenderAll();
        commit("nudge");
      },
    };

    apiRef.current = {
      read: snip,
      apply: (p) => {
        let found = true;
        const current = snip();
        const set = (role: string, lines: string[], was: string[]) => {
          const t = find(role);
          if (!t) return void (found = false);
          if (lines.join("\n") === was.join("\n")) return;
          // A part that sat on one line stays on one line: longer or bolder words shrink to fit.
          const single = t.textLines.length === 1;
          write(t, lines);
          if (single && LEAST[role]) fit(t, LEAST[role]);
        };
        if (p.line1 !== undefined) set("title1", [p.line1], [current.line1]);
        if (p.line2 !== undefined) set("title2", [p.line2], [current.line2]);
        if (p.sector !== undefined) set("sector", [p.sector], [current.sector]);
        p.facts?.forEach((value, i) => {
          if (value === current.facts[i]) return;
          // A value typed fresh stays bold, as the one it replaces was.
          const worn = value === plain(value) ? mark(value, "b", true) : value;
          set(FACT_ROLES[i], [`${FACT_LABELS[i]} : ${worn}`], []);
        });
        if (p.bullets) {
          set("requirements", p.bullets, current.bullets);
          const t = find("requirements");
          if (t && p.bullets.length > current.bullets.length) fitPoints(t);
        }
        if (p.email !== undefined || p.phone !== undefined) {
          if (p.phone !== undefined) phone = p.phone;
          if (!setContact(p.email ?? (current.email || seed.email), p.phone ?? current.phone)) found = false;
        }
        if (p.level !== undefined) {
          level = p.level;
          find("level")?.set("text", LEVELS[level].pill.toUpperCase());
        }
        if (p.colour !== undefined) colour = p.colour;
        if (p.level !== undefined || p.colour !== undefined) ground();
        if (p.ink !== undefined) {
          for (const role of ["title1", "title2"]) {
            const t = find(role);
            if (t) restyle(t, { fill: INKS[p.ink] });
          }
        }
        if (p.body !== undefined) {
          const list = chosen().length ? chosen() : texts();
          if (p.body === BIGGER || p.body === SMALLER) resize(list, p.body === BIGGER ? 2 : -2);
          else for (const t of list) restyle(t, { fontSize: p.body / K });
        }
        if (p.font) {
          void loadFont(p.font).then(() => {
            if (dead) return;
            for (const t of texts()) restyle(t, { fontFamily: p.font });
            done();
          });
        }
        done();
        return found;
      },
      download: () => {
        c.discardActiveObject();
        c.renderAll();
        return c.toDataURL({ format: "png", multiplier: 1 });
      },
      reset: () => void fresh(),
    };

    c.on("selection:created", refresh);
    c.on("selection:updated", refresh);
    c.on("selection:cleared", refresh);
    c.on("text:selection:changed", refresh);
    c.on("text:editing:entered", refresh);
    c.on("text:changed", keep);
    c.on("mouse:down", () => {
      const o = c.getActiveObject();
      if (!(isText(o) && o.isEditing)) at.focus({ preventScroll: true });
    });
    c.on("object:modified", ({ target }) => {
      // A corner drag scales; keep it as a real size, so the toolbar's number is true.
      if (isText(target) && (target.scaleX !== 1 || target.scaleY !== 1)) {
        const k = target.scaleX;
        for (const line of Object.values(target.styles)) for (const s of Object.values(line)) if (s.fontSize) s.fontSize *= k;
        target.set({ fontSize: target.fontSize * k, width: target.width * k, scaleX: 1, scaleY: 1 });
        target.initDimensions();
        target.setCoords();
      }
      refresh();
      commit();
    });
    c.on("text:editing:exited", ({ target }) => {
      const t = target as CardText;
      if (!t.text.trim()) c.remove(t);
      else if (t.role === "contact") {
        const typed = phoneIn(t.text);
        if (typed && typed !== phone) {
          phone = typed;
          calls.current.onPhone(typed);
        }
      }
      refresh();
      commit();
    });

    // Ctrl+Z / Ctrl+Y (Ctrl+Shift+Z too, and Cmd on a Mac), as in Word (owner, 30 Nov 2026).
    // Not while typing, and only while this view is on screen - an opening keeps its other
    // views alive, hidden.
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || !at.offsetParent) return;
      const typing = c.getActiveObject();
      const letter = e.key.toLowerCase();
      // While typing on the card (or with a text box selected), Ctrl+B / I / U act on the selected words or box.
      const t = e.target as HTMLElement | null;
      const inInput = !!(t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)));
      if (isText(typing) && (typing.isEditing || !inInput) && (letter === "b" || letter === "i" || letter === "u")) {
        e.preventDefault();
        return toggle(letter);
      }
      if (inInput) return;
      const k = e.key.toLowerCase();
      const d = k === "z" && !e.shiftKey ? -1 : k === "y" || k === "z" ? 1 : 0;
      if (!d) return;
      e.preventDefault();
      void step(d);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      dead = true;
      window.removeEventListener("keydown", onKey);
      apiRef.current = null;
      void c.dispose();
      own.remove();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- one editor per job; the seed is read once
  }, [storageKey]);

  const run = () => actions.current!;
  const off = !sel.text;
  const alignFace = (d: string) => (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" className="size-4" aria-hidden="true">
      <path d={d} />
    </svg>
  );

  return (
    <>
      <div ref={host} tabIndex={0} role="application" aria-label={`${label}. Tab picks a box, Enter types in it, arrows move it, Delete removes it.`} onKeyDown={(e) => e.target === e.currentTarget && run().key(e)} className="absolute inset-0 rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-brand/40" />
      {toolbar &&
        createPortal(
          <div role="toolbar" aria-label="Text and boxes" className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-1">
              <select value={sel.family} disabled={off} aria-label="Font" onChange={(e) => run().style({ fontFamily: e.target.value })} className="h-8 rounded-full border border-border-strong bg-surface px-3 text-small text-ink disabled:opacity-35">
                {!sel.text && <option value="">Font</option>}
                {FONTS.map((f) => (
                  <option key={f}>{f}</option>
                ))}
              </select>
              <div className="flex items-center rounded-full border border-border-strong bg-surface">
                <Btn name="Smaller text" disabled={off} onClick={() => run().grow(-1)}>−</Btn>
                <input
                  key={sel.size}
                  defaultValue={sel.size || ""}
                  disabled={off}
                  inputMode="decimal"
                  aria-label="Text size"
                  onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
                  onBlur={(e) => {
                    const n = Number(e.target.value);
                    if (n >= 6 && n <= 300 && n !== sel.size) run().style({ fontSize: n / K });
                  }}
                  className="w-11 bg-transparent text-center text-small tabular-nums text-ink outline-none disabled:opacity-35"
                />
                <Btn name="Bigger text" disabled={off} onClick={() => run().grow(1)}>+</Btn>
              </div>
              <Btn name="Bold (Ctrl+B)" on={sel.b} disabled={off} onClick={() => run().toggle("b")}><b>B</b></Btn>
              <Btn name="Italic (Ctrl+I)" on={sel.i} disabled={off} onClick={() => run().toggle("i")}><i className="font-serif">I</i></Btn>
              <Btn name="Underline (Ctrl+U)" on={sel.u} disabled={off} onClick={() => run().toggle("u")}><u>U</u></Btn>
              <Btn name="Align left" on={sel.align === "left"} disabled={off} onClick={() => run().style({ textAlign: "left" })}>{alignFace("M4 6h16M4 12h10M4 18h13")}</Btn>
              <Btn name="Centre" on={sel.align === "center"} disabled={off} onClick={() => run().style({ textAlign: "center" })}>{alignFace("M4 6h16M7 12h10M5 18h14")}</Btn>
              <Btn name="Align right" on={sel.align === "right"} disabled={off} onClick={() => run().style({ textAlign: "right" })}>{alignFace("M4 6h16M10 12h10M7 18h13")}</Btn>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {[...INKS, ...COLOURS.map((x) => x.hex)].map((hex) => (
                <button key={hex} type="button" disabled={off} aria-label={`Text colour ${hex}`} onMouseDown={(e) => e.preventDefault()} onClick={() => run().style({ fill: hex })} style={{ background: hex }} className={"size-6 rounded-full border border-border-strong disabled:opacity-35 " + (sel.text && sel.colour === hex ? "ring-2 ring-brand ring-offset-1" : "")} />
              ))}
              <input type="color" value={sel.colour} disabled={off} aria-label="Any text colour" title="Any text colour" onChange={(e) => run().style({ fill: e.target.value }, "colour")} className="size-7 cursor-pointer bg-transparent disabled:opacity-35" />
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <Btn name="Add a text box" disabled={false} onClick={() => run().add(false)}>+ Text</Btn>
              <Btn name="Add points" disabled={false} onClick={() => run().add(true)}>+ Points</Btn>
              <Btn name="Duplicate (Ctrl+D)" disabled={!sel.any} onClick={() => run().copy()}>Duplicate</Btn>
              <Btn name="Delete (Del)" disabled={!sel.any} onClick={() => run().remove()}>Delete</Btn>
              <Btn name="Undo (Ctrl+Z)" disabled={!past.undo} onClick={() => run().step(-1)}>Undo</Btn>
              <Btn name="Redo (Ctrl+Y)" disabled={!past.redo} onClick={() => run().step(1)}>Redo</Btn>
            </div>
          </div>,
          toolbar,
        )}
    </>
  );
}
