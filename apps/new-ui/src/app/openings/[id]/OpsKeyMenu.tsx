"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { DUR, gsap, useGSAP } from "@/lib/gsap";
import { jobFromAddress, useLive } from "@/lib/backend";
import { useMe } from "@/lib/role";
import type { Role } from "@/lib/role";
import Toast from "./Toast";

// Who links an opening to Ops (owner, 17 Dec 2026): the desk that runs it, not the
// Director or Ops, who only read it.
const MAY_COPY: Role[] = ["TA", "TA Support", "Lead", "Admin"];

/**
 * The ⋮ beside the Pipeline tab (owner, 17 Dec 2026): "Copy key to connect to Ops".
 * The key is this opening's id; pasted into an Ops position, it is how Ops reads
 * the Director's shortlist (`/integrations/v1/openings/{id}/shortlist`). The menu
 * is a portal because the bar scrolls sideways and would clip it.
 */
export default function OpsKeyMenu({ onOpen }: { onOpen?: () => void }) {
  const live = useLive();
  const { role } = useMe();
  const job = live ? jobFromAddress() : null;
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState<DOMRect | null>(null);
  const [toast, setToast] = useState<{ bold?: string; rest: string; warn?: boolean; n: number } | null>(null);

  useLayoutEffect(() => {
    const el = menu.current;
    if (!el || !at) return;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    el.style.left = Math.max(8, Math.min(at.left, window.innerWidth - w - 8)) + "px";
    // The bar sits at the bottom of the screen, so the menu opens above it when it can.
    el.style.top = (at.top - h - 6 >= 8 ? at.top - h - 6 : at.bottom + 6) + "px";
  }, [at]);

  useGSAP(
    () => {
      if (at) gsap.from(menu.current, { opacity: 0, y: 6, scale: 0.97, duration: DUR.fast, transformOrigin: "bottom left" });
    },
    { dependencies: [at], scope: menu },
  );

  useEffect(() => {
    if (!at) return;
    const away = (e: Event) => {
      if (!menu.current?.contains(e.target as Node) && !button.current?.contains(e.target as Node)) setAt(null);
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setAt(null);
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", esc);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", esc);
    };
  }, [at]);

  if (!job || !MAY_COPY.includes(role)) return null;

  const copy = async () => {
    setAt(null);
    try {
      await navigator.clipboard.writeText(job);
      setToast({ bold: "Copied", rest: " - paste it into the Ops position", n: Date.now() });
    } catch {
      setToast({ rest: "Could not copy - select the key and copy it by hand", warn: true, n: Date.now() });
    }
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label="More for this opening"
        aria-haspopup="menu"
        aria-expanded={!!at}
        onClick={() => {
          // The menu sits outside the bar, so the bar is held up while it is open; otherwise
          // moving onto the menu would close the bar and the menu with it.
          if (!at) onOpen?.();
          setAt(at ? null : button.current!.getBoundingClientRect());
        }}
        className="relative z-[1] -ml-[max(0.2rem,2px)] flex size-[max(2rem,24px)] shrink-0 cursor-pointer items-center justify-center rounded-full text-ink-3 transition-colors hover:bg-surface-2 hover:text-ink"
      >
        <svg viewBox="0 0 24 24" fill="currentColor" className="size-[max(1rem,13px)]" aria-hidden="true">
          <circle cx="12" cy="5" r="1.8" />
          <circle cx="12" cy="12" r="1.8" />
          <circle cx="12" cy="19" r="1.8" />
        </svg>
      </button>
      {at &&
        createPortal(
          <div
            ref={menu}
            role="menu"
            aria-label="This opening"
            className="fixed z-[75] w-[max(18rem,240px)] rounded-md border border-border bg-surface p-1.5 shadow-float"
          >
            <button
              type="button"
              role="menuitem"
              onClick={copy}
              className="flex w-full flex-col items-start gap-1 rounded-sm px-3 py-2 text-left hover:bg-surface-2"
            >
              <span className="text-small font-medium text-ink">Copy key to connect to Ops</span>
              <span className="select-all break-all font-mono text-mono text-ink-2">{job}</span>
            </button>
          </div>,
          document.body,
        )}
      {toast && <Toast key={toast.n} bold={toast.bold} rest={toast.rest} warn={toast.warn} />}
    </>
  );
}
