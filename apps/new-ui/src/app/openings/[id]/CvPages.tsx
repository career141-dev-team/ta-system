"use client";

import { cvHeaders } from "@/lib/backend";
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode } from "react";
import type { PDFDocumentProxy, PDFPageProxy, RenderTask, TextLayer } from "pdfjs-dist";
import { DUR, gsap } from "@/lib/gsap";

// One open document per file, kept while the page is open, so going back to a
// candidate shows their CV at once instead of fetching it again.
const docs = new Map<string, Promise<PDFDocumentProxy>>();

// pdf.js is loaded only when a CV is about to be shown, never with the board, and
// always with the worker shipped for its own version (as the TA System does). The
// worker is started once, up front, and every document shares it.
let lib: Promise<typeof import("pdfjs-dist")> | undefined;
const pdfjs = () =>
  (lib ??= import("pdfjs-dist").then((m) => {
    m.GlobalWorkerOptions.workerPort = new Worker(`/pdfjs/${m.version}/pdf.worker.min.mjs`, { type: "module" });
    return m;
  }));

// ponytail: at most 12 open documents (2 Dec 2026: kept for the whole visit, a long
// day held every CV opened and the page grew slower). The oldest one no viewer is
// showing is let go; a viewer counts itself in `users` while it is mounted.
const KEEP = 12;
const users = new Map<string, number>();
function letGoOld() {
  for (const old of docs.keys()) {
    if (docs.size <= KEEP) return;
    if (users.get(old)) continue;
    docs.get(old)?.then((d) => d.loadingTask.destroy()).catch(() => {});
    docs.delete(old);
    firsts.delete(old);
    texts.delete(old);
  }
}

let direct = true;
function openPdf(src: string) {
  let p = docs.get(src);
  if (p) {
    // Used again: newest, so the last to be let go.
    docs.delete(src);
    docs.set(src, p);
  } else {
    // An old-server CV (D6) goes with the person's session; one plain GET, no ranges.
    p = Promise.all([pdfjs(), cvHeaders(src)]).then(async ([m, httpHeaders]) => {
      // Straight from storage first (3 Dec 2026, measured live: a 1.77 MB CV took 6.5 s
      // through the old server, ~270 KB/s). R2 answers from Cloudflare's network and
      // serves ranges, so pdf.js reads only what page 1 needs. If storage refuses this
      // page (its CORS rule not set) the streamed route below is used, and not tried again.
      const headers = httpHeaders as Record<string, string>;
      if (direct && headers.Authorization) {
        try {
          const res = await fetch(`${src}&link=1`, { headers });
          const url = res.ok ? ((await res.json()) as { url?: string | null }).url : null;
          if (url) return await m.getDocument({ url, disableAutoFetch: true }).promise;
        } catch {
          direct = false;
        }
      }
      return m.getDocument({ url: src, httpHeaders, disableRange: true, disableStream: true }).promise;
    });
    docs.set(src, p);
    p.catch(() => docs.delete(src));
    letGoOld();
  }
  return p;
}

/** Some CVs on record are only the CV's text, stored as the file and labelled as a Word
 *  file (28 Nov 2026: "many CVs showing This CV could not be opened"). pdf.js cannot read
 *  them, so their words are shown instead. Null when the file is a real document. */
const plains = new Map<string, Promise<string | null>>();
function plainCv(src: string) {
  let p = plains.get(src);
  if (!p) {
    p = cvHeaders(src).then(async (headers) => {
      const res = await fetch(src, { headers });
      // Not remembered: a CV asked for while it was still being filed stayed "could
      // not be opened" until a refresh (1 Dec 2026).
      if (res.status === 403) {
        const msg = (await res.text().catch(() => "")).trim();
        const err = new Error(msg || "CV 403");
        (err as Error & { forbidden?: boolean }).forbidden = true;
        throw err;
      }
      if (!res.ok) throw new Error(`CV ${res.status}`);
      const b = new Uint8Array(await res.arrayBuffer());
      const head = String.fromCharCode(...b.slice(0, 4));
      // A real PDF, Word (zip) or old Word file that still failed: not text.
      if (head.startsWith("%PDF") || head.startsWith("PK") || (b[0] === 0xd0 && b[1] === 0xcf)) return null;
      return new TextDecoder().decode(b).replace(/\u00a0/g, " ").trim() || null;
    });
    plains.set(src, p);
    p.catch(() => plains.delete(src));
  }
  return p;
}

/** Gets a CV ready before it is asked for, so it opens with no wait: with no file,
 *  pdf.js and its worker (a hover on a card, the Scoops tab); with a file, that
 *  file too (the next scoop in the list). Safe to call again and again. */
export function warmPdf(src?: string) {
  (src ? openPdf(src) : pdfjs()).catch(() => {});
}

/** Page 1 of a CV drawn ahead, off screen, before anyone asks for it (a hover on its
 *  card), at about the width the big viewer gives it. The viewer shows it the moment
 *  it opens, so its opening motion never waits on drawing (owner, 17 Nov 2026: "it
 *  takes time and gets stuck"). One per file, kept while the page is open. */
const firsts = new Map<string, Promise<HTMLCanvasElement>>();
export function warmCv(src: string): Promise<unknown> {
  const had = firsts.get(src);
  if (had) return had;
  const p = openPdf(src).then(async (d) => {
    const page = await d.getPage(1);
    const base = page.getViewport({ scale: 1 });
    const vp = page.getViewport({ scale: ((window.innerWidth * 0.76) / base.width) * (window.devicePixelRatio || 1) });
    const c = document.createElement("canvas");
    c.width = Math.floor(vp.width);
    c.height = Math.floor(vp.height);
    await page.render({ canvas: c, viewport: vp }).promise;
    return c;
  });
  firsts.set(src, p);
  p.catch(() => firsts.delete(src));
  return p;
}

/** A CV got ready for a row the pointer rests on (2 Dec 2026: every row the pointer
 *  only passed over downloaded its whole CV, and the one clicked waited behind them).
 *  Starts after 120 ms on the same row, at most two at a time; leaving the row
 *  (`warmCancel`) or reaching another one drops the wait. `draw` also draws page 1. */
let hoverWait: ReturnType<typeof setTimeout> | undefined;
let warming = 0;
export function warmOnHover(src: string, draw = false) {
  clearTimeout(hoverWait);
  hoverWait = setTimeout(() => {
    if ((draw ? firsts : docs).has(src) || warming >= 2) return;
    warming++;
    (draw ? warmCv(src) : openPdf(src)).catch(() => {}).finally(() => warming--);
  }, 120);
}
export const warmCancel = () => clearTimeout(hoverWait);

/** A CV was added or replaced on this application (16 Dec 2026, owner: "after a refresh the
 *  old CV shows"): drop every copy kept under its address, so the next view reads the new
 *  file instead of the old one held for the visit. A viewer still open keeps its own. */
export function forgetCv(appId: string) {
  const mine = (k: string) => new URL(k, location.href).searchParams.get("app") === appId;
  for (const m of [docs, firsts, texts, plains] as Map<string, unknown>[]) for (const k of [...m.keys()]) if (mine(k)) m.delete(k);
}

/** The CV's words, read once per file (for "Ask AURA about this CV"). */
const texts = new Map<string, Promise<string>>();
export function cvText(src: string) {
  let t = texts.get(src);
  if (!t) {
    t = openPdf(src).then(
      async (d) => {
        const out: string[] = [];
        for (let n = 1; n <= d.numPages; n++) {
          const c = await (await d.getPage(n)).getTextContent();
          out.push(c.items.map((i) => ("str" in i ? i.str + (i.hasEOL ? "\n" : " ") : "")).join(""));
        }
        return out.join("\n");
      },
      async () => (await plainCv(src)) ?? Promise.reject(new Error("not a CV")),
    );
    texts.set(src, t);
    t.catch(() => texts.delete(src));
  }
  return t;
}

/**
 * A candidate's real CV file, page by page (owner, 12 Nov 2026: show the
 * candidate's own CV, not a designed stand-in; "the first page need to be showing
 * at one glance; if the CV has more pages, they will scroll").
 *
 * fit "page": every page is scaled so a WHOLE page fits the space, so the first
 * page is seen in one glance and later pages are a scroll away.
 * fit "width": pages fill the width, for the big viewer.
 *
 * Give it `key={src}` so a new file starts clean.
 */
export default function CvPages({
  src,
  fit,
  overlay,
  calm = 0,
  room = false,
  marks,
  onMarks,
}: {
  src: string;
  fit: "page" | "width";
  /** Laid over page 1 (the green box). */
  overlay?: ReactNode;
  /** Milliseconds to keep the page free first (an opening motion is running): page 1
   *  is shown from the copy drawn ahead if there is one, everything else is drawn after. */
  calm?: number;
  /** Space under the last page for a bar lying over the bottom (AURA's type bar). */
  room?: boolean;
  /** Yellow marks on the CV (16 Dec 2026), drawn under its words. */
  marks?: CvMark[];
  /** Given: selecting words on the CV shows a Highlight bar, and a mark clicked can be
   *  noted or taken off. Left out: the words can still be found (Ctrl+F) and copied. */
  onMarks?: (m: CvMark[]) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [doc, setDoc] = useState<PDFDocumentProxy | null>(null);
  const [failed, setFailed] = useState(false);
  const [failReason, setFailReason] = useState<string | null>(null);
  const [text, setText] = useState<string | null>(null);
  // Page 1 is on screen: until then the CV-shaped skeleton stands in for it.
  const [ready, setReady] = useState(false);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    let off = false;
    let again: ReturnType<typeof setTimeout> | undefined;
    // A CV just uploaded can be a few seconds behind its row: asked for again, five times.
    const load = (left: number) => {
      const fail = (err?: unknown) => {
        if (off) return;
        const forbidden = !!(err as { forbidden?: boolean } | null)?.forbidden;
        const msg = forbidden && err instanceof Error ? err.message : null;
        setFailReason(msg);
        setFailed(true);
        if (left && !forbidden) again = setTimeout(() => load(left - 1), 3000);
      };
      openPdf(src).then(
        (d) => !off && (setFailed(false), setFailReason(null), setDoc(d)),
        () => plainCv(src).then((t) => (t ? !off && (setFailed(false), setFailReason(null), setText(t)) : fail()), fail),
      );
    };
    load(5);
    users.set(src, (users.get(src) ?? 0) + 1);
    return () => {
      off = true;
      clearTimeout(again);
      users.set(src, (users.get(src) ?? 1) - 1);
    };
  }, [src]);

  // Follow the space it is given, so a page always fits after a resize. The first
  // size is taken at once, so the first page is not kept waiting.
  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let t: ReturnType<typeof setTimeout> | undefined;
    let first = true;
    const ro = new ResizeObserver(() => {
      clearTimeout(t);
      const take = () => setSize({ w: el.clientWidth, h: el.clientHeight });
      if (first) {
        first = false;
        take();
      } else t = setTimeout(take, 80);
    });
    ro.observe(el);
    return () => {
      clearTimeout(t);
      ro.disconnect();
    };
  }, []);

  // Every page is given its size first, read from the page itself, so nothing jumps
  // as pages arrive. The first page is drawn first, then the rest. Each is drawn off screen and copied in whole, so a resize never shows a
  // blank page. Sharp on high-density screens.
  const shown = useRef(false);
  const calmed = useRef(false);
  useEffect(() => {
    if (!doc || !size.w || !size.h || !box.current) return;
    const root = box.current;
    const tasks: RenderTask[] = [];
    const layers: TextLayer[] = [];
    let off = false;
    const ratio = window.devicePixelRatio || 1;
    const canvasOf = (n: number) => root.querySelector<HTMLCanvasElement>(`canvas[data-page="${n}"]`);
    // A fitted page fills the panel edge to edge, with no frame around it (owner,
    // 12 Nov 2026); Scoops then asked for the full width, no side gaps.
    const scaleOf = (page: PDFPageProxy) => {
      const base = page.getViewport({ scale: 1 });
      return fit === "page" ? Math.min(size.w / base.width, size.h / base.height) : size.w / base.width;
    };

    const draw = async (n: number) => {
      const page = await doc.getPage(n);
      const canvas = canvasOf(n);
      if (off || !canvas) return;
      const vp = page.getViewport({ scale: scaleOf(page) * ratio });
      const back = document.createElement("canvas");
      back.width = Math.floor(vp.width);
      back.height = Math.floor(vp.height);
      const task = page.render({ canvas: back, viewport: vp });
      tasks.push(task);
      try {
        await task.promise;
      } catch {
        return; // cancelled by a newer size
      }
      if (off) return;
      canvas.width = back.width;
      canvas.height = back.height;
      canvas.getContext("2d")?.drawImage(back, 0, 0);
      if (n === 1 && !shown.current) {
        shown.current = true;
        setReady(true);
        gsap.fromTo(root.querySelectorAll("canvas"), { opacity: 0 }, { opacity: 1, duration: DUR.fast });
      }
    };

    // ponytail: the later pages are drawn straight after the first, not when they
    // scroll near. A CV is one to three pages, and a "when seen" watcher left page 2
    // blank in a busy tab (12 Nov 2026). Draw on sight if CVs grow to tens of pages.
    (async () => {
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        const canvas = canvasOf(n);
        if (off) return;
        if (!canvas) continue;
        const vp = page.getViewport({ scale: scaleOf(page) });
        canvas.style.width = `${Math.floor(vp.width)}px`;
        canvas.style.height = `${Math.floor(vp.height)}px`;
      }
      // The CV's words, invisible over each page, as PDF viewers do (16 Dec 2026: Ctrl+F
      // searched the board behind the popup, never the CV, which is only a picture).
      // They also let the words be selected, copied and highlighted.
      const { TextLayer: Layer } = await pdfjs();
      for (let n = 1; n <= doc.numPages && !off; n++) {
        const page = await doc.getPage(n);
        const div = root.querySelector<HTMLDivElement>(`div[data-text="${n}"]`);
        if (off || !div) continue;
        const vp = page.getViewport({ scale: scaleOf(page) });
        div.replaceChildren();
        div.style.setProperty("--total-scale-factor", String(vp.scale));
        const layer = new Layer({ textContentSource: page.streamTextContent(), container: div, viewport: vp });
        layers.push(layer);
        layer.render().catch(() => {});
      }
      // Page 1 drawn ahead (warmCv): shown at once, scaled to fit. The rest - and a
      // sharp page 1 - wait until the opening motion is over, so it never stutters.
      // Only the first drawing waits; a later resize (full view) redraws at once.
      const wait = calm && !calmed.current ? calm : 0;
      calmed.current = true;
      const ready = firsts.get(src);
      if (wait && ready) {
        const pre = await ready.catch(() => null);
        const c1 = canvasOf(1);
        if (pre && c1 && !off) {
          c1.width = pre.width;
          c1.height = pre.height;
          c1.getContext("2d")?.drawImage(pre, 0, 0);
          if (!shown.current) {
            shown.current = true;
            setReady(true);
            gsap.set(root.querySelectorAll("canvas"), { opacity: 1 });
          }
        }
      }
      if (wait) await new Promise((r) => setTimeout(r, wait));
      for (let n = 1; n <= doc.numPages && !off; n++) await draw(n);
    })();
    return () => {
      off = true;
      tasks.forEach((t) => t.cancel());
      layers.forEach((l) => l.cancel());
    };
  }, [doc, size, fit, src, calm]);

  // The Highlight bar: shown only when words are selected on a page, or a mark is
  // clicked - a plain click shows nothing, as in a PDF viewer.
  const [bar, setBar] = useState<Bar | null>(null);
  const pick = (e: ReactPointerEvent<HTMLDivElement>, page: number) => {
    const box = e.currentTarget;
    if ((e.target as Element).closest("[data-markbar],[data-greenbox]")) return;
    // The browser settles the selection after the pointer is let go.
    setTimeout(() => {
      const at = box.getBoundingClientRect();
      const sel = getSelection();
      const range = sel && !sel.isCollapsed && sel.rangeCount ? sel.getRangeAt(0) : null;
      if (range && box.contains(range.commonAncestorContainer)) {
        const rects = [...range.getClientRects()]
          .filter((r) => r.width > 1 && r.height > 1)
          .map((r) => ({ x: (r.left - at.left) / at.width, y: (r.top - at.top) / at.height, w: r.width / at.width, h: r.height / at.height }));
        if (!rects.length) return setBar(null);
        const last = rects[rects.length - 1];
        // Marks the selection runs over can be taken off from the same bar.
        const over = (marks ?? []).flatMap((m, i) => (m.page === page && m.rects.some((r) => rects.some((s) => s.x < r.x + r.w && r.x < s.x + s.w && s.y < r.y + r.h && r.y < s.y + s.h)) ? [i] : []));
        return setBar({ page, x: last.x + last.w, y: last.y + last.h, rects, text: sel!.toString().trim(), over });
      }
      const x = (e.clientX - at.left) / at.width;
      const y = (e.clientY - at.top) / at.height;
      const hit = (marks ?? []).findIndex((m) => m.page === page && m.rects.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h));
      setBar(hit >= 0 ? { page, x, y, index: hit } : null);
    }, 0);
  };
  useEffect(() => {
    if (!bar) return;
    const away = (e: PointerEvent) => !(e.target as Element).closest?.("[data-pagebox]") && setBar(null);
    const key = (e: KeyboardEvent) => e.key === "Escape" && (e.stopPropagation(), setBar(null));
    addEventListener("pointerdown", away, true);
    addEventListener("keydown", key, true);
    return () => {
      removeEventListener("pointerdown", away, true);
      removeEventListener("keydown", key, true);
    };
  }, [bar]);

  return (
    // The big viewer shows its scrollbar and leaves room under the last page (1 Dec 2026:
    // the end of a CV sat under the screen's edge and its buttons, with no sign of more).
    <div ref={box} className={"h-full w-full overflow-y-auto " + (fit === "width" ? (room ? "pb-28" : "pb-6 max-md:pb-24") + " [scrollbar-width:thin]" : "[scrollbar-width:none] [&::-webkit-scrollbar]:hidden")}>
      {failed ? (
        <p className="flex h-full items-center justify-center px-6 text-center text-[max(0.9125rem,13px)] text-ink-2">{failReason || "This CV could not be opened."}</p>
      ) : text ? (
        // The CV's words only (no file of its own on record), on a page like a CV.
        <div className="mx-auto w-full whitespace-pre-wrap break-words rounded-sm bg-white p-[6%] text-[max(0.9rem,12.5px)] leading-relaxed text-ink shadow-float">
          {text}
        </div>
      ) : !doc ? (
        // Until the file is read: a page of the right shape, drawn as a CV with a shimmer.
        <CvSkeleton />
      ) : (
        <div className="relative flex flex-col items-center gap-3">
          {/* The file is read but page 1 is still being drawn: the same skeleton on top. */}
          {!ready && <CvSkeleton overlay />}
          {/* Every page sits in its own frame, so the green box, the marks and the words
              coming or going never rebuild the drawn page underneath them. */}
          {Array.from({ length: doc.numPages }, (_, i) => (
            <div key={i} data-pagebox={i + 1} className="relative" onPointerUp={onMarks ? (e) => pick(e, i + 1) : undefined}>
              <canvas
                data-page={i + 1}
                aria-label={`CV page ${i + 1} of ${doc.numPages}`}
                // Unseen until the first page is drawn; then all fade in together.
                style={{ opacity: 0 }}
                className="rounded-sm bg-white shadow-float"
              />
              {marks
                ?.filter((m) => m.page === i + 1)
                .flatMap((m, j) => m.rects.map((r, k) => (
                  <span
                    key={`${j}-${k}`}
                    aria-hidden="true"
                    style={{ left: `${r.x * 100}%`, top: `${r.y * 100}%`, width: `${r.w * 100}%`, height: `${r.h * 100}%` }}
                    className="pointer-events-none absolute rounded-[2px] bg-[#ffd84d]/55 mix-blend-multiply"
                  />
                )))}
              <div data-text={i + 1} className="textLayer" />
              {i === 0 && overlay}
              {bar && bar.page === i + 1 && onMarks && <MarkBar bar={bar} marks={marks ?? []} onMarks={onMarks} close={() => setBar(null)} />}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

/** A CV-shaped placeholder: name, title, contact line, then sections of lines, shimmering. */
function CvSkeleton({ overlay = false }: { overlay?: boolean }) {
  const bone = (cls: string) => <span aria-hidden="true" className={"shimmer block rounded-sm " + cls} />;
  const section = (lines: string[]) => (
    <div className="flex flex-col gap-2.5">
      {bone("h-4 w-1/4")}
      {lines.map((w, i) => (
        <span key={i} className="contents">
          {bone("h-3 " + w)}
        </span>
      ))}
    </div>
  );
  return (
    <div role="status" aria-label="Loading the CV" className={(overlay ? "absolute inset-x-0 top-0 z-10 " : "mx-auto ") + "flex w-full flex-col gap-6 rounded-sm bg-white p-[8%] shadow-float"} style={{ aspectRatio: "1 / 1.414" }}>
      <div className="flex flex-col gap-3">
        {bone("h-8 w-3/5")}
        {bone("h-4 w-2/5")}
        {bone("h-3 w-4/5")}
      </div>
      {section(["w-full", "w-[94%]", "w-[88%]"])}
      {section(["w-full", "w-[92%]", "w-full", "w-[70%]"])}
      {section(["w-full", "w-[86%]", "w-[60%]"])}
    </div>
  );
}

/** A yellow mark on the CV: the selected words' boxes on one page, as fractions of it. */
export type CvMark = { page: number; rects: { x: number; y: number; w: number; h: number }[]; text: string; note?: string; by?: string; at: number };
type Bar = { page: number; x: number; y: number } & ({ rects: CvMark["rects"]; text: string; over: number[]; index?: undefined } | { index: number; rects?: undefined });

/** The small bar beside a selection (Highlight, Highlight with a note) or a clicked mark
 *  (its note, Edit note, Remove). */
function MarkBar({ bar, marks, onMarks, close }: { bar: Bar; marks: CvMark[]; onMarks: (m: CvMark[]) => void; close: () => void }) {
  const mark = bar.index !== undefined ? marks[bar.index] : null;
  const over = bar.index === undefined ? bar.over : [];
  const [writing, setWriting] = useState<string | null>(null);
  const keep = (note: string) => {
    const n = note.trim().slice(0, 300);
    if (bar.rects) onMarks([...marks, { page: bar.page, rects: bar.rects, text: bar.text.slice(0, 500), ...(n ? { note: n } : {}), at: Date.now() }]);
    else if (bar.index !== undefined) onMarks(marks.map((m, i) => (i === bar.index ? { ...m, note: n || undefined } : m)));
    getSelection()?.removeAllRanges();
    close();
  };
  const btn = "rounded-sm px-2.5 py-1 text-caption font-medium text-ink-2 hover:bg-surface-2 hover:text-ink";
  return (
    <div
      data-markbar
      role="toolbar"
      aria-label="Highlight"
      style={{ left: `${Math.min(bar.x * 100, 70)}%`, top: `calc(${bar.y * 100}% + 6px)` }}
      className="absolute z-30 flex max-w-[min(26rem,90%)] flex-wrap items-center gap-1 rounded-md border border-border bg-surface p-1 shadow-float"
    >
      {writing !== null ? (
        <input
          autoFocus
          value={writing}
          maxLength={300}
          onChange={(e) => setWriting(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") keep(writing);
            if (e.key === "Escape") {
              e.stopPropagation();
              close();
            }
          }}
          onBlur={() => keep(writing)}
          placeholder="A short note, then Enter"
          className="w-56 rounded-sm bg-surface-2 px-2 py-1 text-caption text-ink outline-none"
        />
      ) : mark ? (
        <>
          {mark.note && <span className="max-w-56 px-2 py-1 text-caption text-ink">{mark.note}</span>}
          {mark.by && <span className="px-1 text-caption text-ink-3">by {mark.by.split(" ")[0]}</span>}
          <button type="button" onClick={() => setWriting(mark.note ?? "")} className={btn}>{mark.note ? "Edit note" : "Add note"}</button>
          <button type="button" onClick={() => (onMarks(marks.filter((_, i) => i !== bar.index)), close())} className={btn + " text-danger hover:bg-danger-soft hover:text-danger"}>Remove highlight</button>
        </>
      ) : (
        <>
          <button type="button" onClick={() => keep("")} className={btn + " flex items-center gap-1.5"}>
            <span aria-hidden="true" className="size-3 rounded-[3px] bg-[#ffd84d]" />
            Highlight
          </button>
          <button type="button" onClick={() => setWriting("")} className={btn}>Highlight + note</button>
          {over.length > 0 && (
            <button
              type="button"
              onClick={() => (onMarks(marks.filter((_, i) => !over.includes(i))), getSelection()?.removeAllRanges(), close())}
              className={btn + " text-danger hover:bg-danger-soft hover:text-danger"}
            >
              Remove highlight
            </button>
          )}
        </>
      )}
    </div>
  );
}
