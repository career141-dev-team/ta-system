// node src/app/openings/[id]/postTitle.check.ts
import assert from "node:assert/strict";
import { nearTitle } from "./postTitle.ts";

const t = "Assistant Manager – Strategic Planning & Insights";
assert.equal(nearTitle(t, "Delmo - Assistant Manager – Strategic Planning & Insights"), true, "client name in front");
assert.equal(nearTitle(t, "Assistant Manager – Strategic Planning & Insigh"), true, "cut short");
assert.equal(nearTitle(t, "assistant manager strategic planning and insights"), true, "case and punctuation");
assert.equal(nearTitle("Sales Manager", "Manager - Sales"), true, "other order");
assert.equal(nearTitle("Sales Manager", "Finance Manager"), false, "another job");
assert.equal(nearTitle("Brand Manager", "Assistant Brand Manager"), true, "holds every word: warned, still allowed");
assert.equal(nearTitle("Manager", "Sales Manager"), false, "one word is not a title");
console.log("postTitle: ok");
