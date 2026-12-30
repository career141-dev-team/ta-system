// tests/opsExport.test.ts
//
// Verifies the TA -> Ops scoped ZIP export projections, safety guards,
// and standard PKZIP packaging without needing a live Convex backend.

import assert from "node:assert/strict";
import { inflateRawSync } from "node:zlib";
import {
  isLiveClient,
  isLiveJob,
  toExportClient,
  toExportPosition,
  toExportUser,
  toExportJobPost,
} from "../convex/integrations/opsExport";
import {
  buildExportBundle,
  buildZipBuffer,
  problemWithTaTarget,
} from "../scripts/export-ops-zip.mjs";

// 1. Target safety guard: only loopback accepted, never public production URLs
assert.equal(problemWithTaTarget("http://127.0.0.1:3210", "key123"), null);
assert.equal(problemWithTaTarget("http://localhost:3210", "key123"), null);
assert.ok(problemWithTaTarget("https://api.career141.com", "key123"));
assert.ok(problemWithTaTarget("https://ta-system-api.career141.com", "key123"));
assert.ok(problemWithTaTarget("http://127.0.0.1:3210", ""));

// 2. Live filters exclude binned / deleting rows
assert.equal(isLiveClient({ binnedAt: undefined }), true);
assert.equal(isLiveClient({ binnedAt: 1700000000000 }), false);
assert.equal(isLiveJob({ binnedAt: undefined, deletingAt: undefined }), true);
assert.equal(isLiveJob({ binnedAt: 1700000000000, deletingAt: undefined }), false);
assert.equal(isLiveJob({ binnedAt: undefined, deletingAt: 1700000000000 }), false);

// 3. Position projection strips heavy blobs (embedding, reverseMatchResults) and preserves jobs._id
const fakeJob = {
  _id: "j_abc123",
  _creationTime: 1700000000000,
  clientId: "c_001",
  clientName: "Acme Lanka",
  clientIndustry: "FMCG",
  title: "Head of Finance",
  status: "active",
  positionStatus: "active",
  plannerStatus: "A&P",
  priorityTier: "P1",
  isConfidential: false,
  location: "Colombo",
  taLocations: ["Colombo", "Kandy"],
  workLocations: [{ id: "wl1", name: "Colombo", vacancies: 2 }],
  headcount: 2,
  salaryMin: 500000,
  salaryMax: 650000,
  salaryCurrency: "LKR",
  packageNotes: "Plus vehicle allowance",
  positionCode: "JO-101",
  jobOrderNumber: "2026-101",
  primaryRecruiterId: "u_ta1",
  taLeadId: "u_lead1",
  assignedTaIds: ["u_ta1", "u_ta2"],
  jdStatus: "approved",
  jdApprovedAt: 1700001000000,
  requirementReceivedAt: 1700000500000,
  assignedAt: 1700000600000,
  closedAt: undefined,
  filledAt: undefined,
  createdAt: "2026-11-01T00:00:00.000Z",
  updatedAt: "2026-12-01T00:00:00.000Z",
  embedding: [0.1, 0.2, 0.3],
  reverseMatchResults: [{ cvId: "cv1", overallScore: 90 }],
} as never;

const projectedJob = toExportPosition(fakeJob);
assert.equal(projectedJob.id, "j_abc123");
assert.equal(projectedJob.clientId, "c_001");
assert.equal(projectedJob.priorityTier, "P1");
assert.equal(projectedJob.salaryMax, 650000);
assert.equal("embedding" in projectedJob, false, "must not export embedding blobs");
assert.equal("reverseMatchResults" in projectedJob, false, "must not export reverseMatchResults");

const projectedClient = toExportClient({
  _id: "c_001",
  _creationTime: 1700000000000,
  name: "Acme Lanka",
  nameKey: "acmelanka",
  industry: "FMCG",
  status: "active",
  esaSignedAt: 1690000000000,
  opsOwnerEmail: "asma@career141.com",
  opsOwnerName: "Asma",
  researchNotes: "Key account",
  contacts: [{ name: "Nimal", title: "HR Manager", email: "nimal@acme.lk", isPrimary: true }],
  createdAt: 1690000000000,
} as never);
assert.equal(projectedClient.id, "c_001");
assert.equal(projectedClient.contacts.length, 1);

const projectedUser = toExportUser({
  _id: "u_ta1",
  _creationTime: 1700000000000,
  fullName: "Kavindi Silva",
  email: "kavindi@career141.com",
  role: "recruiter",
  taRole: "ta",
  isActive: true,
} as never);
assert.equal(projectedUser.id, "u_ta1");

const projectedPost = toExportJobPost({
  _id: "jp_1",
  _creationTime: 1700000000000,
  openingId: "j_abc123",
  channel: "linkedin",
  status: "live",
  externalUrl: "https://www.linkedin.com/jobs/view/123456",
  publicUrl: null,
  postedAt: 1700002000000,
  createdAt: 1700002000000,
} as never);
assert.equal(projectedPost.openingId, "j_abc123");

// 4. ZIP packaging produces valid PKZIP entries with matching deflated content
function readZipEntries(buf: Buffer): Record<string, string> {
  const out: Record<string, string> = {};
  let offset = 0;
  while (offset + 4 <= buf.length && buf.readUInt32LE(offset) === 0x04034b50) {
    const compSize = buf.readUInt32LE(offset + 18);
    const nameLen = buf.readUInt16LE(offset + 26);
    const extraLen = buf.readUInt16LE(offset + 28);
    const name = buf.subarray(offset + 30, offset + 30 + nameLen).toString("utf8");
    const dataStart = offset + 30 + nameLen + extraLen;
    const inflated = inflateRawSync(buf.subarray(dataStart, dataStart + compSize));
    out[name] = inflated.toString("utf8");
    offset = dataStart + compSize;
  }
  return out;
}

const { manifest, zipBuffer } = buildExportBundle({
  clients: [projectedClient],
  positions: [
    projectedJob,
    { ...projectedJob, id: "j_hold", status: "on_hold", positionStatus: "hold" },
    { ...projectedJob, id: "j_orphan", clientId: null },
  ],
  users: [projectedUser],
  jobPosts: [projectedPost],
  exportedAt: "2026-12-30T07:00:00.000Z",
});

assert.equal(manifest.counts.clients, 1);
assert.equal(manifest.counts.positions, 3);
assert.equal(manifest.counts.orphanPositions, 1);
const byStatus = manifest.counts.positionsByStatus as Record<string, number>;
assert.equal(byStatus.active, 2);
assert.equal(byStatus.hold, 1);

const entries = readZipEntries(zipBuffer);
assert.deepEqual(Object.keys(entries).sort(), [
  "clients.json",
  "jobPosts.json",
  "manifest.json",
  "positions.json",
  "users.json",
]);
assert.equal(JSON.parse(entries["clients.json"])[0].id, "c_001");
assert.equal(JSON.parse(entries["positions.json"]).length, 3);

// Direct buildZipBuffer smoke check
const tinyZip = buildZipBuffer([{ name: "hello.txt", data: "world" }]);
assert.equal(readZipEntries(tinyZip)["hello.txt"], "world");

console.log("opsExport.test.ts passed");
