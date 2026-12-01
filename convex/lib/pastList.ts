/**
 * Reads one old L list (Master Sheet, stage A, 1 Dec 2026). Pure: cells in, a
 * past assignment and its people out. Nearly all old lists are the same "Job
 * Mandate Review Sheet": "Client Name" / "Position" labels at the top, then a
 * table headed NO. | Link | Contact | Status | ... | Remarks | Comments, with no
 * name column - the name is read from the profile address.
 * Anything unsure is marked "check", never guessed.
 */
import { linkKey, profileLink } from "../../src/lib/url";

/** One worksheet as the workbook API returns it. */
export interface Sheet {
  text: string[][];
  /** Same shape; carries =HYPERLINK("...") where the cell shows other words. */
  formulas?: unknown[][];
}

export interface PastPerson {
  linkKey?: string;
  url?: string;
  name?: string;
  title?: string;
  company?: string;
  phone?: string;
  comment?: string;
  sheet: number;
  row: number;
}

export interface PastList {
  client?: string;
  position?: string;
  year?: number;
  people: PastPerson[];
  status: "ok" | "check";
  why: string[];
}

const clean = (v: unknown) => String(v ?? "").replace(/\s+/g, " ").trim();

const COLUMNS = {
  no: /^(s ?\/? ?)?no\.?$/i,
  link: /^(linked ?in )?(link|links|url|profile|profile (link|url))$|^linked ?in$/i,
  name: /^(candidate )?name( of (the )?candidate)?$|^candidate$/i,
  title: /^(current )?(designation|desigantion|position|title|job title)$/i,
  company: /^(current )?(company|organi[sz]ation|employer)$/i,
  phone: /^(contact|phone|mobile|telephone|tel)( ?(no\.?|number|details))?$/i,
  status: /^status$/i,
  remarks: /^remarks?$/i,
  comments: /^comments?$/i,
  date: /^date$/i,
} as const;
type Column = keyof typeof COLUMNS;

/** The table's heading row: it names a link column, or a name column and one more. */
function headingOf(rows: string[][]): { at: number; col: Partial<Record<Column, number>> } | null {
  for (let at = 0; at < rows.length; at++) {
    const col: Partial<Record<Column, number>> = {};
    rows[at].forEach((cell, i) => {
      for (const key of Object.keys(COLUMNS) as Column[]) if (col[key] === undefined && COLUMNS[key].test(clean(cell))) col[key] = i;
    });
    if ((col.link !== undefined || col.name !== undefined) && Object.keys(col).length >= 2) return { at, col };
  }
  return null;
}

/** The value written to the right of a label such as "Client Name", above the table. */
function labelled(rows: string[][], label: RegExp, until: number): string | undefined {
  for (const row of rows.slice(0, until)) {
    const at = row.findIndex((c) => label.test(clean(c)));
    if (at < 0) continue;
    // The value sits in one of the next three cells; further right is another box.
    const value = row.slice(at + 1, at + 4).map(clean).find(Boolean);
    if (value && !/^(age|date|salary|position|location|performance)$/i.test(value)) return value;
  }
  return undefined;
}

/** A LinkedIn address in this cell, whether typed or behind =HYPERLINK(...). */
function addressIn(text: unknown, formula: unknown): string | undefined {
  for (const v of [clean(text), String(formula ?? "")]) {
    const m = v.match(/(?:https?:\/\/)?(?:[a-z]{2,3}\.)?linkedin\.com\/(?:in|talent)\/[^\s"',;)]+/i);
    if (m) return m[0];
  }
  return undefined;
}

const phoneIn = (v: string) => {
  const digits = v.replace(/\D/g, "");
  return /^[+\d][\d\s\-()/]+$/.test(v) && digits.length >= 9 && digits.length <= 15 ? v : undefined;
};

const yearIn = (v: string | undefined) => {
  const m = v?.match(/(?:^|\D)(20(?:1\d|2\d))(?:\D|$)/);
  return m ? Number(m[1]) : undefined;
};

/** The year most of the full dates in the file fall in, for a list with no dated heading. */
function usualYear(sheets: Sheet[]): number | undefined {
  const count = new Map<number, number>();
  for (const sheet of sheets) for (const row of sheet.text ?? []) for (const cell of row) {
    const m = clean(cell).match(/^(?:\d{1,2}[\/.-]\d{1,2}[\/.-](20[12]\d)|(20[12]\d)-\d{2}-\d{2})/);
    const year = Number(m?.[1] ?? m?.[2]);
    if (year) count.set(year, (count.get(year) ?? 0) + 1);
  }
  return [...count].sort((a, b) => b[1] - a[1])[0]?.[0];
}

/** "CLIENT - POSITION.xlsx" -> both parts; a file name with no dash gives neither. */
function fromFileName(fileName: string): { client?: string; position?: string } {
  const parts = fileName.replace(/\.\w+$/, "").split(/\s+[-–]\s+/).map(clean).filter(Boolean);
  return parts.length > 1 ? { client: parts[0], position: parts.slice(1).join(" - ") } : {};
}

export function readPastList(fileName: string, sheets: Sheet[]): PastList {
  const why: string[] = [];
  const people: PastPerson[] = [];
  const seen = new Set<string>();
  let client: string | undefined;
  let position: string | undefined;
  let year: number | undefined;
  let headings = 0;

  sheets.forEach((sheet, s) => {
    const rows = sheet.text ?? [];
    const head = headingOf(rows);
    if (head) headings++;
    const top = head?.at ?? rows.length;
    client ??= labelled(rows, /^client( name)?\s*:?$/i, top);
    position ??= labelled(rows, /^(position|designation|job title|vacancy)\s*:?$/i, top);
    year ??= yearIn(labelled(rows, /^date\s*:?$/i, top));

    rows.forEach((row, r) => {
      if (head && r <= head.at) return;
      const at = (key: Column) => (head?.col[key] === undefined ? undefined : clean(row[head.col[key]!]) || undefined);
      const formulas = sheet.formulas?.[r] ?? [];
      const linkCol = head?.col.link;
      let address = linkCol === undefined ? undefined : addressIn(row[linkCol], formulas[linkCol]);
      for (let i = 0; !address && i < row.length; i++) address = addressIn(row[i], formulas[i]);
      const typedName = at("name");
      if (typedName && COLUMNS.name.test(typedName)) return; // the heading, repeated above each set
      // A name alone counts only as a numbered row: the old files carry an example
      // tab with made-up rows and no numbering (found in 5 of the first 20 lists).
      if (!address && !(typedName && /^\d+\.?$/.test(at("no") ?? ""))) return;

      const key = (address && linkKey(address)) || undefined;
      const dedupe = key ?? `${typedName?.toLowerCase()}|${at("company")?.toLowerCase() ?? ""}`;
      if (seen.has(dedupe)) return;
      seen.add(dedupe);
      const profile = address ? profileLink(address) : null;
      // No contact column: take a number written elsewhere on the row, never the date.
      const phone = head?.col.phone !== undefined
        ? phoneIn(at("phone") ?? "")
        : row.map(clean).filter((_, i) => i !== head?.col.date).map(phoneIn).find(Boolean);
      const comment = [at("status"), at("remarks"), at("comments")].filter(Boolean).join(" · ") || undefined;
      people.push({
        linkKey: key,
        url: profile?.url ?? address,
        name: typedName ?? profile?.guessedName ?? undefined,
        title: at("title"),
        company: at("company"),
        phone,
        comment: comment?.slice(0, 500),
        sheet: s + 1,
        row: r + 1,
      });
    });
  });

  const named = fromFileName(fileName);
  client ??= named.client;
  position ??= named.position;
  year ??= yearIn(fileName) ?? usualYear(sheets);
  if (!client) why.push("no client");
  if (!position) why.push("no position");
  if (!headings) why.push("no heading row");
  if (!people.length) why.push("no people");
  return { client, position, year, people, status: why.length ? "check" : "ok", why };
}
