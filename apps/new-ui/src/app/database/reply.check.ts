// node apps/new-ui/src/app/database/reply.check.ts - the answer cut into a first line and points.
import assert from "node:assert/strict";
import { replyLines } from "./replyLines.ts";

const a = replyLines("12 IT Directors in Sri Lanka.\n- 3 have no degree on file\n- Place: Colombo");
assert.deepEqual(a, { head: "12 IT Directors in Sri Lanka.", rest: ["3 have no degree on file", "Place: Colombo"] });
const long = "I found several strong profiles including CIOs and Heads of IT across the country with long careers. However, I could not finish the qualification check in time. The top candidates include: - Mangala W – Group CIO - Prasanna K – Group CIO";
const b = replyLines(long);
assert.ok(b.head.endsWith("careers.") && b.rest.length >= 3, JSON.stringify(b));
assert.deepEqual(replyLines("Short answer."), { head: "Short answer.", rest: [] });
console.log("reply lines ok");
