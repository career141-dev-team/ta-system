"use client";

// Which LinkedIn Search this person gets (26 Nov 2026): the search engine once the
// backend has its search key, the older web search until then (and in sample mode),
// so releasing the engine breaks nothing before the key is in.

import { door, useDoorQuery, useLive } from "@/lib/backend";
import { useRole, useSignedInPerson } from "@/lib/role";
import LinkedInSearch from "./LinkedInSearch";
import RecruiterSearch from "./RecruiterSearch";

export default function SearchSwitch() {
  const live = useLive();
  const admin = useRole() === "Admin";
  const person = useSignedInPerson();
  const status = useDoorQuery(door.liStatus, live && admin ? {} : "skip") as { ok: boolean; on?: boolean } | undefined;
  // Live, nothing is judged until the real role has arrived.
  if (live && !person) return null;
  if (!admin) return <p className="m-auto p-8 text-body text-ink-2">LinkedIn Search is for admins only.</p>;
  if (live && status === undefined) return null;
  return live && status?.ok && status.on ? <RecruiterSearch /> : <LinkedInSearch />;
}
