/** The full old-list import carries itself on and then stops. Made-up files only. */
import assert from "node:assert/strict";
import { run } from "../convex/pastWork/importSharePoint";

process.env.MS_TENANT_ID = process.env.MS_CLIENT_ID = process.env.MS_CLIENT_SECRET = "x";
let listings = 0;
const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
globalThis.fetch = (async (input: any) => {
  const url = String(input);
  if (url.includes("login.microsoftonline.com")) return json({ access_token: "t", expires_in: 3600 });
  if (url.includes("/root/delta")) {
    listings++;
    return json({ value: Array.from({ length: 131 }, (_, i) => ({ id: `f${i}`, name: `Acme - Role ${String(i).padStart(3, "0")}.xlsx`, file: {} })) });
  }
  if (url.includes("/worksheets/")) return json({ text: [["Name", "Link"], ["Nimal Perera", "linkedin.com/in/nimal-perera"]], formulas: [] });
  if (url.endsWith("/worksheets")) return json({ value: [{ id: "s1" }] });
  return json({ id: "site" });
}) as typeof fetch;

const saved = new Set(["f0"]);
const queue: any[] = [];
const ctx = {
  runQuery: async () => [...saved],
  runMutation: async (_ref: unknown, args: any) => void saved.add(args.list.sourceId),
  scheduler: { runAfter: async (_ms: number, _ref: unknown, args: any) => void queue.push(args) },
};
const call = (args: object) => (run as any)._handler(ctx, args);
const log = console.log;
console.log = () => {};

assert.deepEqual(await call({ dryRun: false, auto: true }), { dryRun: false, started: true });
assert.equal(listings, 0, "the pipeline's call returns without listing SharePoint");
assert.deepEqual(await call(queue.shift()), { dryRun: false, toRead: 130 });
const first = await call(queue.shift());
assert.deepEqual([first.spreadsheets, first.lists, first.continues], [130, 100, true], "the saved file is left alone");
const second = await call(queue.shift());
assert.deepEqual([second.lists, second.next, second.continues], [30, null, false]);
assert.deepEqual([saved.size, queue.length, listings], [131, 0, 1], "everything saved once, SharePoint listed once");

await call({ dryRun: false, auto: true });
assert.deepEqual([await call(queue.shift()), queue.length], [{ dryRun: false, toRead: 0 }, 0], "nothing left: it stops");
const practice = await call({ auto: true });
assert.deepEqual([practice.dryRun, practice.lists, practice.continues, queue.length], [true, 20, false, 0], "a practice run never continues");

console.log = log;
console.log("past import: ok");
