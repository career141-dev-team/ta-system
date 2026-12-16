// lib/libraryLink: contacts read from a CV's text, and the name check before a library CV is linked.
import assert from "node:assert/strict";
import { contactsOf, nameFits } from "../convex/lib/libraryLink";

const cv = `KAMAL PERERA\nSenior Accountant\nEmail: Kamal.Perera@Gmail.com | Mobile: +94 77 123 4567\nNIC: 199012345678\nTel 011-2345678\nReferee: Mr. S. Silva, 0712223334`;
const c = contactsOf(cv);
assert.deepEqual(c.emails, ["kamal.perera@gmail.com"]);
assert.ok(c.phones.includes("771234567"), "mobile with +94");
assert.ok(c.phones.includes("112345678"), "land line");
assert.ok(c.phones.includes("712223334"), "referee number is read too; the name check keeps it out");
assert.ok(!c.phones.includes("012345678"), "a 12-digit NIC is not a phone");
assert.deepEqual(contactsOf("no contact here 2019-2023").phones, []);

// The whole name written in the CV fits; a referee's name does not.
assert.equal(nameFits("Kamal Perera", "CV.pdf", cv), true);
assert.equal(nameFits("Sunil Silva", "CV.pdf", cv), false);
// The file name is the name.
assert.equal(nameFits("Nimal Fernando", "Nimal Fernando CV.docx", "nothing"), true);
// One word is never enough.
assert.equal(nameFits("Kamal", "CV.pdf", cv), false);
assert.equal(nameFits(null, "CV.pdf", cv), false);
console.log("librarylink ok");
