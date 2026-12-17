// The old library's other spreadsheets, cell for cell (pastWork/sheetRows, 17 Dec 2026).
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { rowsOf } from "../convex/pastWork/sheetRows";
import { contactsOf, nameFits } from "../convex/lib/libraryLink";

// Empty rows at the end go, a blank row inside the table stays, empty columns at the right go.
assert.deepEqual(rowsOf([["S/No", "Name", "Contact", ""], ["", "", "", ""], ["1", "Kasun  Perera", "077 123 4567", ""], ["", "", "", ""]]), [
  ["S/No", "Name", "Contact"],
  ["", "", ""],
  ["1", "Kasun Perera", "077 123 4567"],
]);
assert.deepEqual(rowsOf(undefined), []);
assert.equal(rowsOf([["x".repeat(500)]])[0][0].length, 300);

// A tracker row: the 9-digit number with no 0 in front is read, and the row carries the name.
const row = ["1", "Rasika Pushpakumara", "717990286", "Interested"].join(" ");
assert.deepEqual(contactsOf(row).phones, ["717990286"]);
assert.equal(nameFits("Rasika Pushpakumara", "", row), true);
// Somebody else holding that number is not this row's person.
assert.equal(nameFits("Dinesh Ebeneezer", "", row), false);
// A folder list row (MASTERSHEET) has no contact, so it links nobody.
assert.deepEqual(contactsOf("ABANS | Folder | Retail | sites/CVRepository/Shared Documents/CVUploads"), { emails: [], phones: [] });

// The library CVs and the sheets share one holder rule; the screen's query is on the allow-list.
assert.match(readFileSync("convex/pastWork/sheetRows.ts", "utf8"), /holdersOf\(ctx, emails, phones/);
assert.match(readFileSync("tests/internal.test.ts", "utf8"), /"ui\/masterSheet:sheetRowsOf"/);

console.log("sheetrows ok");
