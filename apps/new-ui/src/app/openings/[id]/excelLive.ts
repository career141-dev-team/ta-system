"use client";

// Excel Tables on real data (D8a, 20 Nov 2026; ta-system #32 + #34). Signed in, the
// rows and the person's L-sheets come from the old server's /api/ui/links, which
// builds them exactly as old AURA's table does, and every button posts that
// table's own action there. This file holds the reading, the row shape and which
// action a change on a row is; ExcelTablesView keeps its look and calls these.

import { useCallback, useEffect, useState } from "react";
import { cvHeaders, OLD_SERVER } from "@/lib/backend";
import type { LiveLinks } from "./excelRules";
export * from "./excelRules";

const URL_LINKS = `${OLD_SERVER}/api/ui/links`;

/** Post one old-table action; the answer is the TA System's own sentence. */
export async function sendLink(body: Record<string, unknown>): Promise<{ ok: boolean; message: string; confirm?: { question: string; move: string; to: string } }> {
  const res = await fetch(URL_LINKS, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await cvHeaders(URL_LINKS)) },
    body: JSON.stringify(body),
  }).catch(() => null);
  const got = (await res?.json().catch(() => null)) as { ok?: boolean; message?: string; confirm?: { question: string; move: string; to: string } } | null;
  return { ok: !!got?.ok, message: got?.message ?? "Could not reach the TA System. Check your connection and try again.", confirm: got?.confirm };
}

/** A read-only question to the table's route (Find CV, Company Reference): its own answer. */
export async function askLink<T>(body: Record<string, unknown>): Promise<({ ok: true } & T) | { ok: false; message: string }> {
  const res = await fetch(URL_LINKS, {
    method: "POST",
    headers: { "Content-Type": "application/json", ...(await cvHeaders(URL_LINKS)) },
    body: JSON.stringify(body),
  }).catch(() => null);
  const got = (await res?.json().catch(() => null)) as ({ ok?: boolean; message?: string } & T) | null;
  return got?.ok ? (got as { ok: true } & T) : { ok: false, message: got?.message ?? "Could not reach the TA System. Check your connection and try again." };
}

/** The old .xlsx export (one sheet per person and L, with links), saved in the browser. */
export async function downloadExport(job: string, params: Record<string, string>): Promise<string | null> {
  const url = `${URL_LINKS}?${new URLSearchParams({ opening: job, export: "1", ...params })}`;
  const res = await fetch(url, { headers: await cvHeaders(url) }).catch(() => null);
  if (!res?.ok) return (await res?.text().catch(() => "")) || "The export could not be made. Try again.";
  const name = /filename\*?=(?:UTF-8'')?"?([^";]+)/i.exec(res.headers.get("Content-Disposition") ?? "")?.[1];
  const a = document.createElement("a");
  a.href = URL.createObjectURL(await res.blob());
  a.download = name ? decodeURIComponent(name) : "Excel Tables.xlsx";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  return null;
}

/** "Upload headhunted CV" (the old table's HhUpload): one file, queued on the CV reader. */
export async function uploadHeadhunted(job: string, file: File, workLocationId: string): Promise<{ ok: boolean; message: string }> {
  const url = `${OLD_SERVER}/api/ui/hh-upload`;
  const body = new FormData();
  body.set("openingId", job);
  body.set("file", file);
  if (workLocationId) body.set("workLocationId", workLocationId);
  const res = await fetch(url, { method: "POST", headers: await cvHeaders(url), body }).catch(() => null);
  const got = (await res?.json().catch(() => null)) as { ok?: boolean; message?: string } | null;
  return { ok: !!got?.ok, message: got?.message ?? (got?.ok ? "Uploaded - the CV is being read." : "The CV could not be uploaded. Try again.") };
}

/** The opening's rows and sheets, read again after every change. */
export function useLiveLinks(job: string | null, on: boolean, view: { location?: string; by?: string } = {}) {
  const [data, setData] = useState<LiveLinks | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    if (!on || !job) return;
    // The work location and whose sheets are part of the read (old table: sheets per person and place).
    const url = `${URL_LINKS}?${new URLSearchParams({ opening: job, ...(view.location ? { location: view.location } : {}), ...(view.by ? { by: view.by } : {}) })}`;
    const res = await fetch(url, { headers: await cvHeaders(url) }).catch(() => null);
    const got = (await res?.json().catch(() => null)) as ({ ok?: boolean; message?: string } & Partial<LiveLinks>) | null;
    if (got?.ok && got.rows) {
      setData({ ...(got as LiveLinks), rows: got.rows, sheets: got.sheets ?? [], undo: got.undo ?? null, locations: got.locations ?? [] });
      setError(null);
    } else setError(got?.message ?? "Could not load this table. Try again.");
  }, [job, on, view.location, view.by]);
  useEffect(() => {
    // The table's first read, then a read every minute so another tab's or the
    // Chrome capture's rows arrive (the old table refreshed itself too).
    const first = setTimeout(() => void reload(), 0);
    const t = setInterval(() => void reload(), 60_000);
    return () => {
      clearTimeout(first);
      clearInterval(t);
    };
  }, [reload]);
  return { data, error, reload };
}
