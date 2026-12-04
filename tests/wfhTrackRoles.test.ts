import assert from "node:assert/strict";
import { canUseTaTrack, canViewAllTaTrack } from "../src/lib/wfhTrackRoles";

for (const role of ["admin", "director", "ta_lead"]) {
  assert.equal(canViewAllTaTrack(role), true, `${role} should have full team access`);
  assert.equal(canUseTaTrack(role), true, `${role} should have TA Track access`);
}

for (const role of ["ta", "ta_support"]) {
  assert.equal(canViewAllTaTrack(role), false, `${role} must NOT have full team access`);
  assert.equal(canUseTaTrack(role), true, `${role} should have personal TA Track access`);
}

for (const role of ["ops", "client", "viewer", ""]) {
  assert.equal(canViewAllTaTrack(role), false, `${role} must NOT have team access`);
  assert.equal(canUseTaTrack(role), false, `${role} must NOT have TA Track access`);
}

console.log("wfhTrackRoles: role access matrix passed.");
