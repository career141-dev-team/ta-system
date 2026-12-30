"use client";

import { useMemo, useRef, useState } from "react";
import { formatBytes, SOURCE_CATEGORIES, type ExportLayout, type StageScope } from "@/lib/adminExport";

export interface ExportPositionOption {
  id: string;
  title: string;
  clientName: string;
  status: string;
  createdAt: number;
}

export interface ExportUserOption {
  id: string;
  fullName: string;
  email: string;
  role: string;
  isActive: boolean;
}

interface PreviewResult {
  positionsCount: number;
  companiesCount: number;
  tasCount: number;
  totalApplications: number;
  shortlistedCount: number;
  directorShortlistedCount: number;
  linkedinLinksCount: number;
  cvsAvailable: number;
  cvsMissing: number;
  estimatedBytes: number;
  sourceBreakdown: { source: string; count: number }[];
}

const SCOPE_OPTIONS: { value: StageScope; label: string; hint: string }[] = [
  { value: "shortlisted", label: "Shortlisted & beyond", hint: "TA shortlist, follow-up, director, client, interview, offer, placed" },
  { value: "director", label: "Director review & beyond", hint: "Director shortlist through placed" },
  { value: "selected", label: "Client / Selected / Placed", hint: "Client review, interview, offer, placed" },
  { value: "all", label: "All candidates on position", hint: "Includes new CVs, matched, and rejected" },
];

export function ExportData({
  positions,
  users,
}: {
  positions: ExportPositionOption[];
  users: ExportUserOption[];
}) {
  const [posSearch, setPosSearch] = useState("");
  const [taSearch, setTaSearch] = useState("");
  const [jobIds, setJobIds] = useState<string[]>([]);
  const [taIds, setTaIds] = useState<string[]>([]);
  const [stageScope, setStageScope] = useState<StageScope>("shortlisted");
  const [sources, setSources] = useState<string[]>([]);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [includeCvs, setIncludeCvs] = useState(true);
  const [includeJd, setIncludeJd] = useState(true);
  const [includeCompanyDetails, setIncludeCompanyDetails] = useState(true);
  const [includeLinks, setIncludeLinks] = useState(true);
  const [groupCvsBySource, setGroupCvsBySource] = useState(false);
  const [layout, setLayout] = useState<ExportLayout>("by_position");

  const [preview, setPreview] = useState<PreviewResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const payload = useMemo(
    () => ({
      jobIds,
      taIds,
      stageScope,
      sources,
      dateFrom,
      dateTo,
      includeCvs,
      includeJd,
      includeCompanyDetails,
      includeLinks,
      groupCvsBySource,
      layout,
    }),
    [jobIds, taIds, stageScope, sources, dateFrom, dateTo, includeCvs, includeJd, includeCompanyDetails, includeLinks, groupCvsBySource, layout],
  );

  const filteredPositions = useMemo(() => {
    const q = posSearch.trim().toLowerCase();
    if (!q) return positions;
    return positions.filter((p) => `${p.clientName} ${p.title} ${p.status}`.toLowerCase().includes(q));
  }, [positions, posSearch]);

  const filteredUsers = useMemo(() => {
    const q = taSearch.trim().toLowerCase();
    if (!q) return users;
    return users.filter((u) => `${u.fullName} ${u.email} ${u.role}`.toLowerCase().includes(q));
  }, [users, taSearch]);

  const toggle = (list: string[], id: string, setter: (next: string[]) => void) => {
    setter(list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  };

  const runPreview = async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/admin/export/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) throw new Error(data?.error || "Could not preview this export.");
      setPreview(data as PreviewResult);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not preview this export.");
      setPreview(null);
    } finally {
      setLoading(false);
    }
  };

  const startDownload = () => {
    setError(null);
    formRef.current?.submit();
  };

  const isLarge = (preview?.estimatedBytes ?? 0) >= 1024 * 1024 * 1024;

  return (
    <div className="space-y-6">
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {/* Positions picker */}
        <div className="rounded-2xl border border-rule bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[14px] font-semibold">Positions</h3>
              <p className="text-[11.5px] text-ink-soft">
                {jobIds.length === 0 ? "None ticked — exports all active positions" : `${jobIds.length} selected`}
              </p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                onClick={() => setJobIds(positions.filter((p) => p.status === "active").map((p) => p.id))}
                className="rounded-full border border-rule px-2.5 py-1 text-[11px] font-medium hover:border-ink-faint"
              >
                All active
              </button>
              <button
                type="button"
                onClick={() => setJobIds(positions.map((p) => p.id))}
                className="rounded-full border border-rule px-2.5 py-1 text-[11px] font-medium hover:border-ink-faint"
              >
                Select all
              </button>
              <button
                type="button"
                onClick={() => setJobIds([])}
                className="rounded-full border border-rule px-2.5 py-1 text-[11px] font-medium hover:border-ink-faint"
              >
                Clear
              </button>
            </div>
          </div>
          <input
            type="search"
            value={posSearch}
            onChange={(e) => setPosSearch(e.target.value)}
            placeholder="Search client or position…"
            className="mt-3 w-full rounded-lg border border-rule bg-paper px-3 py-2 text-[12.5px] outline-none focus:border-brand"
          />
          <div className="mt-2.5 max-h-[260px] space-y-1 overflow-y-auto pr-1">
            {filteredPositions.length === 0 ? (
              <p className="py-6 text-center text-[12px] text-ink-faint">No matching positions.</p>
            ) : (
              filteredPositions.map((p) => (
                <label
                  key={p.id}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-[12.5px] hover:bg-paper"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={jobIds.includes(p.id)}
                      onChange={() => toggle(jobIds, p.id, setJobIds)}
                      className="accent-brand"
                    />
                    <span className="truncate font-medium">{p.clientName}</span>
                    <span className="truncate text-ink-soft">— {p.title}</span>
                  </span>
                  <span className="shrink-0 rounded-full bg-tag px-2 py-0.5 text-[10.5px] text-ink-faint">
                    {p.status}
                  </span>
                </label>
              ))
            )}
          </div>
        </div>

        {/* People / TA picker */}
        <div className="rounded-2xl border border-rule bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-[14px] font-semibold">People (TAs)</h3>
              <p className="text-[11.5px] text-ink-soft">
                {taIds.length === 0 ? "None ticked — includes everyone on the selected positions" : `${taIds.length} selected`}
              </p>
            </div>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => setTaIds(users.filter((u) => u.isActive).map((u) => u.id))}
                className="rounded-full border border-rule px-2.5 py-1 text-[11px] font-medium hover:border-ink-faint"
              >
                All active
              </button>
              <button
                type="button"
                onClick={() => setTaIds([])}
                className="rounded-full border border-rule px-2.5 py-1 text-[11px] font-medium hover:border-ink-faint"
              >
                Clear
              </button>
            </div>
          </div>
          <input
            type="search"
            value={taSearch}
            onChange={(e) => setTaSearch(e.target.value)}
            placeholder="Search name, email, or role…"
            className="mt-3 w-full rounded-lg border border-rule bg-paper px-3 py-2 text-[12.5px] outline-none focus:border-brand"
          />
          <div className="mt-2.5 max-h-[260px] space-y-1 overflow-y-auto pr-1">
            {filteredUsers.length === 0 ? (
              <p className="py-6 text-center text-[12px] text-ink-faint">No matching people.</p>
            ) : (
              filteredUsers.map((u) => (
                <label
                  key={u.id}
                  className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-[12.5px] hover:bg-paper"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <input
                      type="checkbox"
                      checked={taIds.includes(u.id)}
                      onChange={() => toggle(taIds, u.id, setTaIds)}
                      className="accent-brand"
                    />
                    <span className="truncate font-medium">{u.fullName}</span>
                    {!u.isActive && <span className="text-[11px] text-ink-faint">(inactive)</span>}
                  </span>
                  <span className="shrink-0 rounded-full bg-tag px-2 py-0.5 text-[10.5px] text-ink-faint">
                    {u.role}
                  </span>
                </label>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Filters & Options */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="rounded-2xl border border-rule bg-surface p-5">
          <h3 className="text-[14px] font-semibold">Candidate scope</h3>
          <div className="mt-3 space-y-2">
            {SCOPE_OPTIONS.map((opt) => (
              <label key={opt.value} className="flex cursor-pointer items-start gap-2 text-[12.5px]">
                <input
                  type="radio"
                  name="stageScope"
                  checked={stageScope === opt.value}
                  onChange={() => setStageScope(opt.value)}
                  className="mt-0.5 accent-brand"
                />
                <span>
                  <span className="block font-medium">{opt.label}</span>
                  <span className="block text-[11px] text-ink-faint">{opt.hint}</span>
                </span>
              </label>
            ))}
          </div>
          <div className="mt-4 grid grid-cols-2 gap-2 border-t border-rule pt-4">
            <label className="text-[11px] text-ink-soft">
              From date
              <input
                type="date"
                value={dateFrom}
                onChange={(e) => setDateFrom(e.target.value)}
                className="mt-1 w-full rounded-lg border border-rule bg-paper px-2 py-1.5 text-[12px]"
              />
            </label>
            <label className="text-[11px] text-ink-soft">
              To date
              <input
                type="date"
                value={dateTo}
                onChange={(e) => setDateTo(e.target.value)}
                className="mt-1 w-full rounded-lg border border-rule bg-paper px-2 py-1.5 text-[12px]"
              />
            </label>
          </div>
        </div>

        <div className="rounded-2xl border border-rule bg-surface p-5">
          <div className="flex items-center justify-between">
            <h3 className="text-[14px] font-semibold">Candidate sources</h3>
            {sources.length > 0 && (
              <button
                type="button"
                onClick={() => setSources([])}
                className="text-[11px] text-accent hover:underline"
              >
                All sources
              </button>
            )}
          </div>
          <p className="mt-0.5 text-[11px] text-ink-faint">
            {sources.length === 0 ? "All sources included" : `${sources.length} selected`}
          </p>
          <div className="mt-3 max-h-[210px] space-y-1.5 overflow-y-auto">
            {SOURCE_CATEGORIES.map((s) => (
              <label key={s} className="flex cursor-pointer items-center gap-2 text-[12.5px]">
                <input
                  type="checkbox"
                  checked={sources.includes(s)}
                  onChange={() => toggle(sources, s, setSources)}
                  className="accent-brand"
                />
                <span>{s}</span>
              </label>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-rule bg-surface p-5">
          <h3 className="text-[14px] font-semibold">What to include</h3>
          <div className="mt-3 space-y-2.5 text-[12.5px]">
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={includeJd} onChange={(e) => setIncludeJd(e.target.checked)} className="accent-brand" />
              <span>Job descriptions &amp; job details</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={includeCompanyDetails} onChange={(e) => setIncludeCompanyDetails(e.target.checked)} className="accent-brand" />
              <span>Company / client details</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={includeLinks} onChange={(e) => setIncludeLinks(e.target.checked)} className="accent-brand" />
              <span>LinkedIn search / Excel sheet links</span>
            </label>
            <label className="flex cursor-pointer items-center gap-2">
              <input type="checkbox" checked={includeCvs} onChange={(e) => setIncludeCvs(e.target.checked)} className="accent-brand" />
              <span>Candidate CV files</span>
            </label>
            {includeCvs && (
              <label className="ml-5 flex cursor-pointer items-center gap-2 text-[12px] text-ink-soft">
                <input
                  type="checkbox"
                  checked={groupCvsBySource}
                  onChange={(e) => setGroupCvsBySource(e.target.checked)}
                  className="accent-brand"
                />
                <span>Split CVs into source subfolders</span>
              </label>
            )}
          </div>
          <div className="mt-4 border-t border-rule pt-4">
            <p className="text-[11px] font-medium uppercase tracking-wider text-ink-faint">Folder layout</p>
            <div className="mt-2 flex flex-col gap-1.5 text-[12.5px]">
              <label className="flex cursor-pointer items-center gap-2">
                <input type="radio" name="layout" checked={layout === "by_position"} onChange={() => setLayout("by_position")} className="accent-brand" />
                <span>By position → By TA</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2">
                <input type="radio" name="layout" checked={layout === "by_ta"} onChange={() => setLayout("by_ta")} className="accent-brand" />
                <span>By TA → By position</span>
              </label>
            </div>
          </div>
        </div>
      </div>

      {/* Actions */}
      <div className="flex flex-wrap items-center gap-3 rounded-2xl border border-rule bg-surface p-5">
        <button
          type="button"
          onClick={runPreview}
          disabled={loading}
          className="rounded-full border border-brand-line px-4 py-2 text-[13px] font-medium text-brand hover:bg-brand-soft disabled:opacity-60"
        >
          {loading ? "Calculating…" : "Preview counts & size"}
        </button>
        <button
          type="button"
          onClick={startDownload}
          className="rounded-full bg-brand px-5 py-2 text-[13px] font-medium text-white hover:opacity-90"
        >
          Download ZIP
        </button>
        <span className="text-[11.5px] text-ink-faint">
          Streams directly as ZIP64 — supports multi-GB exports without buffering in memory. Every export is logged.
        </span>
      </div>

      {/* Hidden native POST form so multi-GB downloads stream straight to browser disk */}
      <form ref={formRef} method="POST" action="/api/admin/export/download" className="hidden">
        <input type="hidden" name="payload" value={JSON.stringify(payload)} />
      </form>

      {error && (
        <p className="rounded-xl border border-danger/30 bg-danger-soft px-4 py-3 text-[12.5px] text-danger">{error}</p>
      )}

      {preview && (
        <div className="space-y-4 rounded-2xl border border-rule bg-surface p-5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-[14px] font-semibold">Export preview</h3>
            {isLarge && (
              <span className="rounded-full bg-warn-soft px-3 py-1 text-[11.5px] font-semibold text-warn">
                Large export (~{formatBytes(preview.estimatedBytes)}) — keep the download running until finished
              </span>
            )}
          </div>
          <dl className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-8">
            {[
              ["Positions", preview.positionsCount],
              ["Companies", preview.companiesCount],
              ["TAs", preview.tasCount],
              ["Candidates", preview.totalApplications],
              ["Shortlisted", preview.shortlistedCount],
              ["Dir. shortlisted", preview.directorShortlistedCount],
              ["LinkedIn links", preview.linkedinLinksCount],
              ["Est. ZIP size", formatBytes(preview.estimatedBytes)],
            ].map(([label, val]) => (
              <div key={label as string} className="rounded-xl bg-paper px-3 py-2.5 text-center">
                <dt className="text-[10.5px] uppercase tracking-wider text-ink-faint">{label}</dt>
                <dd className="tabular mt-0.5 text-[16px] font-semibold">
                  {typeof val === "number" ? val.toLocaleString() : val}
                </dd>
              </div>
            ))}
          </dl>
          {includeCvs && (
            <p className="text-[12px] text-ink-soft">
              CV files: <strong>{preview.cvsAvailable.toLocaleString()}</strong> found
              {preview.cvsMissing > 0 && (
                <> · <span className="text-warn">{preview.cvsMissing.toLocaleString()} missing (listed in 00_summary/missing_cvs.csv)</span></>
              )}
            </p>
          )}
          {preview.sourceBreakdown.length > 0 && (
            <div className="overflow-x-auto border-t border-rule pt-4">
              <p className="mb-2 text-[11.5px] font-semibold uppercase tracking-wider text-ink-faint">
                Breakdown by source
              </p>
              <div className="flex flex-wrap gap-2">
                {preview.sourceBreakdown.map((s) => (
                  <span key={s.source} className="rounded-full bg-tag px-3 py-1 text-[12px]">
                    {s.source}: <strong className="tabular">{s.count.toLocaleString()}</strong>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
