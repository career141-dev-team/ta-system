/** The bell: everyone gets their own alerts; only an admin also gets everyone else's. */
import assert from "node:assert/strict";
import { bell } from "../convex/ui/day";
import { listOthers } from "../convex/ta/notifications";

type Row = Record<string, any>;
const user = (id: string, role: string): Row => ({ _id: id, role, fullName: id, isActive: true, isOnboarded: true });
const users = [user("admin", "admin"), user("ta", "ta"), user("lead", "ta_lead")];

/** ui/day:bell as `me`, with the two reads it hands on recorded. */
async function ask(me: string, args: Row = {}) {
  const self = users.find((u) => u._id === me)!;
  const ctx = {
    auth: { getUserIdentity: async () => ({ tokenIdentifier: me, subject: me }) },
    db: {
      query: () => ({ withIndex: () => ({ first: async () => self }) }),
      normalizeId: (_t: string, id: string) => id,
      get: async (id: string) => users.find((u) => u._id === id) ?? null,
    },
    runQuery: async (_fn: unknown, a: Row) => ("unreadOnly" in a ? { unreadCount: 0, notifications: [{ of: a.userId }] } : ["others"]),
  };
  return (await (bell as any)._handler(ctx, args)).rows as Row;
}

for (const id of ["ta", "lead"]) assert.deepEqual(await ask(id), { unreadCount: 0, notifications: [{ of: id }] }, `${id} gets their own only`);
assert.deepEqual((await ask("admin")).team, ["others"]);
assert.equal((await ask("admin", { as: "ta" })).team, undefined, "viewing as a TA is the TA's bell");

const stored = ["admin", "ta", "lead", "ta"].map((userId, i) => ({ _id: `n${i}`, userId, type: "from_ops", title: "t", body: "b" }));
const others = await (listOthers as any)._handler(
  { db: { query: () => ({ order: () => ({ take: async () => stored }) }), get: async (id: string) => users.find((u) => u._id === id) } },
  { userId: "admin", limit: 2 },
);
assert.deepEqual(others.map((n: Row) => [n.id, n.owner]), [["n1", "ta"], ["n2", "lead"]], "never the asker's own, capped, with whose it is");

console.log("ui bell: all checks passed");
