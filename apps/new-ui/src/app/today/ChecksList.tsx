"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { DUR, EASE, gsap } from "@/lib/gsap";
import { EXCUSABLE, checkHref, leftBeforeEod, type Check, type CheckKey } from "./checks";

// Today's Checks for the position chosen in the rail (the old drawer): what is done,
// what is left before its End of day email, each with the view to do it in. An open
// check the old system lets you excuse has "Couldn't do it": a reason the TA Lead
// reads, which can be edited or withdrawn. Placeholder: the lead is told when the
// backend is wired (taskException in the TA System).

export default function ChecksList({
  checks,
  position,
  job,
  lead,
  onExcuse,
  onReviewedJd,
}: {
  checks: Check[];
  /** The position these checks belong to (picked in the rail above). */
  position?: string;
  /** Signed in: that position's job id, so a link opens its own opening. */
  job?: string;
  lead: string;
  onExcuse: (key: CheckKey, reason: string | undefined) => void;
  /** Signed in: tick "Job description reviewed" (the old drawer's "I reviewed the job description"). */
  onReviewedJd?: () => void;
}) {
  const [writing, setWriting] = useState<CheckKey | null>(null);
  const [words, setWords] = useState("");
  // The check whose small print and actions are dropped down; one at a time.
  const [open, setOpen] = useState<CheckKey | null>(null);
  const left = leftBeforeEod(checks).length;
  const sent = checks.some((c) => c.key === "daily_email" && c.done);
  const list = useRef<HTMLUListElement>(null);
  // The list arrives under the position like the rest of the screen: a short rise.
  useEffect(() => {
    if (list.current) gsap.fromTo(list.current, { opacity: 0, y: 6 }, { opacity: 1, y: 0, duration: DUR.base, ease: EASE.out, clearProps: "opacity,transform" });
  }, [checks.length]);

  const save = (key: CheckKey) => {
    if (!words.trim()) return;
    onExcuse(key, words.trim());
    setWriting(null);
    setWords("");
  };

  return (
    <div className="max-md:rounded-md max-md:bg-surface-2 max-md:p-3">
      <p className="mx-[max(0.75rem,8px)] flex flex-wrap items-center justify-between gap-x-2 border-b border-border pb-[max(0.375rem,5px)] pt-[max(0.875rem,6px)] text-[13.5px] font-medium uppercase tracking-[0.06em] text-ink-3">
        <span className="min-w-0 truncate">
          Today&rsquo;s checks
          {position && <span className="normal-case tracking-normal text-ink-2"> &middot; {position}</span>}
        </span>
        <span className={"text-[12px] normal-case tracking-normal " + (left && !sent ? "text-brand" : "text-ink-3")}>{sent ? "EOD sent" : left ? `${left} before EOD` : "Ready for EOD"}</span>
      </p>
      <ul ref={list} className="mt-2 flex flex-col">
        {checks.map((c) => (
          <li key={c.key} className="rounded-[max(0.875rem,10px)] px-[max(0.75rem,8px)] py-[max(0.6875rem,6px)]">
            <button
              type="button"
              disabled={c.done}
              aria-expanded={c.done ? undefined : open === c.key}
              onClick={() => (setOpen(open === c.key ? null : c.key), setWriting(null))}
              className="flex w-full items-start gap-[max(0.75rem,8px)] text-left"
            >
              <span
                aria-hidden="true"
                className={
                  "flex size-[max(1.25rem,16px)] shrink-0 items-center justify-center rounded-full " +
                  (c.done ? "bg-brand text-white" : c.excuse ? "bg-warn-soft text-warn" : "border-[1.5px] border-border-strong")
                }
              >
                {c.done && (
                  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3} className="size-[65%]">
                    <path d="m5 12.5 4.5 4.5L19 7.5" />
                  </svg>
                )}
                {c.excuse && !c.done && <span className="text-[9px] font-bold leading-none">!</span>}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[13.5px] leading-[1.45] text-ink">
                  <span className="sr-only">{c.done ? "Done: " : c.excuse ? "Excused: " : "To do: "}</span>
                  {c.label}
                </span>
              </span>
              {!c.done && (
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true" className={"mt-[3px] size-[14px] shrink-0 text-ink-3 transition-transform " + (open === c.key ? "rotate-180" : "")}>
                  <path d="m6 9 6 6 6-6" />
                </svg>
              )}
            </button>
            {!c.done && open === c.key && (
              <div className="pb-1 pl-[calc(max(1.25rem,16px)+max(0.75rem,8px))] pt-[6px]">
                {!c.done && !c.excuse && <span className="block text-[12px] leading-[1.5] text-ink-3">{c.todo}</span>}
                {c.excuse && !c.done && (
                  <span className="block text-[12px] text-ink-2">
                    Couldn&rsquo;t do it: {c.excuse}
                    <span className="mt-[4px] flex flex-wrap gap-x-4 gap-y-1.5 whitespace-nowrap">
                      <button type="button" onClick={() => (setWriting(c.key), setWords(c.excuse ?? ""))} className="text-ink-3 hover:text-ink">
                        Edit
                      </button>
                      <button type="button" onClick={() => onExcuse(c.key, undefined)} className="text-ink-3 hover:text-ink">
                        Withdraw
                      </button>
                    </span>
                  </span>
                )}
                {!c.done && !c.excuse && writing !== c.key && (
                  <span className="mt-[4px] flex flex-wrap gap-x-4 gap-y-1.5 whitespace-nowrap text-[12px]">
                    <Link href={checkHref(c, job)} className="font-medium text-brand hover:underline" title={`Open ${c.view}`}>
                      Open {c.view}
                    </Link>
                    {c.key === "jd_review" && onReviewedJd && (
                      <button type="button" onClick={onReviewedJd} className="font-medium text-ink hover:underline">
                        I reviewed the JD
                      </button>
                    )}
                    {EXCUSABLE.includes(c.key) && (
                      <button type="button" onClick={() => (setWriting(c.key), setWords(""))} className="text-ink-3 hover:text-ink">
                        Couldn&rsquo;t do it
                      </button>
                    )}
                  </span>
                )}
                {writing === c.key && (
                  <span className="mt-[10px] flex flex-col gap-2">
                    <textarea
                      autoFocus
                      value={words}
                      onChange={(e) => setWords(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && !e.shiftKey) {
                          e.preventDefault();
                          save(c.key);
                        }
                        if (e.key === "Escape") setWriting(null);
                      }}
                      rows={2}
                      maxLength={1000}
                      placeholder={`Why? ${lead} reads this`}
                      aria-label={`Why ${c.label} could not be done`}
                      className="resize-none rounded-sm border border-border bg-white px-2 py-1.5 text-[12.5px] text-ink outline-none [field-sizing:content] focus:border-brand"
                    />
                    <span className="flex gap-2">
                      <button type="button" disabled={!words.trim()} onClick={() => save(c.key)} className="rounded-full bg-ink px-3 py-1 text-[12px] font-medium text-white hover:bg-black disabled:opacity-40">
                        Tell {lead}
                      </button>
                      <button type="button" onClick={() => setWriting(null)} className="px-2 py-1 text-[12px] text-ink-3 hover:text-ink">
                        Cancel
                      </button>
                    </span>
                  </span>
                )}
              </div>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
