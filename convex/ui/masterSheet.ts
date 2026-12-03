/**
 * The Master Sheet door (stage C, 2 Dec 2026; the chat, 3 Dec): the old L lists, for
 * everyone on the desk (owner). Links and phone numbers never leave from here; a person
 * only says whether one is on file. The only writes are a person's own saved shortcuts.
 */
import { v } from "convex/values";
import { mutation, query, type QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { NotSignedIn, uiUser } from "./me";
import { isGone } from "../../src/lib/bin";
import { isDeskWideUser } from "../ta/guard";
import { cleanDetails, colomboDayStart, hasWords, hide, outcomeOf, overviewOf, pageOf, USES_A_DAY, whyOf, type Outcome } from "./masterSheetRules";

const LISTS_A_PAGE = 6;
const PEOPLE_A_PAGE = 10;
const FOUND_A_PAGE = 6;
const SAVED_MAX = 100;

/** Who is asking, before anything is read: the person, or the refusal in words. */
async function who(ctx: QueryCtx, as?: string): Promise<{ me: Doc<"users">; no?: undefined } | { no: string; me?: undefined }> {
  let me: Doc<"users">;
  try {
    me = await uiUser(ctx, as);
  } catch (error) {
    return { no: error instanceof NotSignedIn ? error.message : "Could not check who you are." };
  }
  return me.role === "client" || me.role === "viewer" ? { no: "The Master Sheet is for the recruitment desk." } : { me };
}

const refused = (message: string) => ({ ok: false as const, message });
const positionOf = (a: Doc<"pastAssignments">) => hide(a.position) ?? hide(a.fileName.replace(/\.\w+$/, "")) ?? "Position not written";
const card = (a: Doc<"pastAssignments">) => ({
  id: a._id as string,
  position: positionOf(a),
  client: hide(a.client),
  year: a.year,
  people: a.peopleCount,
  check: a.status === "check",
});
// ponytail: a few hundred small rows, read whole; add a search index if the lists reach thousands.
const allLists = async (ctx: QueryCtx) => (await ctx.db.query("pastAssignments").collect()).filter((a) => a.peopleCount);

/** What the warehouse holds, for the first look and the Insights tab. */
export const overview = query({
  args: { as: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { no } = await who(ctx, args.as);
    if (no) return refused(no);
    return { ok: true as const, ...overviewOf(await allLists(ctx)) };
  },
});

/** Past lists for a position: exact words first, then similar positions, newest year first. */
export const search = query({
  args: { q: v.string(), year: v.optional(v.number()), page: v.optional(v.number()), as: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { no } = await who(ctx, args.as);
    if (no) return refused(no);
    const hits = (await allLists(ctx))
      .map((a) => ({ a, ...whyOf(args.q.slice(0, 100), a.position ?? a.fileName, a.client) }))
      .filter((h) => h.match)
      .sort((x, y) => y.rank - x.rank || (y.a.year ?? 0) - (x.a.year ?? 0) || y.a.peopleCount - x.a.peopleCount);
    const years = [...new Set(hits.map((h) => h.a.year).filter((y): y is number => !!y))].sort((a, b) => b - a);
    const kept = args.year ? hits.filter((h) => h.a.year === args.year) : hits;
    const { rows, ...paging } = pageOf(kept, args.page, LISTS_A_PAGE);
    return {
      ok: true as const,
      ...paging,
      people: kept.reduce((n, h) => n + h.a.peopleCount, 0),
      similar: kept.filter((h) => h.match === 1).length,
      years,
      // What happened on each list shown: read from its people's old comments (one page only).
      lists: await Promise.all(
        rows.map(async ({ a, match, why }) => {
          const people = await ctx.db.query("pastProfiles").withIndex("by_assignment", (q) => q.eq("assignmentId", a._id)).take(1500);
          const outcomes: Record<Outcome, number> = { interested: 0, cv: 0, not: 0, noAnswer: 0, unknown: 0 };
          for (const p of people) outcomes[outcomeOf(p.comment, p.extra)] += 1;
          return { ...card(a), similar: match === 1, why, outcomes };
        }),
      ),
    };
  },
});

/** One old list: its tabs and a page of its people, without their link or number. */
export const list = query({
  args: {
    id: v.string(),
    q: v.optional(v.string()),
    tab: v.optional(v.string()),
    outcome: v.optional(v.union(v.literal("interested"), v.literal("cv"), v.literal("not"), v.literal("noAnswer"), v.literal("unknown"))),
    page: v.optional(v.number()),
    as: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { no } = await who(ctx, args.as);
    if (no) return refused(no);
    const id = ctx.db.normalizeId("pastAssignments", args.id);
    const a = id ? await ctx.db.get(id) : null;
    if (!id || !a) return refused("That list is not here any more.");
    const rows = await ctx.db.query("pastProfiles").withIndex("by_assignment", (q) => q.eq("assignmentId", id)).take(1500);
    const tabs = await ctx.db.query("pastTabs").withIndex("by_assignment", (q) => q.eq("assignmentId", id)).take(40);
    const asked = (args.q ?? "").slice(0, 100);
    const read = rows.map((p) => ({ p, outcome: outcomeOf(p.comment, p.extra) }));
    const inTab = read.filter(({ p }) => (!args.tab || p.tabs?.includes(args.tab)) && hasWords(asked, [p.name, p.title, p.company, p.comment].join(" ")));
    const outcomes: Record<Outcome, number> = { interested: 0, cv: 0, not: 0, noAnswer: 0, unknown: 0 };
    for (const r of inTab) outcomes[r.outcome] += 1;
    const kept = args.outcome ? inTab.filter((r) => r.outcome === args.outcome) : inTab;
    const { rows: shown, ...paging } = pageOf(kept, args.page, PEOPLE_A_PAGE);
    // Who already took each person shown, by first name (others are told, never blocked).
    const usedBy = new Map<string, string>();
    for (const { p } of shown) {
      const use = await ctx.db.query("pastUses").withIndex("by_profile", (q) => q.eq("profileId", p._id)).order("desc").first();
      const user = use ? await ctx.db.get(use.userId) : null;
      if (user) usedBy.set(p._id, user.fullName.split(" ")[0]);
    }
    return {
      ok: true as const,
      list: card(a),
      tabs: tabs
        .sort((x, y) => x.sheet - y.sheet)
        .map((t) => ({
          name: t.name,
          people: rows.filter((p) => p.tabs?.includes(t.name)).length,
          top: t.top.map(hide).filter((line): line is string => !!line),
        }))
        .filter((t) => t.people),
      ...paging,
      outcomes,
      people: shown.map(({ p, outcome }) => ({
        id: p._id as string,
        name: hide(p.name),
        title: hide(p.title),
        company: hide(p.company),
        comment: hide(p.comment),
        tabs: p.tabs ?? [],
        details: cleanDetails(p.extra),
        outcome,
        usedBy: usedBy.get(p._id),
        hasLink: Boolean(p.url),
        hasPhone: Boolean(p.phone),
      })),
    };
  },
});

/** People across every old list, by name, title or company. */
export const people = query({
  args: { by: v.union(v.literal("name"), v.literal("title"), v.literal("company")), q: v.string(), page: v.optional(v.number()), as: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { no } = await who(ctx, args.as);
    if (no) return refused(no);
    const asked = args.q.slice(0, 100).trim();
    if (!asked) return refused("Say a name, a title or a company.");
    // Spelled out so each search keeps its own typed index.
    const found = await (args.by === "name"
      ? ctx.db.query("pastProfiles").withSearchIndex("search_name", (q) => q.search("name", asked))
      : args.by === "title"
        ? ctx.db.query("pastProfiles").withSearchIndex("search_title", (q) => q.search("title", asked))
        : ctx.db.query("pastProfiles").withSearchIndex("search_company", (q) => q.search("company", asked))
    ).take(300);
    // The index matches any word asked; a person is shown only when every word is there.
    const one = new Map<string, Doc<"pastProfiles">[]>();
    for (const p of found) {
      if (!hasWords(asked, p[args.by])) continue;
      const key = p.linkKey ?? (p._id as string);
      one.set(key, [...(one.get(key) ?? []), p]);
    }
    const { rows, ...paging } = pageOf([...one.values()], args.page, FOUND_A_PAGE);
    const seen = new Map<Id<"pastAssignments">, Doc<"pastAssignments"> | null>();
    const out = [];
    for (const mine of rows) {
      const lists = [];
      for (const p of mine.slice(0, 4)) {
        if (!seen.has(p.assignmentId)) seen.set(p.assignmentId, await ctx.db.get(p.assignmentId));
        const a = seen.get(p.assignmentId);
        if (a) lists.push(card(a));
      }
      const p = mine[0];
      out.push({
        id: p._id as string,
        name: hide(p.name),
        title: hide(p.title),
        company: hide(p.company),
        comment: hide(p.comment),
        lists,
        hasLink: mine.some((x) => x.url),
        hasPhone: mine.some((x) => x.phone),
      });
    }
    return { ok: true as const, ...paging, capped: found.length === 300, people: out };
  },
});

/** My saved lists and questions, newest first. */
export const saved = query({
  args: { as: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { me, no } = await who(ctx, args.as);
    if (no !== undefined) return refused(no);
    const rows = await ctx.db.query("pastSaved").withIndex("by_user", (q) => q.eq("userId", me!._id)).order("desc").take(SAVED_MAX);
    const out = [];
    for (const row of rows) {
      const a = row.assignmentId ? await ctx.db.get(row.assignmentId) : null;
      out.push({ id: row._id as string, label: row.label, ask: row.ask, list: a ? card(a) : undefined, at: row._creationTime });
    }
    return { ok: true as const, saved: out };
  },
});

/** Keep a list, or a question, on my own shelf. Keeping it twice keeps one. */
export const save = mutation({
  args: { label: v.string(), listId: v.optional(v.string()), ask: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { me, no } = await who(ctx);
    if (no !== undefined) return refused(no);
    const assignmentId = args.listId ? (ctx.db.normalizeId("pastAssignments", args.listId) ?? undefined) : undefined;
    const ask = args.ask?.trim().slice(0, 200) || undefined;
    const label = hide(args.label.slice(0, 160));
    if (!label || (!assignmentId && !ask)) return refused("There is nothing to save.");
    const mine = await ctx.db.query("pastSaved").withIndex("by_user", (q) => q.eq("userId", me!._id)).take(SAVED_MAX);
    if (mine.some((r) => r.assignmentId === assignmentId && r.ask === ask)) return { ok: true as const };
    if (mine.length >= SAVED_MAX) return refused(`You have ${SAVED_MAX} saved. Remove one first.`);
    await ctx.db.insert("pastSaved", { userId: me!._id, label, assignmentId, ask });
    return { ok: true as const };
  },
});

export const unsave = mutation({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const { me, no } = await who(ctx);
    if (no !== undefined) return refused(no);
    const id = ctx.db.normalizeId("pastSaved", args.id);
    const row = id ? await ctx.db.get(id) : null;
    if (row && row.userId === me!._id) await ctx.db.delete(row._id);
    return { ok: true as const };
  },
});

/**
 * Take a person from an old list for one of my openings (3 Dec, stage D of the 30 Nov plan:
 * "a person must be marked before details are taken"). Kept for good - who, which opening,
 * when - and only here do the link and phone leave the backend. The screen then adds the
 * link to the opening's Excel Table through the old rules (duplicates, L sheet, workday).
 */
export const use = mutation({
  args: { profileId: v.string(), openingId: v.string() },
  handler: async (ctx, args) => {
    const { me, no } = await who(ctx);
    if (no !== undefined) return refused(no);
    const profileId = ctx.db.normalizeId("pastProfiles", args.profileId);
    const p = profileId ? await ctx.db.get(profileId) : null;
    if (!profileId || !p) return refused("That person is not on the list any more.");
    if (!p.url && !p.phone) return refused("No LinkedIn link or number was kept for this person.");
    const openingId = ctx.db.normalizeId("jobs", args.openingId);
    const job = openingId ? await ctx.db.get(openingId) : null;
    if (!openingId || !job || isGone(job)) return refused("That opening is not open any more.");
    if (!isDeskWideUser(me!)) {
      const seat = await ctx.db
        .query("jobAssignments")
        .withIndex("by_userId_isActive", (q) => q.eq("userId", me!._id).eq("isActive", true))
        .filter((q) => q.eq(q.field("jobId"), openingId))
        .first();
      if (!seat) return refused(`You are not on ${job.title}. Ask its TA Lead to add you.`);
    }
    const mine = await ctx.db.query("pastUses").withIndex("by_user", (q) => q.eq("userId", me!._id)).order("desc").take(USES_A_DAY + 50);
    const again = mine.some((u) => u.profileId === profileId && u.openingId === openingId);
    if (!again) {
      if (mine.filter((u) => u._creationTime >= colomboDayStart(Date.now())).length >= USES_A_DAY)
        return refused(`You have taken ${USES_A_DAY} people today. Work on those first.`);
      await ctx.db.insert("pastUses", { profileId, userId: me!._id, openingId });
    }
    return { ok: true as const, url: p.url, phone: p.phone, name: p.name, opening: job.title };
  },
});
