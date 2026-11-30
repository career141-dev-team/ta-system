/**
 * "+ Add your mobile" on the Snippets card (meeting 26 Nov 2026): ui/me:setPhone saves
 * the signed-in person's own mobile, 9 to 15 digits, and nothing else.
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import { cleanPhone } from "../convex/ui/me";

let n = 0;
const ok = (l: string, f: () => void) => { f(); n++; console.log(`  ok   ${l}`); };
const me = fs.readFileSync("convex/ui/me.ts", "utf8");

ok("a mobile is 9 to 15 digits, a leading + kept, spaces tidied", () => {
  assert.equal(cleanPhone("+94 77 123 4567"), "+94 77 123 4567");
  assert.equal(cleanPhone("  077  123 4567 "), "077 123 4567");
  assert.equal(cleanPhone("(077) 123-4567"), "(077) 123-4567");
  assert.equal(cleanPhone("12345678"), null, "too short");
  assert.equal(cleanPhone("1234567890123456"), null, "too long");
  assert.equal(cleanPhone("call me 0771234567"), null, "words are not a number");
  assert.equal(cleanPhone(""), null);
});

ok("own record only: no user id to pass, the signed-in person is patched", () => {
  const fn = me.slice(me.indexOf("export const setPhone"));
  assert.ok(fn.includes("args: { phone: v.string() }"), "the only argument is the number");
  assert.ok(fn.includes("await uiUser(ctx)") && fn.includes("ctx.db.patch(user._id, { phone })"));
  assert.ok(fn.indexOf("cleanPhone(") < fn.indexOf("ctx.db.patch("), "checked before it is saved");
});

console.log(`\n${n} passed, 0 failed`);
