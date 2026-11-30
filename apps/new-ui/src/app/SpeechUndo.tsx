"use client";

import { useEffect, useSyncExternalStore } from "react";
import { speechUndo } from "@/lib/useSpeech";

/** After voice typing is tidied: say so, and offer the words as they were said. */
export default function SpeechUndo() {
  const undo = useSyncExternalStore(speechUndo.watch, speechUndo.get, () => null);
  useEffect(() => {
    if (!undo) return;
    const t = setTimeout(() => speechUndo.set(null), 8000);
    return () => clearTimeout(t);
  }, [undo]);
  if (!undo) return null;
  return (
    <div role="status" className="fixed bottom-[max(7.5rem,92px)] left-1/2 z-[90] flex max-w-[calc(100vw-24px)] -translate-x-1/2 items-center gap-3 rounded-full bg-ink px-[max(1.3rem,14px)] py-[max(0.7rem,8px)] text-[max(0.9125rem,13.5px)] text-white shadow-float">
      <span>Punctuation and grammar tidied</span>
      <button
        type="button"
        onClick={() => {
          undo.run();
          speechUndo.set(null);
        }}
        className="shrink-0 font-medium text-brand-leaf hover:underline"
      >
        Undo
      </button>
    </div>
  );
}
