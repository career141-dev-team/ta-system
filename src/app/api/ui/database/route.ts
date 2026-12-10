/**
 * The new UI's Database chat on real candidates (Part 3 of Ask AURA, 20 Nov).
 * The chat used to answer from twelve made-up people; it now runs the old
 * Database search (database/results/page.tsx) through the same engine and the
 * same desk rules, so the chat and the old page find the same people.
 *
 * POST { q, mode?, full? }: `q` is the chat's messages one per line (a later
 * message changes an earlier one, as the old search reads them). Natural words
 * get the engine's quick deterministic answer (about a second) unless it is
 * already held; `full: true` waits for the full engine (models read the
 * sentence and re-rank), which the chat asks for right after, to replace the
 * quick list. Boolean runs the expression over every CV holding its words.
 * Read only: nothing is saved here.
 *
 * Who is asking: the person's Clerk session token (Bearer), read by Clerk exactly
 * like the old page's cookie; they need database.read, as the old search does.
 * Only new.career141.com may call it from a browser.
 */
import { NextRequest, NextResponse } from "next/server";
import { openableCvs } from "@/data/convex/backend";
import { primeStore } from "@/data/prime";
import { repo } from "@/data/store";
import { EMPTY_CRITERIA } from "@/data/types";
import { can } from "@/lib/auth";
import { chipAgent, chipReadLine, chipScore, chipSearch, genderAsked, genderByName, limitAsked, type ChipHit } from "@/lib/chipSearchClient";
import { booleanScore, booleanTerms } from "@/lib/booleanScore";
import { cachedEngineSearch, deskCriteria, engineSearch, incompleteProblem, quickEngineSearch, type EngineSearch } from "@/lib/engineSearch";
import { conversationText, describe, parseBoolean, parseConversation, parseQuery } from "@/lib/query";
import { keywordRetrieve } from "@/lib/retrieve";
import { currentUser } from "@/lib/session";
import { cleanReply, countFits, searchStart, personOf, asNear, educationAsked, byEducation, markCvs, moreOf, oneEach, readPage, readSearchBody, ROWS, type UiPerson } from "@/lib/uiDatabase";
import { uiCors } from "@/lib/uiCors";
import { safeErrorMessage } from "@/lib/userError";

export const dynamic = "force-dynamic";

// The same ceiling the old results page asks the engine for.
const ENGINE_LIMIT = 400;

const cors = (req: Request) => uiCors(req.headers.get("origin"), "POST, OPTIONS");
const answer = (req: Request, body: unknown, status = 200) => NextResponse.json(body, { status, headers: cors(req) });

const withCvs = async (rows: UiPerson[]) => markCvs(rows, await openableCvs(rows.map((r) => r.id as UiPerson["id"])));

export function OPTIONS(req: Request) {
  return new NextResponse(null, { status: 204, headers: cors(req) });
}

// 26 Nov 2026: 28,002 records (Aug-Sep CV import) were never filled from their CV: no name,
// no email, no phone, no CV file. A TA cannot reach them, so they are not shown (owner: "hide them").
// The data layer (src/lib/live/mapLive.ts) writes "Unnamed candidate" into an empty name, so that counts as none.
const realName = (n?: string | null) => !!n?.trim() && n.trim() !== "Unnamed candidate";
const reachable = (c: { fullName?: string | null; email?: string | null; phone?: string | null }) =>
  !!(realName(c.fullName) || c.email?.trim() || c.phone?.trim());

export async function POST(req: NextRequest) {
  const user = await currentUser();
  if (!user) return answer(req, { ok: false, message: "Sign in to continue." }, 401);
  const may = can(user, "database.read");
  if (!may.ok) return answer(req, { ok: false, message: may.message }, 403);
  const body = await req.json().catch(() => null);
  // The next page of a search's people (2 Dec 2026): ids and scores the search already gave, read as rows.
  const page = readPage(body);
  if (page) {
    await primeStore({ candidateIds: page.map((r) => r[0]) });
    const rows = page.flatMap(([id, fit, unsure, why]) => {
      const c = repo.candidate(id);
      return c && reachable(c) ? [{ ...personOf(c, fit, why), ...(unsure ? { unsure: true } : {}) }] : [];
    });
    return answer(req, { ok: true, rows: await withCvs(oneEach(rows)) });
  }
  const read = readSearchBody(body);
  if (!read.ok) return answer(req, read, 400);
  const { q, mode, full, currentIds, guide, chatId, within } = read.body;
  // 23 Nov: the tables (vocabulary, openings) only. This route reads applications for one thing, the
  // availability rule (free / in a pipeline / placed before) in searchDatabase, and its rows carry no
  // pipeline markers, so the ~10k applications are loaded below only when the search asks for that rule.
  await primeStore({});

  if (mode === "boolean") {
    const error = parseBoolean(q).error;
    if (error) return answer(req, { ok: false, message: error }, 400);
    try {
      // Every CV holding one of the words first; the expression is then checked on each (old page, 21 Sep).
      await primeStore({ candidateIds: await keywordRetrieve(booleanTerms(q), 1200) });
    } catch (e) {
      return answer(req, { ok: false, message: safeErrorMessage(e, "The database could not be searched. Try again.") }, 502);
    }
    const terms = booleanTerms(q);
    const { results } = repo.searchDatabase(EMPTY_CRITERIA, { boolean: q, limit: Number.MAX_SAFE_INTEGER });
    const ranked = oneEach(
      results
        .filter((r) => reachable(r.candidate))
        .map((r) => ({ c: r.candidate, s: booleanScore(terms, r.candidate) }))
        .sort((a, b) => (b.s?.overall ?? 0) - (a.s?.overall ?? 0))
        .map(({ c, s }) => ({ c, fit: s?.overall ?? null, why: s?.reasons[0] ?? "", name: c.fullName, company: c.currentEmployer ?? "" })),
    );
    const rows = ranked.slice(0, ROWS).map(({ c, fit, why }) => personOf(c, fit, why));
    const rest = moreOf(ranked.slice(ROWS, 5000).map(({ c, fit, why }) => ({ id: c.id, fit: fit ?? 50, reason: why })));
    return answer(req, { ok: true, total: ranked.length, rows: await withCvs(rows), ...(rest.length ? { more: rest } : {}), read: null, chips: [], refining: false, problem: ranked.length ? null : "Nothing in the database matched that search." });
  }

  // 26 Nov 2026: the chip search answers first (one final answer, no quick pass);
  // the old engine below runs only when it cannot answer.
  // "Female/male only": the other gender is removed by name BEFORE the search's AI check, so the
  // check is spent on people who can be shown (records rarely say male or female; cards hold no names).
  // A project's guidelines (28 Nov 2026, like ChatGPT Projects) are read as the first thing said in
  // the chat, so every search in the project keeps them; the TA's own later words still win.
  // A new job in the chat starts a new search for the word-reading searches below (the smart search reads
  // the whole chat and decides itself).
  const vocab = repo.vocabulary();
  const all = q.split("\n");
  // "doctors" must find the title "Doctor": the message is read as typed and with plurals made single.
  const titlesOf = (s: string) => [...new Set([...parseQuery(s, vocab).criteria.titles, ...parseQuery(s.replace(/\b([a-z]{3,})s\b/gi, "$1"), vocab).criteria.titles])];
  const from = searchStart(all, titlesOf);
  const current = all.slice(from).join("\n");
  const said = guide ? `${guide}\n${current}` : current;
  const want = genderAsked(said);
  const edu = educationAsked(said);
  // Up to 200 when the recruiter asks for all of them (1 Dec 2026: "give me all 154").
  const askedLimit = limitAsked(said, 200);
  // At least 20 shown whatever number is asked (owner 30 Nov 2026); a bigger number wins.
  const cap = askedLimit ? Math.max(askedLimit, 20) : ROWS;
  const turns = guide ? [`Project guidelines (keep them for every search here): ${guide}`, ...q.split("\n")] : q.split("\n");

  // "Ask AURA to narrow this list" on See all (owner 9 Dec 2026: "inside the list only, not all the 1059 and
  // 1500 people, and not a new chat"). AURA reads the whole chat plus the new words as one search, and only
  // people already in the list are kept, in AURA's order. No chat id: the chat's own last search is untouched.
  if (within?.length) {
    const keep = new Set(within);
    const ans = await chipAgent({ turns, wantGender: want, limit: askedLimit, v2: user.role === "admin" });
    let picked: { id: string; fit: number; reason: string; unsure?: boolean }[] | null = ans
      ? ans.candidates.filter((c) => keep.has(c.id)).map((c) => ({ id: c.id, fit: c.fit, reason: c.reason, unsure: c.tier === "unconfirmed" }))
      : null;
    if (!picked) {
      const chip = await chipSearch(turns);
      picked = chip ? chip.hits.filter((h) => keep.has(h.id)).map((h) => ({ id: h.id, fit: chipScore(h.score), reason: h.aiWhy || h.why.join(" · ") })) : null;
    }
    if (!picked) return answer(req, { ok: false, message: "AURA could not narrow the list just now. Try again." }, 502);
    const head = picked.slice(0, ROWS + 30);
    if (head.length) await primeStore({ candidateIds: head.map((x) => x.id) });
    const rows = oneEach(
      head.flatMap((x) => {
        const c = repo.candidate(x.id);
        return c && reachable(c) ? [{ ...personOf(c, x.fit, x.reason), ...(x.unsure ? { unsure: true } : {}) }] : [];
      }),
    ).slice(0, ROWS);
    const onPage = new Set(rows.map((r) => r.id));
    const rest = moreOf(picked.slice(ROWS).filter((x) => !onPage.has(x.id)).map((x) => ({ id: x.id, fit: x.fit, reason: x.reason, ...(x.unsure ? { tier: "unconfirmed" } : {}) })));
    return answer(req, {
      ok: true,
      total: rows.length + rest.length,
      rows: await withCvs(rows),
      ...(rest.length ? { more: rest } : {}),
      read: ans?.read || null,
      chips: [],
      refining: false,
      problem: rows.length ? null : "Nobody in this list matches that.",
    });
  }

  // 27 Nov 2026: try the tool-calling agent over the 94,830-card chip search engine first.
  // It handles arbitrary constraints ("Healthcare or Hospitality only", "show top 10",
  // follow-up comparisons/refinements) and falls back cleanly to chipSearch below if unavailable.
  const fm = (g: unknown): "f" | "m" | null => (g === "female" || g === "f" ? "f" : g === "male" || g === "m" ? "m" : null);
  const knownGenders: Record<string, "f" | "m"> = {};
  // 28 Nov 2026: "Manish Mittal where is his location" got "not found" with his CV open beside the
  // chat. The cards hold no names, so the agent could not tell that the name was someone on screen.
  // The names of the people on screen (only those) now go with the question.
  const screenNames: Record<string, string> = {};
  if (currentIds?.length) {
    await primeStore({ candidateIds: currentIds });
    for (const id of currentIds) {
      const c = repo.candidate(id);
      if (realName(c?.fullName)) screenNames[id] = c!.fullName!.trim().slice(0, 80);
      const g = want ? fm(String(c?.gender ?? "").toLowerCase()) : null;
      if (g) knownGenders[id] = g;
    }
  }
  const agentAns = await chipAgent({
    turns,
    currentIds,
    genders: knownGenders,
    names: screenNames,
    wantGender: want,
    limit: askedLimit,
    // The service decides who gets the query agent (off / test / on; "on" since 30 Nov 2026).
    // In "test" only an admin's chat asks for it, which keeps a way back to a trial.
    v2: user.role === "admin",
    ...(chatId ? { chatId } : {}),
  });
  if (agentAns) {
    try {
      // Everyone found is handed over best first (2 Dec 2026); the first page is read here, with room for the
      // unreachable ones dropped below, and the rest go to the chat as ids to ask for a page at a time.
      const head = agentAns.candidates.slice(0, Math.max(cap, ROWS) + 30);
      const more = moreOf(agentAns.candidates.slice(head.length));
      const ids = head.map((c) => c.id);
      if (ids.length) await primeStore({ candidateIds: ids });
      let found = head
        .map((a) => ({ a, c: repo.candidate(a.id) }))
        .filter((x): x is { a: (typeof agentAns.candidates)[number]; c: NonNullable<typeof x.c> } => !!x.c && reachable(x.c));
      // The last safety net for a gender asked, on both agents (30 Nov 2026: the query agent's lists
      // held men whose gender was not on file). `want` reads only the current search's messages
      // (searchStart), and is null when they ask for both, so a "male" after "female" is not undone.
      if (want && found.length) {
        const mine = want === "female" ? "f" : "m";
        const resolved = found.map((x) => fm(x.a.gender) ?? fm(String(x.c.gender ?? "").toLowerCase()));
        const askNames = found.map((x, i) => (resolved[i] ? "" : x.c.fullName ?? ""));
        const byName = askNames.some(Boolean) ? await genderByName(askNames) : [];
        const withG = found.map((x, i) => ({ ...x, g: resolved[i] ?? byName?.[i] ?? "?" }));
        found = withG
          .map((x) => (x.g === "?" ? { ...x, a: { ...x.a, tier: "unconfirmed" as const, reason: x.a.reason || "Gender not on file" } } : x))
          .filter((x) => x.g === mine || x.g === "?")
          .sort((x, y) => {
            // The asked gender first, then "not on file"; inside each, confirmed first.
            const gDiff = (y.g === mine ? 1 : 0) - (x.g === mine ? 1 : 0);
            if (gDiff !== 0) return gDiff;
            const tierDiff = (y.a.tier === "confirmed" ? 1 : 0) - (x.a.tier === "confirmed" ? 1 : 0);
            if (tierDiff !== 0) return tierDiff;
            return y.a.fit - x.a.fit;
          });
      }
      const named = (x: (typeof found)[number]) => realName(x.c.fullName);
      found = [...found.filter(named), ...found.filter((x) => !named(x))];
      // "unsure": the agent could not confirm everything asked for this person (something is not on
      // file). They come after the confirmed people whatever their score, so the screen says why.
      const ed = byEducation(oneEach(found.map(({ a, c }) => ({ ...personOf(c, a.fit, a.reason), ...(a.tier === "unconfirmed" ? { unsure: true } : {}) }))), edu);
      const rows = ed.rows.slice(0, cap);
      // Read but not on this page: they lead the next one.
      const onPage = new Set(rows.map((r) => r.id));
      const spare = ed.rows.slice(cap).map((r) => found.find((x) => x.a.id === r.id)!.a);
      const rest = askedLimit || edu ? [] : [...moreOf(spare.filter((a) => !onPage.has(a.id))), ...more];
      // The chat shows plain text: a model's **bold** or `code` marks would show as symbols.
      const plain = cleanReply;
      if (rows.length || agentAns.reply) {
        return answer(req, {
          ok: true,
          total: askedLimit || edu ? rows.length : Math.max(rows.length + rest.length, agentAns.total),
          rows: await withCvs(rows),
          ...(rest.length ? { more: rest } : {}),
          read: agentAns.read || null,
          reply: agentAns.reply ? countFits(plain(agentAns.reply), rows.length, agentAns.total) : null,
          trail: agentAns.trail?.length ? agentAns.trail.slice(0, 12) : undefined,
          chips: [],
          refining: false,
          problem: ed.note,
        });
      }
    } catch {
      // Fall through to standard chipSearch below.
    }
  }

  const narrow = want
    ? async (hits: ChipHit[]) => {
        const pool = hits.slice(0, 300);
        await primeStore({ candidateIds: pool.map((h) => h.id) });
        const people = pool.map((h) => ({ h, c: repo.candidate(h.id) }));
        // The search card first (NIC, "Mrs", "Gender:" lines in the CV: 14,849 known), then the AURA record.
        const known = people.map((x) => fm(x.h.gender) ?? fm(String(x.c?.gender ?? "").toLowerCase()));
        // The name only for the rest, so fewer names go to the model.
        const ask = people.map((x, i) => (known[i] || !x.c ? "" : x.c.fullName ?? ""));
        const byName = ask.some(Boolean) ? await genderByName(ask) : [];
        const mine = want === "female" ? "f" : "m";
        // sure: known or the name clearly says; maybe: nobody can tell; the rest leave.
        const sure: string[] = [], maybe: string[] = [], genders: Record<string, "f" | "m"> = {};
        people.forEach((x, i) => {
          if (!x.c || !reachable(x.c)) return;
          const g = known[i] ?? byName?.[i] ?? "?";
          if (g === "f" || g === "m") genders[x.h.id] = g;
          if (g === mine) sure.push(x.h.id);
          else if (g === "?") maybe.push(x.h.id);
        });
        return byName ? { ids: [...sure, ...maybe], genders } : null;
      }
    : undefined;
  const chip = await chipSearch(turns.slice(turns.length - (all.length - from)), narrow);
  if (chip && (chip.hits.length || chip.near?.length)) {
    try {
      const pool = chip.hits.slice(0, ROWS * 3);
      await primeStore({ candidateIds: pool.map((h) => h.id) });
      let found = pool
        .map((h) => ({ h, c: repo.candidate(h.id) }))
        .filter((x): x is { h: ChipHit; c: NonNullable<typeof x.c> } => !!x.c && reachable(x.c));
      // 26 Nov 2026: when the AI check passed 5 or more, only checked people are shown - the
      // unchecked ones after them were weak (cement, tea, seafood for a hospital brief).
      const checked = found.filter((x) => x.h.ai != null);
      if (checked.length >= 5) found = checked;
      // Records with no name (a CV read, no name saved) go to the end, never on top.
      const named = (x: (typeof found)[number]) => realName(x.c.fullName);
      found = [...found.filter(named), ...found.filter((x) => !named(x))];
      const ed = byEducation(found.map(({ h, c }) => personOf(c, chipScore(h.score), h.aiWhy || h.why.join(" · "))), edu);
      const rows = ed.rows.slice(0, cap);
      // 30 Nov 2026: fewer than asked (10 when no number) - fill with the nearest others, marked and
      // scored low. A gender asked for is never loosened.
      const short = Math.max(askedLimit ?? 0, 20) - rows.length;
      if (short > 0 && chip.near?.length) {
        const spare = chip.near.slice(0, short * 4);
        await primeStore({ candidateIds: spare.map((h) => h.id) });
        const shown = new Set<string>(rows.map((r) => r.id));
        let extra = spare
          .map((h) => ({ h, c: repo.candidate(h.id) }))
          .filter((x): x is { h: ChipHit; c: NonNullable<typeof x.c> } => !!x.c && reachable(x.c) && !shown.has(x.h.id));
        if (want) {
          const mine = want === "female" ? "f" : "m";
          const known = extra.map((x) => fm(x.h.gender) ?? fm(String(x.c.gender ?? "").toLowerCase()));
          const ask = extra.map((x, i) => (known[i] ? "" : x.c.fullName ?? ""));
          const byName = ask.some(Boolean) ? await genderByName(ask) : [];
          // Only people recorded or clearly named as asked: filling must not bring the other gender in.
          extra = extra.filter((_, i) => (known[i] ?? byName?.[i]) === mine);
        }
        const near = byEducation(extra.map(({ h, c }) => asNear(personOf(c, chipScore(h.score), h.aiWhy || h.why.join(" · ")))), edu);
        rows.push(...near.rows.slice(0, short));
      }
      if (rows.length || ed.note) {
        const shownIds = new Set(rows.map((r) => r.id));
        const spare = askedLimit || edu ? [] : moreOf(ed.rows.slice(cap).filter((r) => !shownIds.has(r.id)).map((r) => ({ id: r.id, fit: r.score ?? 50, reason: r.why })));
        const tail = askedLimit || edu || checked.length >= 5 ? [] : moreOf(chip.hits.slice(pool.length, 5000).filter((h) => !shownIds.has(h.id)).map((h) => ({ id: h.id, fit: chipScore(h.score), reason: h.aiWhy || h.why.join(" · ") })));
        const rest = [...spare, ...tail];
        return answer(req, { ok: true, total: askedLimit || edu ? rows.length : Math.max(rows.length + rest.length, chip.total), rows: await withCvs(rows), ...(rest.length ? { more: rest } : {}), read: chipReadLine(chip) || null, chips: [], refining: false, problem: ed.note });
      }
    } catch {
      // The records could not be read: the old engine below answers instead.
    }
  }

  const criteria = parseConversation(said, vocab).criteria;
  if (criteria.availability !== "any") await primeStore({ allApplications: true });
  let engine: EngineSearch | null = cachedEngineSearch(said, criteria, ENGINE_LIMIT);
  let refining = false;
  let problem: string | null = null;
  try {
    if (!engine && full) engine = await engineSearch(said, criteria, ENGINE_LIMIT);
    if (!engine) {
      // Started now so the full answer is held when the chat asks for it next.
      engineSearch(said, criteria, ENGINE_LIMIT).catch(() => undefined);
      engine = await quickEngineSearch(said, criteria, ENGINE_LIMIT);
      refining = true;
    }
  } catch (e) {
    // The engine needs a model; the words still work without one (old page's fallback).
    problem = `Ranked on words only - the matching engine could not run (${safeErrorMessage(e, "try again")}).`;
    refining = false;
    try {
      await primeStore({ candidateIds: await keywordRetrieve([conversationText(said), ...criteria.titles, ...criteria.skills.slice(0, 3)], 150) });
    } catch (inner) {
      return answer(req, { ok: false, message: safeErrorMessage(inner, "The database could not be searched. Try again.") }, 502);
    }
  }

  const hits = new Map((engine?.hits ?? []).map((h, i) => [h.candidateId, { ...h, at: i }]));
  if (engine) await primeStore({ candidateIds: [...hits.keys()] });
  // The engine finds and ranks; the desk's own rules (place, years, notice, salary) still narrow, never reorder.
  const { results, total } = repo.searchDatabase(engine ? deskCriteria(criteria) : criteria, {
    limit: Number.MAX_SAFE_INTEGER,
    similarity: engine ? new Map([...hits].map(([id, h]) => [id, h.score / 100])) : undefined,
    floor: 0,
  });
  if (engine) results.sort((a, b) => (hits.get(a.candidate.id)?.at ?? Infinity) - (hits.get(b.candidate.id)?.at ?? Infinity));
  const ed = byEducation(
    results.slice(0, edu ? ROWS * 3 : ROWS).map((r) => {
      const h = hits.get(r.candidate.id);
      return personOf(r.candidate, h ? h.score : null, h?.reason ?? "");
    }),
    edu,
  );
  const rows = ed.rows.slice(0, ROWS);
  const rest = edu ? [] : moreOf(results.slice(ROWS, 5000).filter((r) => reachable(r.candidate)).map((r) => { const h = hits.get(r.candidate.id); return { id: r.candidate.id, fit: h ? h.score : 50, reason: h?.reason ?? "" }; }));
  if (ed.note && !problem) problem = ed.note;
  if (engine?.incomplete?.length) problem = incompleteProblem(engine.incomplete);
  else if (!problem && !total) problem = "Nothing in the database matched that search.";
  return answer(req, {
    ok: true,
    total: edu ? rows.length : Math.max(rows.length + rest.length, total),
    rows: await withCvs(rows),
    ...(rest.length ? { more: rest } : {}),
    read: engine?.interpretation?.interpretation || null,
    chips: describe(criteria).map((c) => c.label),
    refining,
    problem,
    // The backend's own words for a part that did not run (20 Nov), not shown
    // on screen: "the word search" failed after 10 s, not at the 30 s wait, and
    // the reason was thrown away. Our sentences around the server's message;
    // never the request, so never the admin key (convexServer).
    detail: engine?.incomplete?.length ? engine.incomplete.map((d) => d.slice(0, 300)) : undefined,
  });
}
