import assert from "node:assert/strict";
import { hasPartnerBearerToken } from "../convex/lib/partnerReadAuth.ts";

const VALID = "c".repeat(44);

async function run() {
  assert.equal(await hasPartnerBearerToken(`Bearer ${VALID}`, VALID), true);
  assert.equal(await hasPartnerBearerToken(`Bearer ${VALID}`, undefined), false);
  assert.equal(await hasPartnerBearerToken(`Bearer ${"d".repeat(44)}`, VALID), false);
  assert.equal(await hasPartnerBearerToken(null, VALID), false);
  console.log("All ta-system Capacity Planner read auth tests passed.");
}

run();
