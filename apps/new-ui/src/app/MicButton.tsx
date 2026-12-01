"use client";

import { useSpeech } from "@/lib/useSpeech";
import ListenPulse from "./ListenPulse";

/** The mic beside an AURA chat box: speak into `value` (see lib/useSpeech). */
export default function MicButton({ value, onChange, max }: { value: string; onChange: (v: string) => void; max?: number }) {
  const mic = useSpeech(value, onChange, max);
  return (
    <button
      type="button"
      disabled={!mic.ok}
      onClick={mic.toggle}
      aria-pressed={mic.on}
      aria-label={mic.on ? "Stop listening" : "Speak to AURA"}
      title={mic.ok ? (mic.on ? "Stop listening" : "Speak") : "Speaking is not available in this browser"}
      className={"relative flex size-[max(2.125rem,28px)] shrink-0 items-center justify-center rounded-full disabled:opacity-40 " + (mic.on ? "text-danger" : "text-ink-2 enabled:hover:bg-surface-2 enabled:hover:text-ink")}
    >
      {mic.on && <ListenPulse />}
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-[max(1.25rem,17px)]" aria-hidden="true">
        <rect x="9" y="3" width="6" height="11" rx="3" />
        <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
      </svg>
    </button>
  );
}
