"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { door, useDoorAction } from "@/lib/backend";

type Rec = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: (e: { results: ArrayLike<{ 0: { transcript: string } }> }) => void;
  onend: () => void;
  onerror: (e: { error: string }) => void;
  start: () => void;
  stop: () => void;
};

let ctx: AudioContext | null = null;
/** A short soft two-note blip: rising to start, falling to stop. Made in the browser, no file. */
function blip(up: boolean) {
  try {
    ctx ??= new AudioContext();
    const t = ctx.currentTime;
    (up ? [660, 880] : [880, 560]).forEach((hz, i) => {
      const o = ctx!.createOscillator();
      const g = ctx!.createGain();
      o.type = "sine";
      o.frequency.value = hz;
      g.gain.setValueAtTime(0.0001, t + i * 0.09);
      g.gain.exponentialRampToValueAtTime(0.08, t + i * 0.09 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.09 + 0.12);
      o.connect(g).connect(ctx!.destination);
      o.start(t + i * 0.09);
      o.stop(t + i * 0.09 + 0.14);
    });
  } catch {
    // no audio here: stay silent
  }
}

/** The "Undo" offered after a tidy-up (drawn once, by app/SpeechUndo.tsx). */
export type Undo = { n: number; run: () => void } | null;
let undo: Undo = null;
const watchers = new Set<() => void>();
export const speechUndo = {
  get: () => undo,
  watch: (f: () => void) => {
    watchers.add(f);
    return () => void watchers.delete(f);
  },
  set: (u: Undo) => {
    undo = u;
    watchers.forEach((f) => f());
  },
};

/** Stops whichever mic is listening: the browser hears one at a time, and two on a page
 *  (top bar and chat) would keep cutting each other off. */
let stopCurrent: (() => void) | null = null;

const join = (a: string, b: string) => (a && b ? a.replace(/\s+$/, "") + " " + b : a || b);

/** The browser's own speech-to-text for a mic button. The words go into the box
 *  (`value` / `onValue`) as they are said; after stop they are punctuated and the
 *  grammar fixed (ui/dictation:tidy), with Undo (30 Nov 2026). It listens until the
 *  user presses the button again (the browser ends a session on a pause; we start it
 *  again). ok = this browser can listen; on = listening now. */
export function useSpeech(value: string, onValue: (v: string) => void, max = Infinity) {
  const rec = useRef<Rec | null>(null);
  const box = useRef(value);
  const props = useRef({ onValue, max });
  const tidy = useDoorAction(door.tidyDictation);
  const tidyRef = useRef(tidy);
  // start = the box before the mic; base = what this browser session adds to; skip = results
  // already settled into base; written = what we last put in the box.
  const s = useRef({ start: "", base: "", written: "", skip: 0, seen: 0 });
  const want = useRef(false); // the user has not pressed stop
  const [ok, setOk] = useState(false);
  const [on, setOn] = useState(false);
  useEffect(() => {
    box.current = value;
    props.current = { onValue, max };
    tidyRef.current = tidy;
  });
  useEffect(() => {
    const w = window as unknown as { SpeechRecognition?: new () => Rec; webkitSpeechRecognition?: new () => Rec };
    const R = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!R) return;
    const r = new R();
    r.lang = "en-GB";
    r.continuous = true;
    r.interimResults = true;
    let alive = true;
    const write = (next: string) => {
      const cut = next.slice(0, props.current.max);
      box.current = s.current.written = cut;
      props.current.onValue(cut);
    };
    r.onresult = (e) => {
      const at = s.current;
      // Typed in, or sent and emptied, since our last write: carry on from what is there,
      // and never bring back words already shown.
      if (box.current !== at.written) {
        at.base = at.written = box.current;
        at.skip = at.seen;
      }
      let said = "";
      for (let i = at.skip; i < e.results.length; i++) said = join(said, e.results[i][0].transcript.trim());
      at.seen = e.results.length;
      if (said) write(join(at.base, said));
    };
    const finish = async () => {
      const { start } = s.current;
      const heard = box.current;
      const dictated = heard.slice(start.length).trim();
      if (!heard.startsWith(start) || dictated.length < 2) return;
      const asked = tidyRef.current({ text: dictated }) as Promise<{ ok: boolean; text?: string } | undefined>;
      const res = await asked.catch(() => undefined);
      // Changed or sent while it was being tidied: leave it alone.
      if (!alive || !res?.ok || !res.text || box.current !== heard) return;
      const next = join(start, res.text).slice(0, props.current.max);
      if (next === heard) return;
      write(next);
      speechUndo.set({ n: Date.now(), run: () => void (box.current === next && write(heard)) });
    };
    r.onerror = (e) => {
      // Silence or a dropped connection: keep going. Blocked mic: give up.
      if (e.error !== "no-speech" && e.error !== "aborted" && e.error !== "network") want.current = false;
    };
    r.onend = () => {
      if (want.current) {
        try {
          Object.assign(s.current, { base: box.current, written: box.current, skip: 0, seen: 0 });
          r.start();
          return;
        } catch {
          want.current = false;
        }
      }
      setOn(false);
      if (alive) void finish();
    };
    rec.current = r;
    queueMicrotask(() => setOk(true));
    return () => {
      alive = false;
      want.current = false;
      r.stop();
    };
  }, []);
  const toggle = useCallback(() => {
    const r = rec.current;
    if (!r) return;
    const stop = () => {
      want.current = false;
      r.stop();
      setOn(false);
    };
    if (want.current) {
      stop();
      blip(false);
    } else {
      try {
        stopCurrent?.();
        stopCurrent = stop;
        speechUndo.set(null);
        s.current = { start: box.current, base: box.current, written: box.current, skip: 0, seen: 0 };
        want.current = true;
        r.start();
        setOn(true);
        blip(true);
      } catch {
        want.current = false;
      }
    }
  }, []);
  return { ok, on, toggle };
}
