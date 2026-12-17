/**
 * The Master Sheet door (stage C, 2 Dec 2026; the chat, 3 Dec): the old L lists, for
 * everyone on the desk (owner). Links and phone numbers never leave from here; a person
 * only says whether one is on file. The only writes are a person's own saved shortcuts.
 */
import { v } from "convex/values";
import { paginationOptsValidator } from "convex/server";
import { internalQuery, mutation, query, type QueryCtx } from "../_generated/server";
import type { Doc, Id } from "../_generated/dataModel";
import { NotSignedIn, uiUser } from "./me";
import { isGone } from "../../src/lib/bin";
import { profileSlug } from "../lib/samePerson";
import { isDeskWideUser } from "../ta/guard";
import { yearRank } from "../lib/sharePointFiles";
import { cleanDetails, colomboDayStart, hasWords, hide, outcomeOf, overviewOf, pageOf, sheetRows, USES_A_DAY, whyOf, type Outcome } from "./masterSheetRules";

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

const HUNTED_A_PAGE = 24;
const EXPORT_MAX = 2000;
// ponytail: up to 40 matching lists and 8,000 old rows are read per search; page by list if
// a position ever has more.
const LISTS_READ = 40;
const ROWS_READ = 8000;
const FIRST: Record<Outcome, number> = { interested: 0, cv: 1, noAnswer: 2, unknown: 3, not: 4 };
const outcomeArg = v.optional(v.union(v.literal("interested"), v.literal("cv"), v.literal("not"), v.literal("noAnswer"), v.literal("unknown")));

/**
 * Everyone headhunted for a position before (3 Dec, owner: "show them as profile cards, see
 * at one glance, export"): across every matching old list, each person once, with their
 * LinkedIn link, phone, what happened, every list they were on, and their CV when the
 * desk holds one. Same position first, then the most promising.
 */
export const hunted = query({
  args: {
    q: v.string(),
    year: v.optional(v.number()),
    outcome: outcomeArg,
    /** "only people with a phone / a LinkedIn link": a follow-up in the chat. */
    has: v.optional(v.union(v.literal("phone"), v.literal("link"))),
    /** Free words a person's title, company, comment or notes must hold ("Dialog", "1 month"). */
    where: v.optional(v.string()),
    page: v.optional(v.number()),
    all: v.optional(v.boolean()),
    as: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { no } = await who(ctx, args.as);
    if (no) return refused(no);
    const asked = args.q.slice(0, 100);
    const hits = (await allLists(ctx))
      .map((a) => ({ a, ...whyOf(asked, a.position ?? a.fileName, a.client) }))
      .filter((h) => h.match && (!args.year || h.a.year === args.year))
      .sort((x, y) => y.rank - x.rank || (y.a.year ?? 0) - (x.a.year ?? 0))
      .slice(0, LISTS_READ);
    type One = { p: Doc<"pastProfiles">; outcome: Outcome; same: boolean; lists: { id: string; position: string; client?: string; year?: number; tabs: string[]; why: string }[] };
    const people = new Map<string, One>();
    let read = 0;
    for (const h of hits) {
      if (read >= ROWS_READ) break;
      const rows = await ctx.db.query("pastProfiles").withIndex("by_assignment", (q) => q.eq("assignmentId", h.a._id)).take(ROWS_READ - read);
      read += rows.length;
      for (const p of rows) {
        const key = p.linkKey ?? (p.name ? `${p.name.toLowerCase()}|${h.a._id}` : (p._id as string));
        const on = { id: h.a._id as string, position: positionOf(h.a), client: hide(h.a.client), year: h.a.year, tabs: p.tabs ?? [], why: h.why };
        const had = people.get(key);
        const outcome = outcomeOf(p.comment, p.extra);
        if (!had) people.set(key, { p, outcome, same: h.match === 2, lists: [on] });
        else {
          had.lists.push(on);
          had.same ||= h.match === 2;
          // The newest list read first holds the newest word; a known outcome beats "not written".
          if (had.outcome === "unknown" && outcome !== "unknown") had.outcome = outcome;
          if (!had.p.url && p.url) had.p = { ...had.p, url: p.url };
          if (!had.p.phone && p.phone) had.p = { ...had.p, phone: p.phone };
        }
      }
    }
    const where = args.where?.slice(0, 100).trim();
    const everyone = [...people.values()]
      .filter(({ p }) => !args.has || (args.has === "phone" ? p.phone : p.url))
      .filter(({ p }) => !where || hasWords(where, [p.name, p.title, p.company, p.comment, ...(p.extra ?? []).map((c) => c.v)].join(" ")))
      .sort((x, y) => Number(y.same) - Number(x.same) || FIRST[x.outcome] - FIRST[y.outcome]);
    const outcomes: Record<Outcome, number> = { interested: 0, cv: 0, not: 0, noAnswer: 0, unknown: 0 };
    for (const o of everyone) outcomes[o.outcome] += 1;
    const kept = args.outcome ? everyone.filter((o) => o.outcome === args.outcome) : everyone;
    const { rows, ...paging } = args.all ? { rows: kept.slice(0, EXPORT_MAX), page: 1, pages: 1, total: kept.length } : pageOf(kept, args.page, HUNTED_A_PAGE);
    const out = [];
    for (const { p, outcome, lists } of rows) out.push(await personCard(ctx, p, outcome, lists, !args.all));
    return { ok: true as const, ...paging, lists: hits.length, similar: hits.filter((h) => h.match === 1).length, outcomes, people: out };
  },
});

type OnList = { id: string; position: string; client?: string; year?: number; tabs: string[]; why: string };

/** The desk's own record of the person, by their LinkedIn link: their CV opens from it. */
async function cvOf(ctx: QueryCtx, link?: string) {
  const slug = profileSlug(link);
  if (!slug) return undefined;
  for (const url of [`https://www.linkedin.com/in/${slug}`, `https://www.linkedin.com/in/${slug}/`, `https://lk.linkedin.com/in/${slug}`, `https://lk.linkedin.com/in/${slug}/`, `https://linkedin.com/in/${slug}`]) {
    const c = await ctx.db.query("candidates").withIndex("by_linkedinUrl", (q) => q.eq("linkedinUrl", url)).first();
    if (c && !c.mergedInto && !c.isDuplicateOf) return c._id as string;
  }
  return undefined;
}

/** One person as a card: everything a TA works from, at a glance. */
async function personCard(ctx: QueryCtx, p: Doc<"pastProfiles">, outcome: Outcome, lists: OnList[], withCv: boolean) {
  return {
    id: p._id as string,
    name: p.name?.trim() || undefined,
    title: p.title?.trim() || undefined,
    company: p.company?.trim() || undefined,
    url: p.url,
    phone: p.phone,
    comment: p.comment?.trim() || undefined,
    details: cleanDetails(p.extra),
    outcome,
    lists,
    candidateId: withCv ? await cvOf(ctx, p.url) : undefined,
  };
}

const BROWSE_MAX = 600;

/**
 * Open the warehouse's numbers (3 Dec, owner: "click 452 lists and see them all, click 51
 * clients and see the clients, click the people and page through them, load more when
 * needed"). `take` grows by a page each time "Load more" is pressed.
 */
export const browse = query({
  args: {
    kind: v.union(v.literal("lists"), v.literal("clients"), v.literal("people")),
    client: v.optional(v.string()),
    check: v.optional(v.boolean()),
    take: v.optional(v.number()),
    as: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { no } = await who(ctx, args.as);
    if (no) return refused(no);
    const take = Math.min(BROWSE_MAX, Math.max(1, Math.floor(args.take ?? 24)));
    const all = await allLists(ctx);
    if (args.kind === "clients") {
      const clients = overviewOf(all).allClients;
      return { ok: true as const, kind: "clients" as const, total: clients.length, clients: clients.slice(0, take) };
    }
    if (args.kind === "lists") {
      const kept = all
        .filter((a) => (!args.client || hide(a.client)?.toLowerCase() === args.client.toLowerCase()) && (!args.check || a.status === "check"))
        .sort((x, y) => (y.year ?? 0) - (x.year ?? 0) || y.peopleCount - x.peopleCount);
      return { ok: true as const, kind: "lists" as const, total: kept.length, lists: kept.slice(0, take).map(card) };
    }
    // ponytail: people come newest-saved first, one row per list they were on (27k rows have
    // no cheap "each person once" order); the searches above show each person once.
    const lists = new Map(all.map((a) => [a._id as string, a]));
    const rows = await ctx.db.query("pastProfiles").order("desc").take(take);
    const people = [];
    for (const p of rows) {
      const a = lists.get(p.assignmentId);
      const on = a ? [{ id: a._id as string, position: positionOf(a), client: hide(a.client), year: a.year, tabs: p.tabs ?? [], why: "" }] : [];
      people.push(await personCard(ctx, p, outcomeOf(p.comment, p.extra), on, true));
    }
    return { ok: true as const, kind: "people" as const, total: all.reduce((n, a) => n + a.peopleCount, 0), people };
  },
});

/** Ideas the desk wrote down for a kind of position (Idea Hub, 30 Nov decision: inside the Master Sheet). */
export const ideas = query({
  args: { q: v.string(), as: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { me, no } = await who(ctx, args.as);
    if (no !== undefined) return refused(no);
    // ponytail: every idea read and matched by words; add a search index past a few thousand.
    const all = await ctx.db.query("pastIdeas").order("desc").take(2000);
    const asked = args.q.slice(0, 100);
    const hits = all.filter((i) => !asked.trim() || whyOf(asked, i.position, undefined).match).slice(0, 30);
    const names = new Map<string, string>();
    for (const i of hits) if (!names.has(i.userId)) names.set(i.userId, (await ctx.db.get(i.userId))?.fullName.split(" ")[0] ?? "Someone");
    return {
      ok: true as const,
      ideas: hits
        .map((i) => ({ id: i._id as string, position: i.position, text: i.text, by: names.get(i.userId)!, at: i._creationTime, helped: i.helped.length, mine: i.helped.includes(me!._id) }))
        .sort((a, b) => b.helped - a.helped || b.at - a.at),
    };
  },
});

/** Write an idea down for a position, for whoever works it next. */
export const addIdea = mutation({
  args: { position: v.string(), text: v.string() },
  handler: async (ctx, args) => {
    const { me, no } = await who(ctx);
    if (no !== undefined) return refused(no);
    const position = args.position.trim().slice(0, 120);
    const text = args.text.trim().slice(0, 1000);
    if (!position || text.length < 5) return refused("Write the position and the idea.");
    await ctx.db.insert("pastIdeas", { userId: me!._id, position, text, helped: [] });
    return { ok: true as const };
  },
});

/** "This helped me" on an idea, or take it back. Helpful ideas come first. */
export const helped = mutation({
  args: { id: v.string() },
  handler: async (ctx, args) => {
    const { me, no } = await who(ctx);
    if (no !== undefined) return refused(no);
    const id = ctx.db.normalizeId("pastIdeas", args.id);
    const idea = id ? await ctx.db.get(id) : null;
    if (!idea) return refused("That idea is not here any more.");
    const on = idea.helped.includes(me!._id);
    await ctx.db.patch(idea._id, { helped: on ? idea.helped.filter((u) => u !== me!._id) : [...idea.helped, me!._id] });
    return { ok: true as const };
  },
});

// ---------------------------------------------------------------------------
// The library laid out like Openings (9 Dec 2026, owner): Year > Client > Position,
// built by pastWork/positions:build. CVs are not read yet, so a CV is its file, with
// the person only when the same file is already a candidate here.

const POSITIONS_A_PAGE = 24;
const FILES_A_PAGE = 30;
const SHEET_ROWS_A_PAGE = 50;
const ROOT_KEY = "sharepoint/CVUploads/ORIGINAL/";

/** The person in AURA a library file belongs to (16 Dec 2026): through any CV of theirs with this
 *  file's fingerprint (the import keeps an older CV as history), else the record's own file;
 *  a merged record answers as the one it was merged into. */
async function personOfFile(ctx: QueryCtx, sha256: string): Promise<Doc<"candidates"> | null> {
  const uploads = await ctx.db.query("cvUploads").withIndex("by_fileHash", (q) => q.eq("fileHash", sha256)).take(5);
  let c: Doc<"candidates"> | null = null;
  for (const u of uploads) if (!c && u.candidateId) c = await ctx.db.get(u.candidateId);
  c ??= await ctx.db.query("candidates").withIndex("by_fileHash", (q) => q.eq("fileHash", sha256)).first();
  for (let hops = 0; c?.mergedInto && hops < 3; hops++) c = await ctx.db.get(c.mergedInto);
  return c && !c.mergedInto ? c : null;
}

/** What a warehouse CV's card shows at a glance (16 Dec 2026, owner: the Pipeline card, read from
 *  the CV, nothing missing drawn). Contact shows as on hunted people (owner, 3 Dec 2026). */
const fileCard = (c: Doc<"candidates">) => ({
  candidateId: c._id as string,
  name: hide(c.fullName),
  title: hide(c.currentJobTitle),
  company: hide(c.currentEmployer),
  location: c.location || undefined,
  years: c.totalExperienceYears ?? undefined,
  noticeDays: c.noticePeriodDays ?? c.cvDetailsRead?.noticePeriodDays ?? undefined,
  currentSalary: c.currentSalary ?? c.cvDetailsRead?.currentSalary ?? undefined,
  expectedSalary: c.expectedSalary ?? c.cvDetailsRead?.expectedSalary ?? undefined,
  degree: hide(c.educationDegree),
  skills: (c.skills ?? []).slice(0, 6),
  phone: c.phone || undefined,
  email: c.email || undefined,
  linkedin: c.linkedinUrl || undefined,
});

const positionCard = (p: Doc<"pastPositions">) => ({
  id: p._id as string,
  year: p.year,
  client: hide(p.client) ?? p.client,
  position: p.position ? (hide(p.position) ?? p.position) : `Files in ${p.client || p.year}`,
  cvs: p.cvs,
  // 16 Dec 2026: SharePoint's own file count, the different CVs, and those already a person in AURA.
  files: p.files ?? p.cvs + p.sheets + p.other,
  uniqueCvs: p.uniqueCvs ?? p.cvs,
  inAura: p.inAura ?? 0,
  sheets: p.sheets,
  lists: p.assignmentIds.length,
  people: p.people,
});

/** The year tabs: how many positions and CVs each holds, newest first. */
export const years = query({
  args: { as: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { no } = await who(ctx, args.as);
    if (no) return refused(no);
    // ponytail: a few thousand small rows read whole; keep a stored count if this grows past ~10k.
    const all = await ctx.db.query("pastPositions").collect();
    const by = new Map<string, { year: string; positions: number; cvs: number }>();
    for (const p of all) {
      const y = by.get(p.year) ?? { year: p.year, positions: 0, cvs: 0 };
      y.positions++;
      y.cvs += p.cvs;
      by.set(p.year, y);
    }
    return { ok: true as const, built: all.length > 0, years: [...by.values()].sort((a, b) => yearRank(a.year) - yearRank(b.year)) };
  },
});

/** One year's positions, client A-Z, a page at a time; or found by words across the years. */
export const positions = query({
  args: {
    year: v.optional(v.string()),
    client: v.optional(v.string()),
    q: v.optional(v.string()),
    paginationOpts: paginationOptsValidator,
    as: v.optional(v.string()),
  },
  handler: async (ctx, args) => {
    const { no } = await who(ctx, args.as);
    if (no) return refused(no);
    const asked = (args.q ?? "").trim().slice(0, 100);
    if (asked) {
      const found = await ctx.db
        .query("pastPositions")
        .withSearchIndex("search_label", (q) => (args.year ? q.search("label", asked).eq("year", args.year) : q.search("label", asked)))
        .take(POSITIONS_A_PAGE * 2);
      return { ok: true as const, page: found.map(positionCard), isDone: true, continueCursor: "" };
    }
    if (!args.year) return refused("Pick a year.");
    const numItems = Math.min(args.paginationOpts.numItems, POSITIONS_A_PAGE);
    const out = await ctx.db
      .query("pastPositions")
      .withIndex("by_place", (q) => (args.client ? q.eq("year", args.year!).eq("client", args.client) : q.eq("year", args.year!)))
      .paginate({ ...args.paginationOpts, numItems });
    return { ok: true as const, page: out.page.map(positionCard), isDone: out.isDone, continueCursor: out.continueCursor };
  },
});

/** A position's page: its header, the read L sheets with what happened, and its sheet files. */
export const position = query({
  args: { id: v.string(), as: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { no } = await who(ctx, args.as);
    if (no) return refused(no);
    const id = ctx.db.normalizeId("pastPositions", args.id);
    const p = id ? await ctx.db.get(id) : null;
    if (!p) return refused("That position is not here any more.");
    const outcomes: Record<Outcome, number> = { interested: 0, cv: 0, not: 0, noAnswer: 0, unknown: 0 };
    let saved = 0;
    const lists = [];
    const readKeys = new Map<string, string>();
    for (const aid of p.assignmentIds) {
      const a = await ctx.db.get(aid);
      if (!a) continue;
      lists.push(card(a));
      readKeys.set(`sharepoint${a.path}/${a.fileName}`, a._id);
      // ponytail: 1,500 people a list, as list() reads; the biggest old lists are under 600.
      for (const x of await ctx.db.query("pastProfiles").withIndex("by_assignment", (q) => q.eq("assignmentId", aid)).take(1500)) {
        saved++;
        outcomes[outcomeOf(x.comment, x.extra)] += 1;
      }
    }
    const files = await ctx.db
      .query("pastFiles")
      .withIndex("by_place", (q) => q.eq("year", p.year).eq("client", p.client || undefined).eq("position", p.position || undefined))
      .take(2000);
    const sheetFiles = await Promise.all(
      files
        .filter((f) => f.kind === "sheet")
        .map(async (f) => ({
          key: f.key, name: f.name, size: f.size, listId: readKeys.get(f.key),
          // A sheet that is not an L list, read cell for cell (17 Dec 2026): opens as rows.
          rowsRead: !readKeys.has(f.key) && !!(await ctx.db.query("pastSheets").withIndex("by_key", (q) => q.eq("key", f.key)).first()),
        })),
    );
    return {
      ok: true as const,
      position: positionCard(p),
      overview: { saved, approached: saved - outcomes.unknown, ...outcomes },
      lists,
      sheetFiles,
    };
  },
});

/** A position's CVs, a page at a time: the file, and the person when we already hold that file. */
export const files = query({
  args: { id: v.string(), q: v.optional(v.string()), paginationOpts: paginationOptsValidator, as: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { no } = await who(ctx, args.as);
    if (no) return refused(no);
    const id = ctx.db.normalizeId("pastPositions", args.id);
    const p = id ? await ctx.db.get(id) : null;
    if (!p) return refused("That position is not here any more.");
    const out = await ctx.db
      .query("pastFiles")
      .withIndex("by_place", (q) => q.eq("year", p.year).eq("client", p.client || undefined).eq("position", p.position || undefined))
      .paginate({ ...args.paginationOpts, numItems: Math.min(args.paginationOpts.numItems, FILES_A_PAGE) });
    const asked = (args.q ?? "").slice(0, 100);
    // ponytail: words filter the page read, not the folder; folders hold a few hundred CVs.
    // One CV saved twice in a folder shows once (16 Dec 2026; repeats across pages are not caught).
    const once = new Set<string>();
    const cvs = out.page.filter((f) => f.kind === "cv" && hasWords(asked, f.name) && !once.has(f.sha256) && !!once.add(f.sha256));
    const page = await Promise.all(cvs.map(async (f) => {
      const held = await personOfFile(ctx, f.sha256);
      return {
        key: f.key,
        name: f.name,
        size: f.size,
        ext: (f.name.match(/\.(\w+)$/)?.[1] ?? "").toLowerCase(),
        person: held ? fileCard(held) : undefined,
      };
    }));
    return { ok: true as const, page, isDone: out.isDone, continueCursor: out.continueCursor };
  },
});

/** A read sheet as the team kept it: its tabs, and one tab's rows with every column. */
export const sheetFile = query({
  args: { listId: v.string(), tab: v.optional(v.string()), page: v.optional(v.number()), as: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { no } = await who(ctx, args.as);
    if (no) return refused(no);
    const id = ctx.db.normalizeId("pastAssignments", args.listId);
    const a = id ? await ctx.db.get(id) : null;
    if (!id || !a) return refused("That sheet is not here any more.");
    const tabs = (await ctx.db.query("pastTabs").withIndex("by_assignment", (q) => q.eq("assignmentId", id)).take(40)).sort((x, y) => x.sheet - y.sheet);
    const tab = tabs.find((t) => t.name === args.tab) ?? tabs[0];
    const all = await ctx.db.query("pastProfiles").withIndex("by_assignment", (q) => q.eq("assignmentId", id)).take(1500);
    const rows = all.filter((p) => !tab || (p.tabs ?? []).includes(tab.name) || (!p.tabs && p.sheet === tab.sheet)).sort((x, y) => x.row - y.row);
    const sheet = sheetRows(rows, tab?.name);
    const { rows: shown, ...paging } = pageOf(sheet.rows, args.page, SHEET_ROWS_A_PAGE);
    return {
      ok: true as const,
      file: { name: a.fileName, key: `sharepoint${a.path}/${a.fileName}` },
      tabs: tabs.map((t) => t.name),
      tab: tab?.name,
      columns: sheet.columns,
      rows: shown,
      ...paging,
    };
  },
});

/** A spreadsheet that is not an L list, as the team kept it (17 Dec 2026): its tabs, one tab's rows
 *  50 at a time, every cell, and the AURA person a row's own phone or email proved (pastWork/sheetRows). */
export const sheetRowsOf = query({
  args: { key: v.string(), tab: v.optional(v.string()), page: v.optional(v.number()), as: v.optional(v.string()) },
  handler: async (ctx, args) => {
    const { no } = await who(ctx, args.as);
    if (no) return refused(no);
    const sheet = await ctx.db.query("pastSheets").withIndex("by_key", (q) => q.eq("key", args.key)).first();
    if (!sheet) return refused("That sheet is not read into AURA yet.");
    const tab = sheet.tabs.find((t) => t.name === args.tab) ?? sheet.tabs.find((t) => t.rows > 0) ?? sheet.tabs[0];
    // The first row names the columns, as in the L sheets, unless it already holds a phone or email
    // (a tracker kept with no heading): then the columns are Excel's letters.
    const first = tab
      ? await ctx.db.query("pastSheetRows").withIndex("by_key_tab_row", (q) => q.eq("key", sheet.key).eq("tab", tab.name)).first()
      : null;
    const headed = !!first && !first.candidateId && first.cells.some((c) => c) && !/@|\d{9}/.test(first.cells.join(" ").replace(/[\s-]/g, ""));
    const skip = headed ? 1 : 0;
    const total = Math.max(0, (tab?.rows ?? 0) - skip);
    const pages = Math.max(1, Math.ceil(total / SHEET_ROWS_A_PAGE));
    const page = Math.min(Math.max(1, Math.floor(args.page ?? 1)), pages);
    const rows = tab
      ? await ctx.db
          .query("pastSheetRows")
          .withIndex("by_key_tab_row", (q) => q.eq("key", sheet.key).eq("tab", tab.name).gt("row", skip + (page - 1) * SHEET_ROWS_A_PAGE))
          .take(SHEET_ROWS_A_PAGE)
      : [];
    const letter = (i: number): string => (i < 26 ? String.fromCharCode(65 + i) : letter(Math.floor(i / 26) - 1) + String.fromCharCode(65 + (i % 26)));
    const columns = Array.from({ length: tab?.cols ?? 0 }, (_, i) => (headed && first!.cells[i]) || (headed ? "" : letter(i)));
    const people = new Map<string, { id: string; name: string } | null>();
    for (const r of rows) {
      if (!r.candidateId || people.has(r.candidateId)) continue;
      const c = await ctx.db.get(r.candidateId);
      people.set(r.candidateId, c && !c.mergedInto ? { id: c._id, name: c.fullName || "Unnamed" } : null);
    }
    return {
      ok: true as const,
      file: { name: sheet.name, key: sheet.key },
      tabs: sheet.tabs.map((t) => t.name),
      tab: tab?.name,
      columns,
      matched: sheet.matched,
      rows: rows.map((r) => ({ row: r.row, cells: r.cells, person: r.candidateId ? people.get(r.candidateId) ?? undefined : undefined })),
      total, page, pages,
    };
  },
});

/** The file link's check: a library file, for someone on the desk (pastFile:link signs it). */
export const fileFor = internalQuery({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    const { no } = await who(ctx);
    if (no) return refused(no);
    if (!key.startsWith(ROOT_KEY)) return refused("That file is not in the old library.");
    const f = await ctx.db.query("pastFiles").withIndex("by_key", (q) => q.eq("key", key)).first();
    return f ? { ok: true as const, name: f.name } : refused("That file is not in the old library.");
  },
});
