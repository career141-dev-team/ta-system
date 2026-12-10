import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const partnerReadSrc = fs.readFileSync(
  path.resolve("convex/integrations/partnerRead.ts"),
  "utf8",
);

// Verify all 4 new tables are classified so partnerRead.test stays green
assert.ok(partnerReadSrc.includes('"plannerApiWrites"'), "plannerApiWrites must be classified in PARTNER_PRIVATE_TABLES");
assert.ok(partnerReadSrc.includes('"plannerWeekSlots"'), "plannerWeekSlots must be classified in PARTNER_READ_TABLES");
assert.ok(partnerReadSrc.includes('"plannerLeave"'), "plannerLeave must be classified in PARTNER_READ_TABLES");
assert.ok(partnerReadSrc.includes('"plannerMessages"'), "plannerMessages must be classified in PARTNER_READ_TABLES");

console.log("All ta-system Capacity Planner write classification checks passed.");
