/**
 * The old screens' switch (owner, 11 Dec 2026): the team moves to new AURA
 * (aura.career141.com since 18 Dec 2026), and old AURA's pages are switched off - not deleted - so
 * they can come back in a minute if the team needs them.
 *
 * `C141_OLD_UI=off` sends every old page to the same place in new AURA. Anything
 * under /api keeps working: new AURA's own calls (/api/ui/*), the Chrome extension,
 * the mobile app, the nightly job and the webhooks all live there. Unset or any
 * other value = old AURA as it always was. Switching back = set it to `on` (or
 * remove it) in the server's env file and restart the app; no release.
 */
// New AURA's address since 18 Dec 2026 (was new.career141.com, which still serves it).
export const NEW_UI = "https://aura.career141.com";

/** Where an old page lives in new AURA, or null to let the request through. */
export function oldUiRedirect(pathname: string, setting = process.env.C141_OLD_UI): string | null {
  if ((setting ?? "").trim().toLowerCase() !== "off") return null;
  if (pathname === "/api" || pathname.startsWith("/api/") || pathname.startsWith("/trpc")) return null;
  // Pages new AURA has no copy of yet and people still need: invite links land on /signup
  // (src/lib/invites.ts), and a tracker browser is paired on /ta-track/connect. Also, until
  // new AURA has them (owner, 11 Dec 2026): Shortlist decisions, Settings (mailboxes, WhatsApp
  // numbers), the desk settings on People, and TA Track (it reads the WFH tracker); new AURA
  // links to them.
  if (KEEP.some((k) => pathname === k || pathname.startsWith(k + "/"))) return null;
  return NEW_UI + newPathFor(pathname);
}

const KEEP = ["/signup", "/sign-up", "/sign-in", "/signin", "/ta-track", "/shortlist-decisions", "/settings", "/people"];

// Old opening tabs that have the same view in new AURA (?view=, OpeningView).
const OPENING_VIEWS: Record<string, string> = {
  scoops: "scoops", "linkedin-job": "linkedin-job", referral: "referral", jd: "jd", database: "database", snippets: "snippets",
  strategies: "strategies", midday: "midday", eod: "midday", pipeline: "pipeline", candidate: "pipeline",
  hh: "hh-overview", research: "hh-research", suggestions: "hh-suggestions", links: "hh-tables", referees: "hh-referees",
};
// Top pages new AURA has under the same name; anything else opens Today.
const SAME = ["/openings", "/database", "/strategy", "/ta-track", "/feedback", "/people", "/bin", "/alerts"];

function newPathFor(pathname: string): string {
  const parts = pathname.split("/").filter(Boolean);
  // /openings/<id>/... -> the opening page in new AURA, on the same tab where there is one.
  if (parts[0] === "openings" && parts[1] && parts[1] !== "new") {
    const tab = parts.slice(2).reverse().find((p) => OPENING_VIEWS[p]);
    const view = tab ? OPENING_VIEWS[tab] : "";
    return `/openings/demo?job=${encodeURIComponent(parts[1])}${view ? `&view=${view}` : ""}`;
  }
  if (parts[0] === "support-tables") return "/excel-tables";
  if (parts[0] === "strategy" && parts[1] === "manage") return "/strategy/manage";
  const top = "/" + (parts[0] ?? "");
  return SAME.includes(top) ? top : "/today";
}
