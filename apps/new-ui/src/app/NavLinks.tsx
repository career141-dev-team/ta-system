"use client";

import { useEffect } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useGlide } from "@/lib/gsap";
import { ROLES, useRole, type Role } from "@/lib/role";
import { prewarmPage } from "@/lib/backend";

// The five links of the owner's second top bar (TopNavV2, 12 Nov 2026), on the
// same routes as the TA System so a link means the same place in both. Alerts
// moved to the bell; the rest are not in this bar's design.
// The old TA System's top bar, only the pages this UI has (owner 14 Nov 2026), and
// only the daily ones: Feedback and the Bin live in the person's menu. Each page keeps
// its own rules (a TA sees only their own TA Track). Excel Tables (every TA's rows)
// stays TA Support's. Not built yet, so not here: Clients, Reports, Targets, Voice
// agent, Extras; Alerts is the bell.
export const LINKS: [string, string, Role[]][] = [
  ["Today", "/today", ROLES],
  ["Openings", "/openings", ROLES],
  // Only those who plan (owner, 20 Nov 2026: "no need for the TA view"): a TA works their
  // strategies inside each opening, so a TA and TA Support do not see this link.
  ["Strategy Planner", "/strategy", ROLES.filter((r) => r !== "TA" && r !== "TA Support")],
  ["Database", "/database", ROLES],
  ["Master Sheet", "/master-sheet", ROLES],
  // Admin only (owner, 3 Dec 2026); SearchSwitch refuses the address itself too.
  ["LinkedIn Search", "/linkedin-search", ["Admin"]],
  ["Excel Tables", "/excel-tables", ["TA Support"]],
  ["TA Track", "/ta-track", ROLES],
];

/** The links, with the one for `pathname` marked. Also the Suspense fallback, with no path. */
export function NavLinks({ pathname = "" }: { pathname?: string }) {
  // One soft pill that glides to whichever link the pointer is on, and fades out
  // when it leaves the bar (instead of each link flashing its own background).
  // The pill is found from the link itself, so no ref is read while rendering.
  const glide = useGlide();
  const role = useRole();
  const glowOf = (el: Element) => el.closest("nav")?.querySelector<HTMLElement>("[data-glow]");
  // 14 Nov 2026 (owner): every link is its own cell, flush to the bar's top and
  // bottom edges (the open one filled, with a brand line on the bottom edge); the
  // bar itself stays the floating rounded one. The gliding fill takes the link's box.
  const moveTo = (el: HTMLElement) => {
    glide.to(glowOf(el), { x: el.offsetLeft, y: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight });
  };

  return (
    // The links are never squeezed on a laptop or wider (20 Nov 2026: the last link was cut
    // off beside the search box); the search box gives way first (TopNav: min-w-36 shrink).
    // Five links fit a laptop window. On a phone or tablet they take their own row under
    // the logo (TopNav) and slide sideways when they do not fit.
    <nav
      onMouseLeave={(e) => glide.out(glowOf(e.currentTarget))}
      className="relative ml-[max(2.5rem,16px)] mr-2 flex min-w-0 shrink-0 items-stretch self-stretch overflow-x-auto max-lg:shrink whitespace-nowrap border-l border-border text-nav [scrollbar-width:none] max-lg:order-last max-lg:mx-0 max-lg:mt-2 max-lg:h-[44px] max-lg:w-full max-lg:self-auto max-lg:border-l-0"
    >
      <span
        data-glow
        aria-hidden="true"
        style={{ opacity: 0 }}
        className="pointer-events-none absolute left-0 top-0 bg-surface-2"
      />
      {LINKS.filter(([, , who]) => who.includes(role)).map(([label, href]) => {
        const active = pathname === href || pathname.startsWith(href + "/");
        return (
          <Link
            key={href}
            href={href}
            // Every page here is built now: Next fetches its files ahead (in view / on hover),
            // so a click does not wait a round trip to the server (25 Nov 2026).
            aria-current={active ? "page" : undefined}
            onMouseEnter={(e) => {
              moveTo(e.currentTarget);
              prewarmPage(href);
            }}
            className={
              // Same height, never squeezed, text big enough to read at a glance (owner, 14 Nov).
              "relative flex shrink-0 items-center border-r border-border px-[max(1.5rem,14px)] max-[1519px]:px-[9px] text-[max(1rem,14.5px)] transition-colors " +
              // The open page: filled, with a brand line on the bar's bottom edge.
              (active
                ? "bg-surface-2 text-ink shadow-[inset_0_-2px_0_var(--color-brand)]"
                : "text-ink-2 hover:text-ink")
            }
          >
            {label}
          </Link>
        );
      })}
    </nav>
  );
}

/** ⌘K or Ctrl+K puts the cursor in the top bar's search box (or opens its popup on <1520px), as its hint says. */
export function SearchShortcut() {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.altKey && e.key.toLowerCase() === "k") {
        e.preventDefault();
        window.dispatchEvent(new CustomEvent("aura:focus-search"));
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, []);
  return null;
}

// The links with the open page marked, read from the address like Board.tsx.
export default function ActiveNavLinks() {
  return <NavLinks pathname={usePathname()} />;
}
