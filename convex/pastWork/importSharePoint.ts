/**
 * Brings the old L lists from SharePoint into the Master Sheet tables (stage A,
 * 1 Dec 2026). SharePoint is only read. Running it again updates a list, never
 * doubles it.
 *
 * Run through the production release pipeline (run_function
 * pastWork/importSharePoint:run, run_args {"dryRun": true, "limit": 20}). The
 * result lands in the Actions log of a public repository, so it carries counts
 * only: no file name, path or person.
 *
 * {"dryRun": false, "auto": true} imports everything not yet saved, one run
 * after another on the server, then stops. A one-off job, not a nightly one.
 * If the chain ever breaks, the same call carries on where it left off.
 * Add "again": true to read the saved lists over, after the reader changes.
 * pastWork/importSharePoint:status shows how far it has got.
 */
import { v } from "convex/values";
import { makeFunctionReference } from "convex/server";
import { internalAction, internalMutation, internalQuery } from "../_generated/server";
import { getGraphToken } from "../communications/emailAgent";
import { CV_SITE, graphReader } from "../lib/graphRead";
import { readPastList, type Sheet } from "../lib/pastList";

const person = v.object({
  linkKey: v.optional(v.string()), url: v.optional(v.string()), name: v.optional(v.string()),
  title: v.optional(v.string()), company: v.optional(v.string()), phone: v.optional(v.string()),
  comment: v.optional(v.string()), sheet: v.number(), row: v.number(),
  tabs: v.array(v.string()),
  extra: v.array(v.object({ tab: v.string(), k: v.string(), v: v.string() })),
});
const tab = v.object({ sheet: v.number(), name: v.string(), top: v.array(v.string()) });
const list = v.object({
  sourceId: v.string(), path: v.string(), fileName: v.string(),
  client: v.optional(v.string()), position: v.optional(v.string()), year: v.optional(v.number()),
  status: v.union(v.literal("ok"), v.literal("check")), why: v.array(v.string()),
});

/** One list and its people, replacing what an earlier run saved for the same file. */
export const save = internalMutation({
  args: { list, people: v.array(person), tabs: v.array(tab) },
  handler: async (ctx, args) => {
    const row = { ...args.list, peopleCount: args.people.length, importedAt: Date.now() };
    const old = await ctx.db.query("pastAssignments").withIndex("by_sourceId", (q) => q.eq("sourceId", args.list.sourceId)).first();
    if (old) {
      for (const p of await ctx.db.query("pastProfiles").withIndex("by_assignment", (q) => q.eq("assignmentId", old._id)).take(4000)) await ctx.db.delete(p._id);
      await ctx.db.replace(old._id, row);
    }
    const assignmentId = old?._id ?? (await ctx.db.insert("pastAssignments", row));
    for (const t of await ctx.db.query("pastTabs").withIndex("by_assignment", (q) => q.eq("assignmentId", assignmentId)).take(200)) await ctx.db.delete(t._id);
    for (const t of args.tabs) await ctx.db.insert("pastTabs", { assignmentId, ...t });
    for (const p of args.people) await ctx.db.insert("pastProfiles", { assignmentId, ...p });
    return assignmentId;
  },
});

export const savedIds = internalQuery({
  args: {},
  handler: async (ctx) => (await ctx.db.query("pastAssignments").collect()).map((a) => a.sourceId),
});

/** How far the import has got. Counts only; `dryRun` is accepted so the pipeline takes no backup. */
export const status = internalQuery({
  args: { dryRun: v.optional(v.boolean()) },
  handler: async (ctx) => {
    const rows = await ctx.db.query("pastAssignments").collect();
    return {
      lists: rows.length,
      people: rows.reduce((n, a) => n + a.peopleCount, 0),
      check: rows.filter((a) => a.status === "check").length,
      lastImportedAt: rows.length ? new Date(Math.max(...rows.map((a) => a.importedAt))).toISOString() : null,
    };
  },
});

const saveRef = makeFunctionReference<"mutation">("pastWork/importSharePoint:save");
const savedRef = makeFunctionReference<"query">("pastWork/importSharePoint:savedIds");
const runRef = makeFunctionReference<"action">("pastWork/importSharePoint:run");

/** ponytail: tabs and people per file are capped; the old lists run to about 100 rows.
 *  Was 6 tabs until 2 Dec, which left 26 tabs in 10 files unread. */
const MAX_SHEETS = 30;
const MAX_PEOPLE = 1500;
/** The release pipeline stops waiting for a function after 5 minutes (the first
 *  practice run, 1 Dec), so a run stops early and answers with `next`. */
const RUN_BUDGET_MS = 3.5 * 60_000;

export const run = internalAction({
  args: {
    dryRun: v.optional(v.boolean()), limit: v.optional(v.number()), start: v.optional(v.number()),
    auto: v.optional(v.boolean()),
    again: v.optional(v.boolean()),
    /** Both set by the chain itself: list SharePoint now; or what is still to read. */
    listing: v.optional(v.boolean()),
    files: v.optional(v.array(v.object({ id: v.string(), name: v.string(), path: v.string() }))),
  },
  handler: async (ctx, args) => {
    const dryRun = args.dryRun !== false;
    const auto = args.auto === true && !dryRun;
    const limit = Math.min(args.limit ?? (auto ? 100 : 20), 100);
    // Listing SharePoint alone has taken 4.4 minutes (the first full import,
    // 2 Dec, saved nothing). So the pipeline's call only hands over to the
    // server, one run lists, and the next runs read.
    if (auto && !args.files && !args.listing) {
      await ctx.scheduler.runAfter(0, runRef, { dryRun: false, auto: true, listing: true, again: args.again });
      return { dryRun, started: true };
    }
    const token = await getGraphToken();
    if (!token) throw new Error("No Microsoft token: check the MS_ settings on the server.");
    const get = graphReader(token);
    const site = await get(`https://graph.microsoft.com/v1.0/sites/${CV_SITE}`);
    const drive = `https://graph.microsoft.com/v1.0/sites/${site.id}/drive`;

    const listFiles = async () => {
      const found: NonNullable<typeof args.files> = [];
      let url: string | undefined = `${drive}/root/delta?$top=2000&$select=id,name,file,parentReference`;
      while (url) {
        const page: any = await get(url);
        for (const x of page.value) {
          if (!x.file || !/\.(xlsx|xlsm)$/i.test(x.name) || x.name.startsWith("~") || /mastersheet/i.test(x.name)) continue;
          found.push({ id: x.id, name: x.name, path: decodeURIComponent((x.parentReference?.path ?? "").split("root:")[1] ?? "") });
        }
        url = page["@odata.nextLink"];
      }
      // The same order every run, so `start` continues where the last run stopped.
      found.sort((a, b) => `${a.path}/${a.name}`.localeCompare(`${b.path}/${b.name}`));
      // The full import leaves alone what is saved, so starting it again resumes.
      const saved = new Set<string>(auto && !args.again ? await ctx.runQuery(savedRef, {}) : []);
      return auto ? found.filter((f) => !saved.has(f.id)) : found;
    };
    const files = args.files ?? (await listFiles());
    if (auto && !args.files) {
      if (files.length) await ctx.scheduler.runAfter(0, runRef, { dryRun: false, auto: true, files });
      console.log(`[past lists] ${files.length} spreadsheets to read`);
      return { dryRun, toRead: files.length };
    }
    const started = Date.now();

    const totals = { lists: 0, people: 0, withLink: 0, withPhone: 0, ok: 0, check: 0, noPeople: 0, failed: 0 };
    const why: Record<string, number> = {};
    const start = auto ? 0 : (args.start ?? 0);
    let next = start;
    const readOne = async (file: (typeof files)[number]) => {
      try {
        const book = await get(`${drive}/items/${file.id}/workbook/worksheets`);
        const sheets: Sheet[] = [];
        for (const s of book.value.slice(0, MAX_SHEETS)) {
          sheets.push({ ...(await get(`${drive}/items/${file.id}/workbook/worksheets/${encodeURIComponent(s.id)}/usedRange(valuesOnly=true)?$select=text,formulas`)), tab: s.name });
        }
        const read = readPastList(file.name, sheets);
        // A spreadsheet with nobody in it is not an L list (a count sheet, a plan).
        if (!read.people.length) { totals.noPeople++; return; }
        const people = read.people.slice(0, MAX_PEOPLE);
        if (!dryRun) {
          const { client, position, year, status } = read;
          await ctx.runMutation(saveRef, { list: { sourceId: file.id, path: file.path, fileName: file.name, client, position, year, status, why: read.why }, people, tabs: read.tabs });
        }
        totals.lists++;
        totals.people += people.length;
        totals.withLink += people.filter((p) => p.url).length;
        totals.withPhone += people.filter((p) => p.phone).length;
        totals[read.status]++;
        for (const reason of read.why) why[reason] = (why[reason] ?? 0) + 1;
      } catch {
        // Counted, not logged: the error text can carry a file name.
        totals.failed++;
      }
    };
    // Four at a time, never more than the lists still wanted.
    while (next < files.length && totals.lists < limit && Date.now() - started < RUN_BUDGET_MS) {
      const batch = files.slice(next, next + Math.min(4, limit - totals.lists));
      await Promise.all(batch.map(readOne));
      next += batch.length;
    }
    // Only after progress: a run that read nothing must not call itself for ever.
    const continues = auto && next > 0 && next < files.length;
    if (continues) await ctx.scheduler.runAfter(2000, runRef, { dryRun: false, auto: true, files: files.slice(next) });
    const result = { dryRun, spreadsheets: files.length, start, next: next < files.length ? next : null, continues, ...totals, why };
    if (auto) console.log(`[past lists] ${JSON.stringify(result)}`);
    return result;
  },
});
