/**
 * Report: how many CVs in the old SharePoint library does the database already
 * hold? (30 Nov 2026, before any old CV is imported). Read only on both sides.
 *
 * Run through the production release pipeline (run_function
 * admin/sharePointCompare:run, run_args {"dryRun": true}). The result lands in
 * the Actions log of a public repository, so it carries counts only.
 */
import { v } from "convex/values";
import { paginationOptsValidator, makeFunctionReference } from "convex/server";
import { internalAction, internalQuery } from "../_generated/server";
import { getGraphToken } from "../communications/emailAgent";
import { nameKey, report, type SpFile } from "../lib/sharePointCompare";

const SITE = "careerc141.sharepoint.com:/sites/CVRepository";

export const page = internalQuery({
  args: { table: v.union(v.literal("cvUploads"), v.literal("candidates")), paginationOpts: paginationOptsValidator },
  handler: async (ctx, { table, paginationOpts }) => {
    const out = await ctx.db.query(table).paginate(paginationOpts);
    const rows = out.page.map((r) =>
      "fileName" in r ? { name: r.fileName, size: r.fileSize } : { name: (r as { cvFileName?: string }).cvFileName, size: undefined });
    return { rows, isDone: out.isDone, continueCursor: out.continueCursor };
  },
});

type Page = { rows: { name?: string; size?: number }[]; isDone: boolean; continueCursor: string };
const pageRef = makeFunctionReference<"query", { table: "cvUploads" | "candidates"; paginationOpts: { numItems: number; cursor: string | null } }, Page>("admin/sharePointCompare:page");

export const run = internalAction({
  // Nothing is ever written; dryRun only tells the release pipeline that no backup is needed.
  args: { dryRun: v.optional(v.boolean()) },
  handler: async (ctx) => {
    const names = new Set<string>();
    const sized = new Set<string>();
    const rowsRead: Record<string, number> = {};
    for (const table of ["cvUploads", "candidates"] as const) {
      let cursor: string | null = null;
      do {
        const p: Page = await ctx.runQuery(pageRef, { table, paginationOpts: { numItems: 300, cursor } });
        for (const r of p.rows) {
          if (!r.name) continue;
          const key = nameKey(r.name);
          names.add(key);
          if (r.size !== undefined) sized.add(`${key}|${r.size}`);
        }
        rowsRead[table] = (rowsRead[table] ?? 0) + p.rows.length;
        cursor = p.isDone ? null : p.continueCursor;
      } while (cursor);
    }

    const token = await getGraphToken();
    if (!token) throw new Error("No Microsoft token: check the MS_ settings on the server.");
    const get = async (url: string): Promise<any> => {
      for (let attempt = 0; attempt < 8; attempt++) {
        const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(45_000) });
        if (res.status === 429 || res.status >= 500) {
          await new Promise((r) => setTimeout(r, 1000 * (Number(res.headers.get("retry-after")) || 3)));
          continue;
        }
        if (!res.ok) throw new Error(`SharePoint answered ${res.status}. The server's Microsoft app may not have file read access.`);
        return res.json();
      }
      throw new Error("SharePoint kept refusing (throttled).");
    };

    const site = await get(`https://graph.microsoft.com/v1.0/sites/${SITE}`);
    const files: SpFile[] = [];
    let url: string | undefined = `https://graph.microsoft.com/v1.0/sites/${site.id}/drive/root/delta?$top=2000&$select=name,file,size,parentReference`;
    while (url) {
      const j: any = await get(url);
      for (const x of j.value) {
        if (!x.file) continue;
        files.push({ name: x.name, size: x.size, hash: x.file.hashes?.quickXorHash ?? null, path: decodeURIComponent(x.parentReference?.path ?? "") });
      }
      url = j["@odata.nextLink"];
    }
    return { databaseRowsRead: rowsRead, databaseFileNames: names.size, ...report(files, { names, sized }) };
  },
});
