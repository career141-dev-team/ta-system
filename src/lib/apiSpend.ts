/**
 * The app's side of the $5 a day on the Anthropic API (1 Dec 2026, owner). The
 * rule and the price are in convex/lib/aiSpend.ts; the total is stored in the
 * backend (convex/aiSpend.ts), so a restart or a second container no longer
 * starts the count again. Imported lazily: the admin-key client is server-only.
 * A local test run on the file store (C141_DATA_DIR) has its own $5 cap (./spend.ts) and no backend.
 */
import { makeLedger } from "../../convex/lib/aiSpend";
import { capActive } from "./spend";

const ledger = makeLedger(async (usd, feature) => {
  const { convexMutation } = await import("./convexServer");
  return convexMutation<number>("aiSpend:add", { usd, feature });
});

export const apiSpend = {
  allowed: async () => capActive() || ledger.allowed(),
  add: async (usd: number, feature: string) => (capActive() ? undefined : ledger.add(usd, feature)),
};
