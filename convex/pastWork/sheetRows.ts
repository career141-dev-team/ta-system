/**
 * Reads the old library's spreadsheets that are not L lists into AURA, cell for cell (17 Dec 2026,
 * owner: "why can't they see the master sheet in the system, preview it, select candidates, match
 * them"). The L-list reader (importSharePoint) skipped them: 5 MASTERSHEET folder lists by name,
 * and 41 sheets with no LinkedIn links (candidate trackers with name / number / status, count
 * sheets, timesheets). Each tab is kept as rows; a row whose email or phone belongs to exactly one
 * AURA person, whose name is also written in the row, is linked to that person (the library-CV
 * rule, linkLibraryDb.holdersOf). Nothing is guessed. SharePoint is only read; no AI.
 *
 * Run by the pipeline: run_function pastWork/sheetRows:run, {"dryRun": true} counts only,
 * {"dryRun": false} reads and saves, one run after another on the server, then stops.
 * "again": true reads the saved sheets over. The log carries counts only (the repository is public).
 */
import { v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { internalAction, internalMutation, internalQuery } from "../_generated/server";
import { getGraphToken } from "../communications/emailAgent";
import { CV_SITE, graphReader } from "../lib/graphRead";
import { contactsOf, nameFits } from "../lib/libraryLink";
import { holdersOf } from "./linkLibraryDb";

/** ponytail: caps so one odd workbook cannot swell the table; the biggest real one is 19,077 rows x 5. */
const MAX_TABS = 30;
const MAX_ROWS = 25_000;
const MAX_COLS = 40;
const CELL = 300;
const ROWS_A_SAVE = 300;
const RUN_BUDGET_MS = 3.5 * 60_000;

type Page = { rows: { key: string; kind: string }[]; isDone: boolean; continueCursor: string };
const pageRef = makeFunctionReference<"query", { paginationOpts: { numItems: number; cursor: string | null } }, Page>("pastWork/fingerprintsDb:page");
const listsRef = makeFunctionReference<"query", Record<string, never>, string[]>("pastWork/sheetRows:listKeys");
const doneRef = makeFunctionReference<"query", Record<string, never>, string[]>("pastWork/sheetRows:done");
const startRef = makeFunctionReference<"mutation", { key: string; name: string; tabs: { name: string; rows: number; cols: number }[] }, boolean>("pastWork/sheetRows:start");
const rowsRef = makeFunctionReference<"mutation", { key: string; tab: string; from: number; rows: string[][] }, number>("pastWork/sheetRows:saveRows");
const runRef = makeFunctionReference<"action">("pastWork/sheetRows:run");

/** The R2 keys of the spreadsheets already read as L lists (importSharePoint). */
export const listKeys = internalQuery({
  args: {},
  handler: async (ctx) => (await ctx.db.query("pastAssignments").collect()).map((a) => `sharepoint${a.path}/${a.fileName}`),
});

export const done = internalQuery({
  args: {},
  handler: async (ctx) => (await ctx.db.query("pastSheets").take(2000)).map((s) => s.key),
});

/** A sheet read again: the earlier rows go first, a few thousand at a time. */
export const start = internalMutation({
  args: { key: v.string(), name: v.string(), tabs: v.array(v.object({ name: v.string(), rows: v.number(), cols: v.number() })) },
  handler: async (ctx, a) => {
    const old = await ctx.db.query("pastSheetRows").withIndex("by_key_tab_row", (q) => q.eq("key", a.key)).take(4000);
    for (const r of old) await ctx.db.delete(r._id);
    if (old.length === 4000) return false; // more to clear: called again
    const sheet = await ctx.db.query("pastSheets").withIndex("by_key", (q) => q.eq("key", a.key)).first();
    const row = { key: a.key, name: a.name, tabs: a.tabs, matched: 0, readAt: Date.now() };
    if (sheet) await ctx.db.replace(sheet._id, row);
    else await ctx.db.insert("pastSheets", row);
    return true;
  },
});

/** Saves rows and links each to its one AURA person when the row proves it. Returns how many linked. */
export const saveRows = internalMutation({
  args: { key: v.string(), tab: v.string(), from: v.number(), rows: v.array(v.array(v.string())) },
  handler: async (ctx, a) => {
    let matched = 0;
    for (const [i, cells] of a.rows.entries()) {
      const text = cells.join(" ");
      const { emails, phones } = contactsOf(text);
      let candidateId;
      if (emails.length || phones.length) {
        const { picks } = await holdersOf(ctx, emails, phones, (c) => nameFits(c.fullName, "", text));
        if (picks.size === 1) candidateId = [...picks.values()][0]._id;
      }
      if (candidateId) matched++;
      await ctx.db.insert("pastSheetRows", { key: a.key, tab: a.tab, row: a.from + i + 1, cells, candidateId });
    }
    if (matched) {
      const sheet = await ctx.db.query("pastSheets").withIndex("by_key", (q) => q.eq("key", a.key)).first();
      if (sheet) await ctx.db.patch(sheet._id, { matched: sheet.matched + matched });
    }
    return matched;
  },
});

const cleanCell = (c: unknown) => String(c ?? "").replace(/\s+/g, " ").trim().slice(0, CELL);

/** The rows of a tab with the empty ones at the end dropped; a blank row inside the table is kept. */
export function rowsOf(text: unknown[][] | undefined): string[][] {
  const rows = (text ?? []).slice(0, MAX_ROWS).map((r) => r.slice(0, MAX_COLS).map(cleanCell));
  while (rows.length && rows[rows.length - 1].every((c) => !c)) rows.pop();
  const cols = Math.max(0, ...rows.map((r) => r.findLastIndex((c) => !!c) + 1));
  return rows.map((r) => r.slice(0, cols));
}

export const run = internalAction({
  args: {
    dryRun: v.optional(v.boolean()),
    again: v.optional(v.boolean()),
    /** Set by the chain itself: the keys still to read. */
    keys: v.optional(v.array(v.string())),
  },
  handler: async (ctx, args) => {
    const dryRun = args.dryRun !== false;
    const started = Date.now();
    let keys = args.keys;
    if (!keys) {
      // Every spreadsheet of the library, less the L lists already read and (unless again) the sheets read here.
      const sheets: string[] = [];
      let cursor: string | null = null;
      for (;;) {
        const page: Page = await ctx.runQuery(pageRef, { paginationOpts: { numItems: 4000, cursor } });
        for (const r of page.rows) if (r.kind === "sheet") sheets.push(r.key);
        if (page.isDone) break;
        cursor = page.continueCursor;
      }
      const lists = new Set(await ctx.runQuery(listsRef, {}));
      const read = new Set(args.again ? [] : await ctx.runQuery(doneRef, {}));
      keys = sheets.filter((k) => !lists.has(k) && !read.has(k)).sort();
      console.log(`[old sheets] ${sheets.length} spreadsheets, ${lists.size} read as L lists, ${keys.length} to read`);
    }

    const token = await getGraphToken();
    if (!token) throw new Error("No Microsoft token: check the MS_ settings on the server.");
    const get = graphReader(token);
    const site = await get(`https://graph.microsoft.com/v1.0/sites/${CV_SITE}`);
    const drive = `https://graph.microsoft.com/v1.0/sites/${site.id}/drive`;

    const totals = { files: 0, tabs: 0, rows: 0, withContact: 0, matched: 0, failed: 0 };
    let next = 0;
    while (next < keys.length && Date.now() - started < RUN_BUDGET_MS) {
      const key = keys[next++];
      try {
        // The R2 key is the SharePoint path with "sharepoint" in front (copySharePoint).
        const path = key.replace(/^sharepoint/, "").split("/").map(encodeURIComponent).join("/");
        const item = `${drive}/root:${path}:`;
        const book = await get(`${item}/workbook/worksheets`);
        const tabs: { name: string; rows: string[][] }[] = [];
        for (const s of book.value.slice(0, MAX_TABS)) {
          const range = await get(`${item}/workbook/worksheets/${encodeURIComponent(s.id)}/usedRange(valuesOnly=true)?$select=text`);
          tabs.push({ name: String(s.name).slice(0, 60), rows: rowsOf(range.text) });
        }
        totals.files++;
        totals.tabs += tabs.length;
        for (const t of tabs) {
          totals.rows += t.rows.length;
          totals.withContact += t.rows.filter((r) => { const c = contactsOf(r.join(" ")); return c.emails.length + c.phones.length > 0; }).length;
        }
        if (dryRun) continue;
        const name = decodeURIComponent(key.split("/").pop() ?? key);
        const shape = tabs.map((t) => ({ name: t.name, rows: t.rows.length, cols: Math.max(0, ...t.rows.map((r) => r.length)) }));
        while (!(await ctx.runMutation(startRef, { key, name, tabs: shape })));
        for (const t of tabs)
          for (let from = 0; from < t.rows.length; from += ROWS_A_SAVE)
            totals.matched += await ctx.runMutation(rowsRef, { key, tab: t.name, from, rows: t.rows.slice(from, from + ROWS_A_SAVE) });
      } catch {
        // Counted, not logged: the error text can carry a file name.
        totals.failed++;
      }
    }
    const rest = keys.slice(next);
    if (!dryRun && rest.length) await ctx.scheduler.runAfter(2000, runRef, { dryRun: false, keys: rest });
    const result = { dryRun, toRead: keys.length, left: rest.length, ...totals };
    console.log(`[old sheets] ${JSON.stringify(result)}`);
    return result;
  },
});
