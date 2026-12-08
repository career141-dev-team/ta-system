/**
 * The old-against-new check (services/chip-search/compare.ts, 8 Dec 2026): how
 * two answers are compared and how the request list is read.
 */
import fs from "node:fs";
import { diffTop, byScore, readRequests } from "../services/chip-search/compare";

let pass = 0, fail = 0;
const ok = (l: string, cond: boolean, detail = "") => {
  if (cond) { pass++; console.log(`  ok   ${l}`); }
  else { fail++; console.log(`  FAIL ${l} ${detail}`); }
};
const side = (ids: string[], total = ids.length) => ({ ok: true, ids, total });

ok("the same top 10 and total is the same", diffTop(side(["a", "b", "c"]), side(["a", "b", "c"])).same);
ok("the same people in another order differ", !diffTop(side(["a", "b"]), side(["b", "a"])).same && diffTop(side(["a", "b"]), side(["b", "a"])).shared === 2);
ok("another total differs", !diffTop(side(["a"], 5), side(["a"], 6)).same);
ok("a failed side is never the same", !diffTop({ ok: false, ids: [], total: null }, { ok: false, ids: [], total: null }).same);
ok("only the top 10 counts (the 11th may differ)", diffTop(side([..."abcdefghij", "x"]), side([..."abcdefghij", "y"])).same);
ok("equal scores are ordered by id on both sides", byScore([{ id: "b", score: 5 }, { id: "a", score: 5 }, { id: "c", score: 9 }]).join() === "c,a,b");
const reqs = readRequests("# note\n\nacct colombo\nfin analyst london >> women only pls\r\n");
ok("one request a line, >> splits the messages, notes and blanks skipped", JSON.stringify(reqs) === JSON.stringify([["acct colombo"], ["fin analyst london", "women only pls"]]), JSON.stringify(reqs));
const shipped = readRequests(fs.readFileSync("services/chip-search/compare-requests.txt", "utf8"));
ok("the shipped list holds the 40 graded test jobs", shipped.length === 40 && shipped.some((t) => t.length === 2));
const sh = fs.readFileSync("services/chip-search/compare.sh", "utf8");
ok("the free run gives the copies no AI key", /KEYS="-e ANTHROPIC_API_KEY= -e OPENROUTER_API_KEY="/.test(sh));
ok("the live container is not touched", !/docker (rm|stop|restart)[^\n]*chip-search\b(?!-)/.test(sh.replace(/chip-cmp-\w+/g, "")) && /trap gone EXIT/.test(sh));

console.log(`\n${pass} passed, ${fail} failed`);
if (fail) process.exit(1);
