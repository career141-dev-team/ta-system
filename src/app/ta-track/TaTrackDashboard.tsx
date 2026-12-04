"use client";

import { useState } from "react";
import { TaTrackOverview } from "./components/TaTrackOverview";
import { Report } from "./components/Report";
import "./ta-track.css";

export function TaTrackDashboard({
  people,
  selfId,
  selfName,
  canViewAll,
  loadError,
}: {
  people: { id: string; name: string; active: boolean }[];
  selfId: string;
  selfName: string;
  canViewAll: boolean;
  loadError?: string;
}) {
  const [tab, setTab] = useState<"overview" | "reports">("overview");

  return (
    <main className="ta-track-root mx-auto max-w-[1440px] px-4 py-6 sm:px-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3 border-b border-rule pb-4">
        <div className="pill-group" role="tablist" aria-label="TA Track views">
          <button
            type="button"
            role="tab"
            aria-selected={tab === "overview"}
            aria-pressed={tab === "overview"}
            className="pill"
            onClick={() => setTab("overview")}
          >
            Overview
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "reports"}
            aria-pressed={tab === "reports"}
            className="pill"
            onClick={() => setTab("reports")}
          >
            Reports
          </button>
        </div>
        <span className="text-xs text-ink-soft">
          {canViewAll ? "Admin / Team View (All TAs)" : `Personal View · ${selfName}`}
        </span>
      </div>

      {loadError && (
        <p role="alert" className="alert">
          {loadError}
        </p>
      )}

      {tab === "overview" ? (
        <TaTrackOverview people={people} selfId={selfId} selfName={selfName} />
      ) : (
        <Report people={people} />
      )}
    </main>
  );
}
