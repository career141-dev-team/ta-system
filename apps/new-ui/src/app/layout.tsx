import type { Metadata } from "next";
// Poppins from a local package, not next/font/google: that one downloads the
// font at dev time, and a dropped connection made every page a 500 (11 Nov 2026).
import "@fontsource/poppins/300.css";
import "@fontsource/poppins/400.css";
import "@fontsource/poppins/500.css";
import "@fontsource/poppins/600.css";
// Urbanist: the controls on Excel Tables, as the designer drew them (3 Dec 2026).
import "@fontsource/urbanist/400.css";
import "@fontsource/urbanist/500.css";
import "@fontsource/urbanist/600.css";
// The guidelines' other two faces (DESIGN.md): Caveat, the "marker pen" for
// greetings, sticky notes and AURA hints only; JetBrains Mono for ids and times.
import "@fontsource/caveat/400.css";
import "@fontsource/caveat/700.css";
import "@fontsource/jetbrains-mono/400.css";
import "./globals.css";
import TopNav from "./TopNav";
import Motion from "./Motion";
import Board from "./Board";
import Overview from "./Overview";
import AuraPet from "./AuraPet";
import ViewingBanner from "./ViewingBanner";
import SpeechUndo from "./SpeechUndo";
import PlanReminders from "./PlanReminders";
import { THEME_BOOT } from "@/lib/theme";
import { Backend } from "@/lib/backend";

export const metadata: Metadata = {
  title: "TA System",
  description: "Career 141 TA System",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    // suppressHydrationWarning: the theme script below sets data-theme before React loads.
    <html lang="en" className="antialiased" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: THEME_BOOT }} />
      </head>
      {/* On every device the page is exactly one window tall, so a screen fits
          itself to the height and anything longer scrolls inside its own card. A
          phone once got a page that grew without end: the board's columns fill
          their height, so an unbounded page kept growing (13 Nov 2026).
          suppressHydrationWarning: browser extensions (ColorZilla's
          cz-shortcut-listen, Grammarly) write attributes onto <body> before React
          loads; this ignores those attributes only, not the page inside. */}
      <body suppressHydrationWarning className="board flex h-dvh flex-col font-sans text-ink">
        {/* The live backend and sign-in, when this build has them (src/lib/backend.tsx). */}
        <Backend>
          <TopNav />
          <Board>{children}</Board>
          <Motion />
          <PlanReminders />
          {/* Inside the backend: its Ask box calls AURA (useAction), which needs the
              Convex client; outside it a click crashed the page (20 Nov). */}
          <AuraPet />
          <ViewingBanner />
          <SpeechUndo />
        </Backend>
        <Overview />
      </body>
    </html>
  );
}
