/**
 * The cards in Postgres (8 Dec 2026, owner: the chip search moves off the cards
 * file and the throwaway SQLite copy onto the `chip_search` database in the
 * server's own Postgres; at 96k candidates, ~90k more coming).
 *
 * Two logins, from /opt/chip-search/db.env:
 *   CHIP_PG_URL       chip_writer: the store (cards, cv_rows) and the agent's tables
 *   CHIP_PG_READ_URL  chip_reader: the agent's own SQL, read only, 2 s a query
 *
 * The store is the master copy: `cards` (one Profile per candidate, as jsonb,
 * no name/email/phone) and `cv_rows` (the cvtext.jsonl line: CV text, name,
 * contact flags, gender by name, R2 key). The agent's tables are built from it
 * (pgtable.ts). CHIP_STORE=postgres switches the service over; "file" (the
 * default) keeps the cards file, so the switch can be turned back.
 */
import pg from "pg";
import fs from "node:fs";
import readline from "node:readline";
import { fileURLToPath } from "node:url";
import type { QueryAnswer } from "./sql";
import type { Query } from "./query";

// Counts and numbers come back as numbers, as they did from SQLite (pg gives bigint and numeric as text).
pg.types.setTypeParser(20, (v) => Number(v));
pg.types.setTypeParser(1700, (v) => Number(v));

export const storeIsPg = () => (process.env.CHIP_STORE || "").trim().toLowerCase() === "postgres";

let writer: pg.Pool | null = null;
let reader: pg.Pool | null = null;
export function writerPool(): pg.Pool {
  const url = process.env.CHIP_PG_URL;
  if (!url) throw new Error("CHIP_PG_URL is not set (/opt/chip-search/db.env)");
  return (writer ??= new pg.Pool({ connectionString: url, max: 4 }));
}
/** The agent's login: read only and 2 s a statement, set on every connection, so no query of its own can change that. */
export function readerPool(limitMs = 2000): pg.Pool {
  const url = process.env.CHIP_PG_READ_URL;
  if (!url) throw new Error("CHIP_PG_READ_URL is not set (/opt/chip-search/db.env)");
  return (reader ??= new pg.Pool({ connectionString: url, max: 4, options: `-c statement_timeout=${limitMs} -c default_transaction_read_only=on -c search_path=agent,public` }));
}

/** The same check and answer as runQuery (sql.ts): one SELECT, rows capped, the error text as it is. */
export function pgQuerier(pool: pg.Pool): Query {
  return async (sql, maxRows = 200) => {
    const q = String(sql ?? "").trim().replace(/;+\s*$/, "");
    if (!/^(select|with)\b/i.test(q) || q.includes(";")) return { ok: false, error: "One SELECT statement only." } as QueryAnswer;
    try {
      // shortcut: the cap wraps the query, so its own ORDER BY is kept as Postgres runs a plain subquery; use a cursor if a capped list ever comes back out of order.
      const r = await pool.query({ text: `select * from (${q}) as q limit ${maxRows + 1}`, rowMode: "array" });
      const rows = r.rows as unknown[][];
      return { ok: true, columns: r.fields.map((f) => f.name), rows: rows.slice(0, maxRows), more: rows.length > maxRows };
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      return { ok: false, error: /statement timeout/i.test(m) ? "The query ran longer than 2 seconds and was stopped. Make it narrower." : m };
    }
  };
}

/** The store's tables, made once (schema.sql is safe to run again). */
export async function ensureSchema(pool = writerPool()): Promise<void> {
  await pool.query(fs.readFileSync(fileURLToPath(new URL("./schema.sql", import.meta.url)), "utf8"));
}

/**
 * Postgres refuses half a character (a lone surrogate) and \u0000 in jsonb and NUL in text (8 Dec 2026: one
 * CV text cut at 8,000 characters through a bold maths letter stopped the first import). Both are dropped.
 */
export const pgJson = (v: unknown) =>
  JSON.stringify(v).replace(/\\u0000/g, "").replace(/\\ud[89ab][0-9a-f]{2}(?!\\ud[c-f][0-9a-f]{2})/gi, "").replace(/(?<!\\ud[89ab][0-9a-f]{2})\\ud[c-f][0-9a-f]{2}/gi, "");
export const pgText = (s: unknown) => (typeof s === "string" ? s.replace(/\0/g, "").replace(/[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/g, "") : s ?? null);

/** Every card, a page at a time: the agent's tables are built from this without holding them all. */
export async function* iterCards(pool = writerPool(), page = 5000): AsyncGenerator<any> {
  for (let after = ""; ; ) {
    const r = await pool.query("select id, card from cards where id > $1 order by id limit $2", [after, page]);
    for (const row of r.rows) yield row.card;
    if (r.rows.length < page) return;
    after = r.rows[r.rows.length - 1].id;
  }
}

/** Every card, read in pages so 96k rows are never one result in memory twice. */
export async function readCards(pool = writerPool(), page = 5000): Promise<any[]> {
  const out: any[] = [];
  for await (const c of iterCards(pool, page)) out.push(c);
  return out;
}

/** Every cvtext row (CV text, name, flags, gender by name, R2 key), in pages, as cvtext.jsonl lines. */
export async function* readCvRows(pool = writerPool(), page = 2000): AsyncGenerator<{ id: string; t?: string; n?: string; e?: boolean; p?: boolean; g?: string; k?: string }> {
  for (let after = ""; ; ) {
    const r = await pool.query("select id, t, n, e, p, g, k from cv_rows where id > $1 order by id limit $2", [after, page]);
    for (const x of r.rows) yield { id: x.id, t: x.t ?? undefined, n: x.n ?? undefined, e: x.e ?? undefined, p: x.p ?? undefined, g: x.g ?? undefined, k: x.k ?? undefined };
    if (r.rows.length < page) return;
    after = r.rows[r.rows.length - 1].id;
  }
}

/**
 * Cards in. A card built from the CV at extraction is never replaced by the nightly one, which is built from a
 * short summary of the record (`source`). The cards written get their title words and text (Stage 2). Returns
 * how many rows were written.
 */
export async function upsertCards(pool: pg.Pool, cards: any[], source: "extraction" | "nightly"): Promise<number> {
  let n = 0;
  for (let i = 0; i < cards.length; i += 1000) {
    const part = cards.slice(i, i + 1000).filter((c) => c?.id);
    if (!part.length) continue;
    const r = await pool.query(
      `insert into cards (id, card, source, built_at)
       select x.id, x.card::jsonb, $3, now() from unnest($1::text[], $2::text[]) as x(id, card)
       on conflict (id) do update set card = excluded.card, source = excluded.source, built_at = excluded.built_at
       where $3 = 'extraction' or cards.source <> 'extraction'
       returning id`,
      [part.map((c) => String(c.id)), part.map((c) => pgJson(c)), source],
    );
    n += r.rowCount ?? 0;
    const written = new Set(r.rows.map((x) => String(x.id)));
    await writeDerived(pool, part.filter((c) => written.has(String(c.id))));
  }
  return n;
}

/**
 * A title's words as the search compares them (chipSearch `words`, then `hasW`): each word, also with an s and
 * without a final s, so "accountants" in a request finds "Accountant" and the other way round.
 */
export function titleTokens(s: string): string[] {
  const out = new Set<string>();
  for (const w of (s || "").toLowerCase().replace(/[^a-z0-9+#&]+/g, " ").split(" ").filter(Boolean)) {
    out.add(w);
    out.add(w + "s");
    if (w.endsWith("s") && w.length > 1) out.add(w.slice(0, -1));
  }
  return [...out];
}

/** What the first pass searches for one card: a word list per title (now and before), and the word-scan text. */
export function cardDerived(c: any): { titles: string[][]; blob: string } {
  const jobs: any[] = Array.isArray(c?.jobs) ? c.jobs : [];
  const titles = [c?.title, ...jobs.map((j) => j?.title)].filter((t) => typeof t === "string" && t.trim()).map(titleTokens).filter((t) => t.length);
  // The same text the backup agent scans in memory (agent.ts search_cv_text).
  const blob = `${c?.title ?? ""} ${jobs.map((j: any) => `${j?.title ?? ""} ${j?.company ?? ""}`).join(" ")} ${(c?.skills ?? []).join(" ")} ${(c?.quals ?? []).map((q: any) => q?.id ?? q).join(" ")} ${c?.text ?? ""}`.toLowerCase();
  return { titles, blob };
}

/** The title words and text of these cards, replaced. */
async function writeDerived(pool: pg.Pool, cards: any[]): Promise<void> {
  if (!cards.length) return;
  const ids = cards.map((c) => String(c.id));
  const d = cards.map(cardDerived);
  const tid: string[] = [], tw: string[] = [];
  d.forEach((x, i) => { for (const t of x.titles) { tid.push(ids[i]); tw.push(t.join(" ")); } });
  await pool.query("delete from card_titles where id = any($1::text[])", [ids]);
  if (tid.length) await pool.query("insert into card_titles (id, words) select x.id, string_to_array(x.w, ' ') from unnest($1::text[], $2::text[]) as x(id, w)", [tid, tw]);
  await pool.query(
    "insert into card_blobs (id, blob) select * from unnest($1::text[], $2::text[]) on conflict (id) do update set blob = excluded.blob",
    [ids, d.map((x) => pgText(x.blob))],
  );
}

/** A store filled before Stage 2 has no title words yet: built once, a page of cards at a time. */
export async function fillDerivedIfEmpty(pool = writerPool()): Promise<number> {
  const r = await pool.query("select exists (select 1 from card_blobs) as has, exists (select 1 from cards) as cards");
  if (r.rows[0].has || !r.rows[0].cards) return 0;
  let n = 0, page: any[] = [];
  for await (const c of iterCards(pool)) {
    page.push(c);
    if (page.length >= 2000) { await writeDerived(pool, page); n += page.length; page = []; }
  }
  if (page.length) { await writeDerived(pool, page); n += page.length; }
  return n;
}

/** Gender read from the first name, only where a card has none of its own (cv_rows.g: 'f' | 'm'). */
export function withNameGender(c: any, g: unknown): boolean {
  if (!c || c.gender === "female" || c.gender === "male" || (g !== "f" && g !== "m")) return false;
  c.gender = g === "f" ? "female" : "male";
  c.genderFrom = "name";
  return true;
}

/**
 * A cards.jsonl or cvtext.jsonl file into the store (the nightly run and the first import, build.ts). Rows of
 * people no longer in the file leave - but never one written after `since`, so a card built at extraction while
 * the night ran stays. Refused when the file holds under 1,000 rows (a broken file must not empty the store).
 */
export async function syncFile(pool: pg.Pool, file: string, kind: "cards" | "cv", since: Date): Promise<{ written: number; removed: number }> {
  const ids: string[] = [];
  let batch: any[] = [], written = 0;
  const put = async () => { written += kind === "cards" ? await upsertCards(pool, batch, "nightly") : await upsertCvRows(pool, batch); batch = []; };
  const rl = readline.createInterface({ input: fs.createReadStream(file, "utf8"), crlfDelay: Infinity });
  for await (const l of rl) {
    if (!l) continue;
    let o: any;
    try { o = JSON.parse(l); } catch { continue; }
    if (!o?.id) continue;
    delete o.raw;
    ids.push(String(o.id));
    batch.push(o);
    if (batch.length >= 1000) await put();
  }
  if (batch.length) await put();
  if (ids.length < 1000) throw new Error(`${file} holds only ${ids.length} rows - not trusting it, nothing removed`);
  const table = kind === "cards" ? "cards" : "cv_rows";
  const gone = await pool.query(`delete from ${table} where id <> all($1::text[]) and built_at < $2`, [ids, since]);
  return { written, removed: gone.rowCount ?? 0 };
}

/** cvtext rows in (always the newest: they are rebuilt from the record each night). */
export async function upsertCvRows(pool: pg.Pool, rows: { id: string; t?: string; n?: string; e?: boolean; p?: boolean; g?: string; k?: string }[]): Promise<number> {
  let n = 0;
  for (let i = 0; i < rows.length; i += 1000) {
    const part = rows.slice(i, i + 1000).filter((r) => r?.id);
    if (!part.length) continue;
    const col = <T>(f: (r: (typeof part)[number]) => T) => part.map(f);
    const r = await pool.query(
      `insert into cv_rows (id, t, n, e, p, g, k)
       select * from unnest($1::text[], $2::text[], $3::text[], $4::boolean[], $5::boolean[], $6::text[], $7::text[])
       on conflict (id) do update set t = excluded.t, n = excluded.n, e = excluded.e, p = excluded.p, g = excluded.g, k = excluded.k, built_at = now()`,
      [col((r) => r.id), col((r) => pgText(r.t)), col((r) => pgText(r.n)), col((r) => (typeof r.e === "boolean" ? r.e : null)), col((r) => (typeof r.p === "boolean" ? r.p : null)), col((r) => r.g ?? null), col((r) => r.k ?? null)],
    );
    n += r.rowCount ?? 0;
  }
  return n;
}
