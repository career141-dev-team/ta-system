/**
 * The new UI's Referees chat on the real referees (2 Dec 2026). The chat used to answer
 * from twelve made-up referees even when signed in (owner: "it only shows Dialog"). It now
 * asks old AURA's own Referral Search (src/lib/referralSearch), so both screens find the
 * same people. Pure parts here; the route is src/app/api/ui/referral.
 */
import type { ReferralAnswer } from "@/lib/referralSearch";

/** The chat's messages, newest last; a later one narrows or changes an earlier one. */
const MAX_TURNS = 3;
/** The reader cuts a question to 500 characters; the newest words are kept. */
const MAX_CHARS = 500;
const MAX_DROP = 30;

export type ReferralBody = { q: string; drop: string[] };

export function readReferralBody(body: unknown): { ok: true; body: ReferralBody } | { ok: false; message: string } {
  const b = (body ?? {}) as Record<string, unknown>;
  if (typeof b.q !== "string") return { ok: false, message: "Say a title, a company, or both." };
  const turns = b.q.split(/\n+/).map((t) => t.trim()).filter(Boolean).slice(-MAX_TURNS);
  let q = turns.join(". ");
  if (q.length > MAX_CHARS) q = q.slice(-MAX_CHARS);
  if (!q.trim()) return { ok: false, message: "Say a title, a company, or both." };
  const drop = Array.isArray(b.drop)
    ? [...new Set(b.drop.map((x) => (typeof x === "string" ? x.trim().slice(0, 80) : "")).filter(Boolean))].slice(0, MAX_DROP)
    : [];
  return { ok: true, body: { q, drop } };
}

export type UiCv = { id: string; name: string; title: string; company: string; city: string };
export type UiReferee = {
  id: string;
  name: string;
  title?: string;
  company?: string;
  phone?: string;
  email?: string;
  relationship?: string;
  /** Who named them on their CV. */
  namedBy: string[];
  /** When the CV that named them was read, "Mar 2025"; empty when not known. */
  read: string;
  /** A CV we hold under the same name - maybe them (never claimed to be). */
  cv: UiCv | null;
};
export type UiChip = { label: string; kind: "title" | "company" };

const month = (at: number) => (at > 0 ? new Date(at).toLocaleString("en-GB", { month: "short", year: "numeric", timeZone: "Asia/Colombo" }) : "");

/** The search's answer as the chat draws it. `cvFor` is the CV we may hold, by referee name. */
export function uiReferees(a: Pick<ReferralAnswer, "people" | "criteria">, drop: string[], cvFor: (name: string) => UiCv | null) {
  const gone = new Set(drop.map((d) => d.toLowerCase()));
  const chips: UiChip[] = [
    ...a.criteria.designations.map((label) => ({ label, kind: "title" as const })),
    ...a.criteria.companies.map((label) => ({ label, kind: "company" as const })),
  ].filter((c) => !gone.has(c.label.toLowerCase()));
  const referees: UiReferee[] = a.people.map((p) => ({
    id: p.id,
    name: p.name,
    ...(p.designation ? { title: p.designation } : {}),
    ...(p.company ? { company: p.company } : {}),
    ...(p.phone ? { phone: p.phone } : {}),
    ...(p.email ? { email: p.email } : {}),
    ...(p.relationship ? { relationship: p.relationship } : {}),
    namedBy: p.namedBy.map((n) => n.fullName).filter(Boolean),
    read: month(p.at),
    cv: cvFor(p.name),
  }));
  return { chips, referees };
}
