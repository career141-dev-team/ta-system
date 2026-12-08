/** Old-library CVs never replace a held CV (8 Dec 2026). */
import assert from "node:assert/strict";
import { historyOnly, libraryYearOf } from "../convex/lib/libraryCv";

// A normal CV arriving always replaces, as before.
assert.equal(historyOnly({}, {}), false);
assert.equal(historyOnly({}, { libraryYear: 2025 }), false);
// A library CV never replaces a CV that came the normal way.
assert.equal(historyOnly({ libraryYear: 2026 }, {}), true);
assert.equal(historyOnly({ libraryYear: 0 }, {}), true);
// Between library CVs the later year folder wins, the same year replaces.
assert.equal(historyOnly({ libraryYear: 2022 }, { libraryYear: 2025 }), true);
assert.equal(historyOnly({ libraryYear: 2025 }, { libraryYear: 2022 }), false);
assert.equal(historyOnly({ libraryYear: 2024 }, { libraryYear: 2024 }), false);
assert.equal(historyOnly({ libraryYear: 0 }, { libraryYear: 2023 }), true);
// Nothing held or nothing arriving: nothing to keep apart.
assert.equal(historyOnly({ libraryYear: 2022 }, null), false);
assert.equal(historyOnly(null, {}), false);

assert.equal(libraryYearOf("2025"), 2025);
assert.equal(libraryYearOf("OLD DATA"), 0);

console.log("librarycv ok");
