/**
 * The old screens' switch (11 Dec 2026): off sends pages to new AURA and never
 * touches /api, which new AURA, the extension, the mobile app and the crons use.
 */
import assert from "node:assert/strict";
import { oldUiRedirect } from "../src/lib/oldUi";

const N = "https://aura.career141.com";

// On, unset or anything else: old AURA as it is.
assert.equal(oldUiRedirect("/openings", undefined), null);
assert.equal(oldUiRedirect("/openings", "on"), null);
assert.equal(oldUiRedirect("/openings", ""), null);

// Off: /api is never moved.
for (const p of ["/api/ui/daily-email", "/api/extension/capture", "/api/mobile/v1/x", "/api/cron/nightly", "/api/health", "/api", "/trpc/x"])
  assert.equal(oldUiRedirect(p, "off"), null, p);

// Off: pages go to the same place in new AURA.
assert.equal(oldUiRedirect("/", "off"), `${N}/today`);
assert.equal(oldUiRedirect("/workday", " OFF "), `${N}/today`);
assert.equal(oldUiRedirect("/openings", "off"), `${N}/openings`);
assert.equal(oldUiRedirect("/openings/new", "off"), `${N}/openings`);
assert.equal(oldUiRedirect("/openings/abc123", "off"), `${N}/openings/demo?job=abc123`);
assert.equal(oldUiRedirect("/openings/abc123/scoops", "off"), `${N}/openings/demo?job=abc123&view=scoops`);
assert.equal(oldUiRedirect("/openings/abc123/hh/suggestions", "off"), `${N}/openings/demo?job=abc123&view=hh-suggestions`);
assert.equal(oldUiRedirect("/openings/abc123/candidate/app9", "off"), `${N}/openings/demo?job=abc123&view=pipeline`);
assert.equal(oldUiRedirect("/database/referral", "off"), `${N}/database`);
assert.equal(oldUiRedirect("/support-tables", "off"), `${N}/excel-tables`);
assert.equal(oldUiRedirect("/strategy/manage", "off"), `${N}/strategy/manage`);
// Kept: invites (/signup) and tracker pairing have no new-AURA page yet.
for (const p of ["/signup", "/sign-up/verify", "/sign-in", "/signin", "/ta-track/connect", "/shortlist-decisions", "/settings", "/people", "/ta-track"]) assert.equal(oldUiRedirect(p, "off"), null, p);
assert.equal(oldUiRedirect("/reports", "off"), `${N}/today`);

console.log("  ok  oldui");
