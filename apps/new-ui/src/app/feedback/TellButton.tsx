"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import TellUs from "./TellUs";
import { DUR, EASE, gsap, motionOK, useGSAP } from "@/lib/gsap";

// The top bar's "Tell us" and its bucket (owner 11 Dec 2026): a screenshot dragged or
// pasted on any page opens Tell us with the picture in it. A page's own drop or paste
// area comes first - it calls preventDefault, and this then leaves the event alone.

/** Open Tell us from anywhere (the person's menu). */
export const openTellUs = (files?: File[]) => dispatchEvent(new CustomEvent("tellus", { detail: files }));

// Some screenshot tools hand over a file with no type (owner, 11 Dec: "I can't drag and
// drop"), so the name decides then.
const pictures = (list?: FileList) =>
  [...(list ?? [])].flatMap((f) => {
    if (f.type.startsWith("image/")) return [f];
    const ext = !f.type && /\.(png|jpe?g|gif|webp|bmp)$/i.exec(f.name)?.[1].toLowerCase();
    return ext ? [new File([f], f.name, { type: `image/${ext === "jpg" ? "jpeg" : ext}` })] : [];
  });

/** The picture on the clipboard, if the browser lets us read it (it may ask once). */
async function clipboardPicture() {
  try {
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find((t) => t.startsWith("image/"));
      if (type) return new File([await item.getType(type)], "Screenshot.png", { type });
    }
  } catch {
    // Refused or empty: Tell us opens without it and says Ctrl+V works.
  }
  return null;
}

/** A solid pail in a solid green circle, no outlines (owner, 11 Dec: "fill icon, not
 *  outline"). A picture drops into it; the picture and the handle are what move. */
function Bucket({ className }: { className: string }) {
  return (
    <span className={"pointer-events-none flex shrink-0 items-center justify-center rounded-full bg-brand text-white " + className}>
      <svg viewBox="0 0 48 48" fill="currentColor" className="size-[62%] overflow-visible" aria-hidden="true">
        <rect data-drop x="18" y="3" width="12" height="10" rx="2" />
        <path data-handle d="M10 19a14 12 0 0 1 28 0h-4.5a9.5 8 0 0 0-19 0z" />
        <rect x="7" y="17" width="34" height="5.5" rx="2.75" />
        <path d="M10 24h28l-3.3 17.6A3 3 0 0 1 31.7 44H16.3a3 3 0 0 1-3-2.4z" />
      </svg>
    </span>
  );
}

export default function TellButton() {
  const [tell, setTell] = useState<{ files?: File[] } | null>(null);
  const [drag, setDrag] = useState(false);
  const [over, setOver] = useState(false);
  const button = useRef<HTMLButtonElement>(null);

  // Every few seconds a picture drops into the little bucket, so it reads as "put it here".
  useGSAP(
    () => {
      if (!motionOK()) return;
      const q = gsap.utils.selector(button);
      gsap
        .timeline({ repeat: -1, repeatDelay: 2.4, delay: 0.8 })
        .fromTo(q("[data-drop]"), { y: -14, opacity: 0 }, { y: 0, opacity: 1, duration: DUR.slow, ease: EASE.out })
        .to(q("[data-drop]"), { y: 16, opacity: 0, duration: DUR.base, ease: EASE.in }, "+=0.5")
        .fromTo(q("[data-handle]"), { rotate: -7, transformOrigin: "50% 100%" }, { rotate: 0, duration: DUR.slow, ease: EASE.bounce }, "<0.15");
    },
    { scope: button },
  );

  useEffect(() => {
    // A picture dragged from inside the page is not a screenshot to report.
    let own = false;
    let gone: ReturnType<typeof setTimeout>;
    const end = () => {
      clearTimeout(gone);
      setDrag(false);
      setOver(false);
    };
    const start = () => {
      own = true;
    };
    const dragend = () => {
      own = false;
      end();
    };
    // A text box takes its own drops (dragged words).
    const typing = (t: EventTarget | null) => t instanceof Element && !!t.closest("input, textarea, [contenteditable]");
    const dragover = (e: DragEvent) => {
      // Anything dragged in from outside the page: a file, or Windows' screenshot preview,
      // which hands the page no file at all (owner, 11 Dec: "I just clicked the screenshot
      // and tried to put it" - nothing happened, because only picture files were taken).
      if (own || !e.dataTransfer?.types.length || typing(e.target)) return;
      // Without this the browser would open the picture instead of dropping it.
      e.preventDefault();
      setDrag(true);
      // dragover repeats while the picture is over the window; silence means it left.
      clearTimeout(gone);
      gone = setTimeout(end, 200);
    };
    const drop = (e: DragEvent) => {
      end();
      if (own || e.defaultPrevented || !e.dataTransfer?.types.length || typing(e.target)) return;
      // Never let the browser leave the page to show a dropped file.
      e.preventDefault();
      const files = pictures(e.dataTransfer.files);
      if (files.length) return setTell({ files });
      // A Windows screenshot is already copied when it is taken: take it from there.
      void clipboardPicture().then((f) => setTell({ files: f ? [f] : undefined }));
    };
    const paste = (e: ClipboardEvent) => {
      const files = pictures(e.clipboardData?.files);
      if (e.defaultPrevented || !files.length) return;
      e.preventDefault();
      setTell({ files });
    };
    const open = (e: Event) => setTell({ files: (e as CustomEvent<File[] | undefined>).detail });
    addEventListener("dragstart", start);
    addEventListener("dragend", dragend);
    addEventListener("dragover", dragover);
    addEventListener("drop", drop);
    addEventListener("paste", paste);
    addEventListener("tellus", open);
    return () => {
      clearTimeout(gone);
      removeEventListener("dragstart", start);
      removeEventListener("dragend", dragend);
      removeEventListener("dragover", dragover);
      removeEventListener("drop", drop);
      removeEventListener("paste", paste);
      removeEventListener("tellus", open);
    };
  }, []);

  return (
    <>
      {/* Sits right beside the search box, in the
          search box's own look so it belongs to the bar; it only stands out while a
          picture is being dragged. */}
      <div className="flex min-w-0 flex-1 px-2 max-lg:justify-end">
        <span className="flex-1 max-lg:hidden" />
        <button
          ref={button}
          type="button"
          onClick={() => {
            // Windows cannot drag its screenshot preview into a page, but Win+Shift+S has
            // already copied it: the panel opens at once and the copied picture joins it.
            setTell({});
            void clipboardPicture().then((f) => f && setTell((t) => (t ? { files: [f] } : t)));
          }}
          onDragOver={() => setOver(true)}
          onDragLeave={() => setOver(false)}
          title="Tell us what is wrong or what you need. Drag a screenshot here, or press Ctrl+V."
          aria-label="Tell us - drop a screenshot, record a voice note or type"
          className={
            "flex h-[max(2.875rem,36px)] shrink-0 items-center gap-2 rounded-full pl-1.5 pr-[max(1rem,12px)] transition-[transform,background-color,box-shadow] max-md:pr-1.5 " +
            (drag ? "bg-brand-soft ring-2 ring-brand " + (over ? "scale-110" : "scale-105") : "bg-surface-2 hover:bg-brand-tint")
          }
        >
          <Bucket className="size-[max(2.125rem,28px)]" />
          <span className="pointer-events-none whitespace-nowrap text-[max(1rem,14.5px)] text-ink-2 max-md:hidden">{drag ? "Drop it here" : "Tell us"}</span>
        </button>
      </div>
      {/* The bucket, while a picture is being dragged and the panel (with its own) is shut. */}
      {drag &&
        !tell &&
        createPortal(
          <div
            className={"fixed bottom-10 left-1/2 z-[80] flex h-52 w-[min(30rem,calc(100vw-24px))] -translate-x-1/2 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-brand bg-surface text-center shadow-float"}
          >
            <Bucket className="size-20" />
            <span className="pointer-events-none text-body font-medium text-ink">Drop it here to tell us</span>
            <span className="pointer-events-none text-caption text-ink-3">Your screenshot goes in with it</span>
          </div>,
          document.body,
        )}
      {tell && <TellUs files={tell.files} onClose={() => setTell(null)} />}
    </>
  );
}
