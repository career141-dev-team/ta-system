"use client";

// A candidate's details on one opening (11 Dec 2026, QA 9 Dec): edit name / email / phone
// (old updateCandidateContact), and the interview and offer follow-up old AURA's candidate
// page had - confirm, outcome, result with the client's feedback, reschedule, and the
// candidate's answer to an offer. Everything goes through /api/ui/candidate, which runs
// the old rules (the phone app's writers); signed in only.

import { useCallback, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { candidateCall, cvHeaders, OLD_SERVER } from "@/lib/backend";

type Interview = { id: string; title: string; scheduledAt: number | null; location: string | null; mode: string; confirmed: boolean; outcome: string; result: string };
type Offer = { id: string; salary: number; salaryBasis: string; currency: string; startDate: string | null; status: string };
type Read = { ok: true; interviews: Interview[]; offers: Offer[] } | { ok: false; message: string };

const when = (t: number | null) => (t ? new Date(t).toLocaleString([], { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "No time set");
const BTN = "rounded-pill border border-border px-3 py-1 text-caption text-ink hover:bg-surface-2 disabled:opacity-50";

export default function CandidatePanel({ openingId, appId, candidateId, name, email, phone, onClose }: {
  openingId: string; appId: string; candidateId: string; name: string; email: string; phone: string; onClose: () => void;
}) {
  const [got, setGot] = useState<Read | null>(null);
  const [said, setSaid] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [contact, setContact] = useState({ name, email, phone });
  const [feedback, setFeedback] = useState<Record<string, string>>({});
  const [move, setMove] = useState<Record<string, { date: string; time: string }>>({});

  const load = useCallback(async () => {
    const url = `${OLD_SERVER}/api/ui/candidate?${new URLSearchParams({ opening: openingId, app: appId })}`;
    const res = await fetch(url, { headers: await cvHeaders(url) }).catch(() => null);
    setGot(((await res?.json().catch(() => null)) as Read | null) ?? { ok: false, message: "Could not reach the TA System. Try again." });
  }, [openingId, appId]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- the read is the old server's, fetched once on open
  useEffect(() => void load(), [load]);
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", esc);
    return () => document.removeEventListener("keydown", esc);
  }, [onClose]);

  const run = async (body: Record<string, unknown>) => {
    setBusy(true);
    const r = await candidateCall(body);
    setBusy(false);
    setSaid({ ok: r.ok, text: r.message });
    if (r.ok) void load();
  };
  const interview = (b: Record<string, unknown>) => run({ do: "interview", openingId, appId, body: b });
  const saveContact = async () => {
    for (const field of ["name", "email", "phone"] as const) {
      const was = { name, email, phone }[field];
      if (contact[field].trim() === was.trim()) continue;
      const r = await candidateCall({ do: "contact", openingId, candidateId, field, value: contact[field].trim() });
      setSaid({ ok: r.ok, text: r.message });
      if (!r.ok) return;
    }
  };

  return createPortal(
    <div className="fixed inset-0 z-[80] flex justify-end bg-ink/20" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside aria-label={`Details for ${name}`} className="flex h-full w-[min(32rem,100%)] flex-col gap-4 overflow-y-auto border-l border-border bg-surface px-5 py-4 shadow-float">
        <div className="flex items-center">
          <h2 className="flex-1 text-h3 text-ink">{name}</h2>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-pill px-2 py-1 text-ink-2 hover:bg-surface-2">✕</button>
        </div>
        {said && <p className={"text-small " + (said.ok ? "text-ink-2" : "text-warn")}>{said.text}</p>}

        <section className="flex flex-col gap-2">
          <h3 className="text-small font-medium text-ink">Contact</h3>
          {(["name", "email", "phone"] as const).map((k) => (
            <input key={k} aria-label={k} placeholder={k[0].toUpperCase() + k.slice(1)} value={contact[k]} onChange={(e) => setContact({ ...contact, [k]: e.target.value })}
              className="rounded-sm border border-border bg-surface px-3 py-2 text-small text-ink outline-none focus:border-brand" />
          ))}
          <button type="button" disabled={busy} onClick={() => void saveContact()} className={BTN + " self-start"}>Save contact</button>
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-small font-medium text-ink">Interviews</h3>
          {!got ? <p className="text-small text-ink-3">Reading…</p> : !got.ok ? <p className="text-small text-warn">{got.message}</p> : !got.interviews.length ? (
            <p className="text-small text-ink-3">No interview booked. Move them to Interview to book one.</p>
          ) : got.interviews.map((i) => (
            <div key={i.id} className="flex flex-col gap-2 rounded-md border border-border px-3 py-2.5">
              <p className="text-small text-ink">{i.title || "Interview"} · {when(i.scheduledAt)}</p>
              <p className="text-caption text-ink-3">{i.confirmed ? "Confirmed" : "Not confirmed"} · {i.outcome} · result {i.result}</p>
              <div className="flex flex-wrap gap-1.5">
                {!i.confirmed && <button type="button" disabled={busy} onClick={() => void interview({ action: "confirm", interviewId: i.id })} className={BTN}>Confirmed</button>}
                {(["completed", "no_show", "cancelled"] as const).map((o) => (
                  <button key={o} type="button" disabled={busy || i.outcome === o} onClick={() => void interview({ action: "outcome", interviewId: i.id, outcome: o, reason: "" })} className={BTN}>
                    {o === "completed" ? "Took place" : o === "no_show" ? "No show" : "Cancelled"}
                  </button>
                ))}
              </div>
              <textarea rows={2} placeholder="The client's feedback" value={feedback[i.id] ?? ""} onChange={(e) => setFeedback({ ...feedback, [i.id]: e.target.value })}
                className="resize-none rounded-sm border border-border bg-surface px-3 py-2 text-small text-ink outline-none focus:border-brand" />
              <div className="flex flex-wrap gap-1.5">
                {(["passed", "failed", "on_hold"] as const).map((r) => (
                  <button key={r} type="button" disabled={busy} onClick={() => void interview({ action: "result", interviewId: i.id, result: r, clientRating: null, clientFeedback: feedback[i.id] ?? "" })} className={BTN}>
                    {r === "passed" ? "Passed" : r === "failed" ? "Not selected" : "On hold"}
                  </button>
                ))}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                <input type="date" aria-label="New date" value={move[i.id]?.date ?? ""} onChange={(e) => setMove({ ...move, [i.id]: { time: move[i.id]?.time ?? "", date: e.target.value } })} className="rounded-sm border border-border px-2 py-1 text-caption" />
                <input type="time" aria-label="New time" value={move[i.id]?.time ?? ""} onChange={(e) => setMove({ ...move, [i.id]: { date: move[i.id]?.date ?? "", time: e.target.value } })} className="rounded-sm border border-border px-2 py-1 text-caption" />
                <button type="button" disabled={busy || !move[i.id]?.date || !move[i.id]?.time}
                  onClick={() => void interview({ action: "reschedule", interviewId: i.id, date: move[i.id].date, time: move[i.id].time, location: i.location ?? "", mode: i.mode, reason: "" })} className={BTN}>
                  Reschedule
                </button>
              </div>
            </div>
          ))}
        </section>

        <section className="flex flex-col gap-2">
          <h3 className="text-small font-medium text-ink">Offers</h3>
          {got?.ok && !got.offers.length && <p className="text-small text-ink-3">No offer yet. Move them to Offer to record one.</p>}
          {got?.ok && got.offers.map((o) => (
            <div key={o.id} className="flex flex-col gap-2 rounded-md border border-border px-3 py-2.5">
              <p className="text-small text-ink">{o.currency} {o.salary.toLocaleString()} {o.salaryBasis} · {o.status}</p>
              {o.status === "pending" && (
                <div className="flex flex-wrap gap-1.5">
                  {(["accepted", "declined", "withdrawn"] as const).map((s) => (
                    <button key={s} type="button" disabled={busy} onClick={() => void run({ do: "closing", openingId, appId, body: { action: "respond", offerId: o.id, status: s, reason: "" } })} className={BTN}>
                      {s === "accepted" ? "Accepted" : s === "declined" ? "Declined" : "Withdrawn"}
                    </button>
                  ))}
                </div>
              )}
            </div>
          ))}
        </section>
      </aside>
    </div>,
    document.body,
  );
}
