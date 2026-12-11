"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import TellUs from "./TellUs";

// The top bar's "Tell us" and its bucket (owner 11 Dec 2026): a screenshot dragged or
// pasted on any page opens Tell us with the picture in it. A page's own drop or paste
// area comes first - it calls preventDefault, and this then leaves the event alone.

/** Open Tell us from anywhere (the person's menu). */
export const openTellUs = (files?: File[]) => dispatchEvent(new CustomEvent("tellus", { detail: files }));

const pictures = (list?: FileList) => [...(list ?? [])].filter((f) => f.type.startsWith("image/"));

export default function TellButton() {
  const [tell, setTell] = useState<{ files?: File[] } | null>(null);
  const [drag, setDrag] = useState(false);
  const [over, setOver] = useState(false);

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
    const dragover = (e: DragEvent) => {
      if (own || ![...(e.dataTransfer?.items ?? [])].some((i) => i.kind === "file" && i.type.startsWith("image/"))) return;
      // Without this the browser would open the picture instead of dropping it.
      e.preventDefault();
      setDrag(true);
      // dragover repeats while the picture is over the window; silence means it left.
      clearTimeout(gone);
      gone = setTimeout(end, 200);
    };
    const drop = (e: DragEvent) => {
      end();
      const files = pictures(e.dataTransfer?.files);
      if (own || e.defaultPrevented || !files.length) return;
      e.preventDefault();
      setTell({ files });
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
      <button
        type="button"
        onClick={() => openTellUs()}
        title="Tell us - or drop a screenshot anywhere"
        className="mr-3 flex h-[max(2.5rem,34px)] shrink-0 items-center gap-2 rounded-full border border-dashed border-brand/50 px-4 text-nav font-medium text-brand hover:bg-brand/5 max-lg:ml-auto max-md:px-2.5"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-[1.1rem]" aria-hidden="true">
          <path d="M5 9h14l-1.5 11h-11zM8 9a4 4 0 0 1 8 0" />
        </svg>
        <span className="max-md:hidden">Tell us</span>
      </button>
      {/* The bucket, while a picture is being dragged and the panel (with its own) is shut. */}
      {drag &&
        !tell &&
        createPortal(
          <div
            onDragOver={() => setOver(true)}
            onDragLeave={() => setOver(false)}
            className={"fixed bottom-10 left-1/2 z-[80] flex h-52 w-[min(30rem,calc(100vw-24px))] -translate-x-1/2 flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed border-brand bg-surface text-center shadow-float transition-transform " + (over ? "scale-105" : "")}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" className="pointer-events-none size-14 text-brand" aria-hidden="true">
              <path d="M5 9h14l-1.5 11h-11zM8 9a4 4 0 0 1 8 0" />
            </svg>
            <span className="pointer-events-none text-body font-medium text-ink">Drop it here to tell us</span>
            <span className="pointer-events-none text-caption text-ink-3">Your screenshot goes in with it</span>
          </div>,
          document.body,
        )}
      {tell && <TellUs files={tell.files} onClose={() => setTell(null)} />}
    </>
  );
}
