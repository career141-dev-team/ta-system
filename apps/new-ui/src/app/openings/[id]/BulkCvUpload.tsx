"use client";

import { useRef, useState } from "react";
import { cvHeaders, OLD_SERVER, useLive } from "@/lib/backend";
import { forgetCv } from "./CvPages";
import {
  buildMatchRows,
  CV_EXT,
  MAX_BULK_CV,
  MAX_CV_BYTES,
  type BulkCandidate,
  type MatchedRow,
} from "./bulkCvMatch";
export { buildMatchRows, CV_EXT, matchFileToCandidate, MAX_BULK_CV, MAX_CV_BYTES, type BulkCandidate, type MatchedRow } from "./bulkCvMatch";

/** Same per-card upload path as single CV upload (/api/ui/cv-upload). */
export async function uploadSingleCv(
  applicationId: string,
  openingId: string,
  file: File,
  live: boolean,
  onPct: (pct: number) => void,
): Promise<{ ok: boolean; message: string }> {
  if (!CV_EXT.test(file.name)) return { ok: false, message: "PDF or Word only" };
  if (file.size > MAX_CV_BYTES) return { ok: false, message: "Over 10 MB" };
  if (!live || !openingId) return { ok: false, message: "Sign in to upload" };
  const url = `${OLD_SERVER}/api/ui/cv-upload`;
  const headers = (await cvHeaders(url)) as Record<string, string>;
  const body = new FormData();
  body.set("applicationId", applicationId);
  body.set("openingId", openingId);
  body.set("file", file);
  onPct(0);
  return new Promise((resolve) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", url);
    for (const [k, v] of Object.entries(headers)) xhr.setRequestHeader(k, v);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) onPct(Math.min(95, Math.round((e.loaded / e.total) * 95)));
    };
    xhr.onload = () => {
      let res: { ok?: boolean; message?: string } | null = null;
      try {
        res = JSON.parse(xhr.responseText);
      } catch {}
      if (res?.ok) {
        forgetCv(applicationId);
        resolve({ ok: true, message: res.message ?? "Uploaded" });
      }
      else resolve({ ok: false, message: res?.message ?? "Could not upload. Try again." });
    };
    xhr.onerror = () => resolve({ ok: false, message: "Could not reach the server. Try again." });
    xhr.send(body);
  });
}

export default function BulkCvDialog({
  candidates,
  openingId,
  onCardPct,
  onClose,
}: {
  candidates: BulkCandidate[];
  openingId: string;
  onCardPct: (applicationId: string, pct: number | null) => void;
  onClose: () => void;
}) {
  const live = useLive();
  const inputRef = useRef<HTMLInputElement>(null);
  const [rows, setRows] = useState<MatchedRow[]>([]);
  const [limitNote, setLimitNote] = useState("");
  const [dragging, setDragging] = useState(false);
  const [running, setRunning] = useState(false);

  const byId = new Map(candidates.map((c) => [c.id, c]));

  const acceptFiles = (list: FileList | File[]) => {
    const arr = Array.from(list);
    if (arr.length === 0) return;
    setLimitNote(arr.length > MAX_BULK_CV ? `Only the first ${MAX_BULK_CV} files were kept (max ${MAX_BULK_CV}).` : "");
    setRows(buildMatchRows(arr, candidates));
  };

  const matchedIds = new Set(rows.map((r) => r.candidateId).filter(Boolean));
  const unmatchedPeople = candidates.filter((c) => !matchedIds.has(c.id));

  const countsByCandidate = new Map<string, number>();
  for (const r of rows) {
    if (!r.invalid && r.candidateId) countsByCandidate.set(r.candidateId, (countsByCandidate.get(r.candidateId) ?? 0) + 1);
  }
  const duplicateNames = [...countsByCandidate.entries()]
    .filter(([, count]) => count > 1)
    .map(([id]) => byId.get(id)?.name ?? id);

  const readyRows = rows.filter((r) => {
    if (r.invalid || !r.candidateId || r.status === "done") return false;
    const c = byId.get(r.candidateId);
    if (!c) return false;
    if (!c.noCv && !r.replaceOk) return false;
    return true;
  });

  const failedRows = rows.filter((r) => r.status === "error");

  const runQueue = async (targets: MatchedRow[]) => {
    if (targets.length === 0 || running || duplicateNames.length > 0) return;
    setRunning(true);
    let cursor = 0;
    const worker = async () => {
      while (cursor < targets.length) {
        const row = targets[cursor++];
        setRows((prev) => prev.map((r) => (r.key === row.key ? { ...r, status: "uploading", pct: 0, error: undefined } : r)));
        onCardPct(row.candidateId, 0);
        const res = await uploadSingleCv(row.candidateId, openingId, row.file, live, (pct) => {
          setRows((prev) => prev.map((r) => (r.key === row.key ? { ...r, pct } : r)));
          onCardPct(row.candidateId, pct);
        });
        onCardPct(row.candidateId, null);
        setRows((prev) =>
          prev.map((r) =>
            r.key === row.key
              ? { ...r, status: res.ok ? "done" : "error", pct: res.ok ? 100 : 0, error: res.ok ? undefined : res.message }
              : r,
          ),
        );
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    setRunning(false);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Upload CVs"
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/30 p-4"
      onClick={(e) => e.target === e.currentTarget && !running && onClose()}
    >
      <div className="flex max-h-[85dvh] w-[min(42rem,96vw)] flex-col gap-4 rounded-xl border border-border bg-surface p-5 shadow-float">
        <div className="flex items-center justify-between gap-3">
          <div>
            <h2 className="text-h3 font-medium text-ink">Upload CVs ({candidates.length} ticked)</h2>
            <p className="text-caption text-ink-3">PDF or Word, up to 10 MB each, max {MAX_BULK_CV} files. Matched by candidate name.</p>
          </div>
          <button type="button" disabled={running} onClick={onClose} className="rounded-full px-2.5 py-1 text-small text-ink-2 hover:bg-surface-2 disabled:opacity-40">
            Close
          </button>
        </div>

        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            acceptFiles(e.dataTransfer.files);
          }}
          className={
            "flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed px-4 py-5 text-center transition-colors " +
            (dragging ? "border-brand bg-brand/5" : "border-border bg-surface-2/50")
          }
        >
          <p className="text-small text-ink-2">Drop CV files here, or pick several at once</p>
          <button
            type="button"
            disabled={running}
            onClick={() => inputRef.current?.click()}
            className="rounded-full border border-border bg-surface px-4 py-1.5 text-small font-medium text-ink hover:bg-surface-2 disabled:opacity-40"
          >
            Choose files
          </button>
          <input
            ref={inputRef}
            type="file"
            multiple
            accept=".pdf,.doc,.docx"
            className="hidden"
            onChange={(e) => {
              if (e.target.files) acceptFiles(e.target.files);
              e.target.value = "";
            }}
          />
          {limitNote && <p className="text-caption text-warn">{limitNote}</p>}
        </div>

        {rows.length > 0 && (
          <div className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto pr-1 [scrollbar-width:thin]">
            <ul className="flex flex-col gap-2">
              {rows.map((r) => {
                const c = r.candidateId ? byId.get(r.candidateId) : undefined;
                const willReplace = !!c && !c.noCv;
                return (
                  <li key={r.key} className="flex flex-wrap items-center gap-2 rounded-lg border border-border bg-white px-3 py-2 text-small">
                    <span className="min-w-0 flex-1 truncate font-medium text-ink" title={r.file.name}>
                      {r.file.name}
                    </span>
                    {r.invalid ? (
                      <span className="text-caption text-danger">{r.invalid}</span>
                    ) : (
                      <>
                        <select
                          aria-label={`Candidate for ${r.file.name}`}
                          disabled={running || r.status === "done"}
                          value={r.candidateId}
                          onChange={(e) =>
                            setRows((prev) =>
                              prev.map((x) => (x.key === r.key ? { ...x, candidateId: e.target.value, replaceOk: false, status: "idle", error: undefined } : x)),
                            )
                          }
                          className="max-w-[13rem] rounded border border-border bg-surface px-2 py-1 text-caption text-ink"
                        >
                          <option value="">No match — pick person</option>
                          {candidates.map((cand) => {
                            const takenElsewhere = rows.some((other) => other.key !== r.key && !other.invalid && other.candidateId === cand.id);
                            return (
                              <option key={cand.id} value={cand.id} disabled={takenElsewhere}>
                                {takenElsewhere ? `${cand.name} (already has a file)` : cand.name}
                              </option>
                            );
                          })}
                        </select>
                        {willReplace && (
                          <label className="flex items-center gap-1.5 text-caption text-warn">
                            <input
                              type="checkbox"
                              disabled={running || r.status === "done"}
                              checked={r.replaceOk}
                              onChange={(e) => setRows((prev) => prev.map((x) => (x.key === r.key ? { ...x, replaceOk: e.target.checked } : x)))}
                            />
                            will replace
                          </label>
                        )}
                        {r.status === "uploading" && <span className="tabular-nums text-caption text-brand">{r.pct}%</span>}
                        {r.status === "done" && <span className="text-caption font-medium text-brand">Uploaded</span>}
                        {r.status === "error" && <span className="text-caption text-danger">{r.error}</span>}
                      </>
                    )}
                  </li>
                );
              })}
            </ul>

            {unmatchedPeople.length > 0 && (
              <div className="rounded-lg border border-border bg-surface-2/60 px-3 py-2 text-caption text-ink-2">
                <span className="font-medium text-ink">No file for:</span> {unmatchedPeople.map((c) => c.name).join(", ")}
              </div>
            )}
          </div>
        )}

        {duplicateNames.length > 0 && (
          <p role="alert" className="text-caption font-medium text-danger">
            One file per person: {duplicateNames.join(", ")} has more than one file selected.
          </p>
        )}

        <div className="flex items-center justify-end gap-2 border-t border-border pt-3">
          {failedRows.length > 0 && !running && (
            <button
              type="button"
              disabled={duplicateNames.length > 0}
              onClick={() => void runQueue(failedRows)}
              className="rounded-full border border-danger/40 px-4 py-1.5 text-small font-medium text-danger hover:bg-danger/5 disabled:opacity-40"
            >
              Try again ({failedRows.length})
            </button>
          )}
          <button
            type="button"
            disabled={running || readyRows.length === 0 || duplicateNames.length > 0}
            onClick={() => void runQueue(readyRows)}
            className="rounded-full bg-brand px-5 py-1.5 text-small font-medium text-white hover:bg-brand-strong disabled:opacity-40"
          >
            {running ? "Uploading…" : `Upload ${readyRows.length > 0 ? readyRows.length : ""} CV${readyRows.length === 1 ? "" : "s"}`}
          </button>
        </div>
      </div>
    </div>
  );
}
