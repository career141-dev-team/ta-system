/** The old L list reader (Master Sheet, stage A). Made-up names only. */
import assert from "node:assert/strict";
import { readPastList } from "../convex/lib/pastList";

// The common template: labels on top, a table with no name column.
const mandate = readPastList("Acme - Finance Manager.xlsx", [{
  text: [
    ["JOB MANDATE REVIEW SHEET", "", "", "", "", ""],
    ["DATE", "03/02/2024", "Start Date & Time", "", "", ""],
    ["Client Name", "Acme Lanka", "Age", "", "", ""],
    ["Position", "Finance Manager", "", "", "", ""],
    ["NO.", "Link", "Contact No", "Status", "Linkedin-1", "Remarks"],
    ["1", "https://lk.linkedin.com/in/nimal-perera-85519495?trk=x", "077 123 4567", "Called", "Someone Mutual", "Interested"],
    ["2", "View profile", "12/03/2024", "", "", ""],
    ["3", "linkedin.com/in/nimal-perera-85519495", "", "", "", ""],
    ["SECOND ROUND", "", "", "", "", ""],
  ],
  formulas: [[], [], [], [], [], [], ["2", '=HYPERLINK("https://www.linkedin.com/in/kamal-silva","View profile")'], [], []],
}]);
assert.deepEqual([mandate.client, mandate.position, mandate.year, mandate.status], ["Acme Lanka", "Finance Manager", 2024, "ok"]);
assert.equal(mandate.people.length, 2, "the same profile twice is one person");
assert.deepEqual(mandate.people[0], {
  linkKey: "linkedin.com/in/nimal-perera-85519495", url: "https://www.linkedin.com/in/nimal-perera-85519495",
  name: "Nimal Perera", title: undefined, company: undefined, phone: "077 123 4567", comment: "Called · Interested", sheet: 1, row: 6,
  tabs: ["Sheet 1"], extra: [{ tab: "Sheet 1", k: "Linkedin-1", v: "Someone Mutual" }],
});
assert.deepEqual(mandate.people[1].extra, [{ tab: "Sheet 1", k: "Contact No", v: "12/03/2024" }], "a cell that is not a number is still kept");
assert.ok(mandate.tabs[0].top.includes("Client Name | Acme Lanka | Age"), "what is written above the table is kept");

// L1 and L2 of one file: every column kept under its tab; one person on both stays one.
const sets = readPastList("A - B.xlsx", [
  { tab: "L1", text: [["NO.", "Link", "Linkedin Mutuals", "", "calls -1", "Comments"], ["1", "linkedin.com/in/a-one", "First Mutual", "Second Mutual", "03/01/2023", "No answer"]] },
  { tab: "L2", text: [
    ["NO.", "Link", "fb -1", "Comments"],
    ["1", "linkedin.com/in/a-one", "sent", "Interested"],
    ["NO.", "Comments", "Link", "email -1"], // the next set moves its columns
    ["2", "Will call", "linkedin.com/in/b-two", "done"],
  ] },
]);
assert.deepEqual(sets.people.map((p) => p.tabs), [["L1", "L2"], ["L2"]]);
assert.deepEqual(sets.people[0].extra.map((c) => `${c.tab} ${c.k}=${c.v}`), [
  "L1 Linkedin Mutuals=First Mutual", "L1 Linkedin Mutuals=Second Mutual", "L1 calls -1=03/01/2023", "L2 fb -1=sent",
]);
assert.equal(sets.people[0].comment, "No answer · Interested");
assert.deepEqual([sets.people[1].comment, sets.people[1].extra[0].k], ["Will call", "email -1"]);
assert.deepEqual([mandate.people[1].name, mandate.people[1].phone], ["Kamal Silva", undefined], "a hyperlink formula is a link; a date is not a phone");

// A list with names and no link is kept; client and position come from the file name.
const named = readPastList("Beta Foods - HR Executive.xlsx", [{
  text: [
    ["S/NO", "Name", "Current Company", "Current Designation"],
    ["1", "Sunil Test", "Gamma", "HR Officer"],
    ["", "", "", ""],
    ["S/NO", "Name", "Current Company", "Current Designation"],
  ],
}, {
  // The example tab found in many old files: names, no numbering, no links.
  text: [["Name", "Current Company"], ["Example Person", "Sample Co"]],
}]);
assert.equal(named.people.length, 1, "a repeated heading and example rows are not people");
assert.deepEqual([named.client, named.position, named.status], ["Beta Foods", "HR Executive", "ok"]);
assert.deepEqual([named.people[0].name, named.people[0].company, named.people[0].title, named.people[0].url], ["Sunil Test", "Gamma", "HR Officer", undefined]);

const dated = readPastList("A - B.xlsx", [{ text: [["NO.", "Link", "Date"], ["1", "linkedin.com/in/a-one", "05/01/2023"], ["2", "linkedin.com/in/b-two", "06/01/2023"], ["3", "linkedin.com/in/c-three", "02/02/2024"]] }]);
assert.equal(dated.year, 2023, "no dated heading: the year most rows carry");

// Nothing to go on: marked for a person to check.
const unsure = readPastList("sheet.xlsx", [{ text: [["linkedin.com/in/some-one", "x"]] }]);
assert.equal(unsure.status, "check");
assert.deepEqual(unsure.why, ["no client", "no position", "no heading row"]);
assert.equal(unsure.people.length, 1);

console.log("  ok  old L lists: client, position and people read; unsure ones marked check");
