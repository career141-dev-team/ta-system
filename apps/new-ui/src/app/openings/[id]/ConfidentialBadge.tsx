"use client";

import { Suspense, useState } from "react";
import { useSearchParams } from "next/navigation";
import { door, jobFromAddress, useDoorMutation, useDoorQuery, useLive, type Answer } from "@/lib/backend";
import { petSay } from "@/lib/pet";
import { useMe } from "@/lib/role";

type Summary = Answer<{ opening: { confidential: boolean } }>;
type Done = { ok: true; message: string } | { ok: false; message: string };

// The opening's confidential flag: the real one (?job=<id>, ui/opening:summary) when
// signed in, the ?confidential=1 the Openings card carries in the sample build.
// A lead, Director, Ops or admin can switch it on the opening page (owner, 29 Nov 2026:
// "mark some positions as confidential"); the backend's ta/requirements:save still
// decides who may. A TA sees the badge only, as before.
function Badge({ editable }: { editable: boolean }) {
  const live = useLive();
  const { lead } = useMe();
  const sample = useSearchParams().get("confidential") === "1";
  const job = live ? jobFromAddress() : null;
  const got = useDoorQuery(door.summary, job ? { openingId: job } : "skip") as Summary | undefined;
  const save = useDoorMutation(door.setConfidential);
  const [local, setLocal] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const stored = live ? !!got?.ok && got.opening.confidential : sample;
  const on = local ?? stored;
  const canSwitch = editable && lead && (!live || (!!job && !!got?.ok));

  if (!canSwitch) {
    if (!on) return null;
    return <span className="rounded-full bg-surface-2 px-3.5 py-1 text-small font-medium text-ink-2">Confidential</span>;
  }

  const flip = async () => {
    if (busy) return;
    const next = !on;
    setLocal(next);
    if (!live || !job) return petSay("done", next ? "Marked confidential (sample)." : "No longer confidential (sample).");
    setBusy(true);
    const res = (await (save({ openingId: job, on: next }) as Promise<Done>).catch(() => undefined)) ?? { ok: false as const, message: "Could not change it. Try again." };
    setBusy(false);
    // The live read follows the saved value; drop the local one either way.
    setLocal(null);
    petSay(res.ok ? "done" : "failed", res.message);
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      disabled={busy}
      onClick={flip}
      title={on ? "The client is not named to candidates. Press to make it a normal opening." : "Press to hide the client's name from candidates"}
      className={
        "flex items-center gap-2 rounded-full py-1 pl-1.5 pr-3.5 text-small font-medium transition-colors disabled:opacity-60 " +
        (on ? "bg-ink text-white hover:bg-marker" : "bg-surface-2 text-ink-2 hover:bg-surface-3 hover:text-ink")
      }
    >
      <span aria-hidden="true" className={"relative h-4 w-7 shrink-0 rounded-full transition-colors " + (on ? "bg-brand" : "bg-border-strong")}>
        <span className={"absolute top-0.5 size-3 rounded-full bg-white transition-[left] " + (on ? "left-[0.875rem]" : "left-0.5")} />
      </span>
      Confidential
    </button>
  );
}

/** `editable` only where the opening's own settings live (the opening page), not on every view. */
export default function ConfidentialBadge({ editable = false }: { editable?: boolean }) {
  return (
    <Suspense>
      <Badge editable={editable} />
    </Suspense>
  );
}
