#!/usr/bin/env node
/**
 * Exports TA System clients, positions (jobs), TA users, and LinkedIn jobPosts
 * into a single inspectable ZIP archive for Ops System migration (30 Dec 2026).
 *
 * Read-only. Never touches candidates, CVs, emails, or any live write path.
 * Refuses public URLs: only runs against a loopback Convex endpoint (local
 * Docker or the GitHub Actions SSH tunnel on 127.0.0.1:3210).
 *
 * Usage:
 *   CONVEX_SELF_HOSTED_URL=http://127.0.0.1:3210 \
 *   CONVEX_SELF_HOSTED_ADMIN_KEY=... \
 *     node scripts/export-ops-zip.mjs --out=ta-to-ops-export.zip
 */

import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { deflateRawSync } from "node:zlib";

export const EXPORT_SCHEMA_VERSION = 1;

/** Only loopback endpoints are accepted (local dev or CI SSH tunnel). */
export function problemWithTaTarget(url, key) {
  const cleanUrl = String(url || "").trim().replace(/\/$/, "");
  if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+$/.test(cleanUrl)) {
    return "Refusing: CONVEX_SELF_HOSTED_URL must be a loopback address (e.g. http://127.0.0.1:3210), got " + cleanUrl;
  }
  if (!String(key || "").trim()) {
    return "Refusing: CONVEX_SELF_HOSTED_ADMIN_KEY is missing.";
  }
  return null;
}

/* ── Minimal, dependency-free standard ZIP writer (deflate + CRC32) ── */

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    table[i] = c >>> 0;
  }
  return table;
})();

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/**
 * Packs `{ name: string, data: Buffer | string }[]` into a standard PKZIP buffer
 * compatible with JSZip, Windows Explorer, macOS Archive Utility, and Linux unzip.
 */
export function buildZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBuf = Buffer.from(entry.name, "utf8");
    const rawBuf = Buffer.isBuffer(entry.data) ? entry.data : Buffer.from(entry.data, "utf8");
    const compressed = deflateRawSync(rawBuf);
    const crc = crc32(rawBuf);

    // Local file header (30 bytes + filename)
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0); // signature
    local.writeUInt16LE(20, 4); // version needed (2.0)
    local.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    local.writeUInt16LE(8, 8); // compression: deflate
    local.writeUInt16LE(0, 10); // mod time
    local.writeUInt16LE(0x5421, 12); // mod date
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(compressed.length, 18);
    local.writeUInt32LE(rawBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    local.writeUInt16LE(0, 28); // extra len

    localParts.push(local, nameBuf, compressed);

    // Central directory header (46 bytes + filename)
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0); // signature
    central.writeUInt16LE(20, 4); // version made by
    central.writeUInt16LE(20, 6); // version needed
    central.writeUInt16LE(0x0800, 8); // UTF-8 flag
    central.writeUInt16LE(8, 10); // deflate
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0x5421, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(compressed.length, 20);
    central.writeUInt32LE(rawBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt16LE(0, 30); // extra len
    central.writeUInt16LE(0, 32); // comment len
    central.writeUInt16LE(0, 34); // disk start
    central.writeUInt16LE(0, 36); // internal attrs
    central.writeUInt32LE(0, 38); // external attrs
    central.writeUInt32LE(offset, 42); // relative offset

    centralParts.push(central, nameBuf);
    offset += local.length + nameBuf.length + compressed.length;
  }

  const centralDir = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralDir.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralDir, eocd]);
}

function sha256Hex(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

/** Builds the manifest + JSON files + ZIP buffer from exported TA rows. */
export function buildExportBundle({ clients, positions, users, jobPosts, exportedAt = new Date().toISOString() }) {
  const clientIds = new Set(clients.map((c) => c.id));
  const positionsByStatus = {};
  let orphanPositions = 0;
  for (const p of positions) {
    const key = p.positionStatus || p.status || "unknown";
    positionsByStatus[key] = (positionsByStatus[key] ?? 0) + 1;
    if (!p.clientId || !clientIds.has(p.clientId)) orphanPositions++;
  }

  const clientsByStatus = {};
  for (const c of clients) {
    clientsByStatus[c.status] = (clientsByStatus[c.status] ?? 0) + 1;
  }

  const files = {
    "clients.json": Buffer.from(JSON.stringify(clients, null, 2) + "\n", "utf8"),
    "positions.json": Buffer.from(JSON.stringify(positions, null, 2) + "\n", "utf8"),
    "users.json": Buffer.from(JSON.stringify(users, null, 2) + "\n", "utf8"),
    "jobPosts.json": Buffer.from(JSON.stringify(jobPosts, null, 2) + "\n", "utf8"),
  };

  const checksums = {};
  for (const [name, buf] of Object.entries(files)) checksums[name] = sha256Hex(buf);

  const manifest = {
    schemaVersion: EXPORT_SCHEMA_VERSION,
    source: "ta-system",
    exportedAt,
    counts: {
      clients: clients.length,
      clientsByStatus,
      positions: positions.length,
      positionsByStatus,
      orphanPositions,
      users: users.length,
      activeUsers: users.filter((u) => u.isActive).length,
      jobPosts: jobPosts.length,
    },
    checksums,
  };

  const manifestBuf = Buffer.from(JSON.stringify(manifest, null, 2) + "\n", "utf8");
  const zipBuffer = buildZipBuffer([
    { name: "manifest.json", data: manifestBuf },
    ...Object.entries(files).map(([name, data]) => ({ name, data })),
  ]);

  return { manifest, zipBuffer };
}

async function queryConvex(url, key, fnPath, args) {
  const res = await fetch(`${url}/api/query`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: "Convex " + key },
    body: JSON.stringify({ path: fnPath, args, format: "json" }),
  });
  const body = await res.json();
  if (body.status !== "success") {
    throw new Error(`${fnPath}: ${body.errorMessage || res.status}`);
  }
  return body.value;
}

async function readAllPages(url, key, fnPath, limit = 200) {
  const out = [];
  let cursor = null;
  let pages = 0;
  while (true) {
    const page = await queryConvex(url, key, fnPath, { cursor, limit });
    out.push(...page.items);
    pages++;
    if (page.isDone || !page.continueCursor) break;
    cursor = page.continueCursor;
    if (pages > 500) throw new Error(`${fnPath}: exceeded 500 pages safety cap`);
  }
  return out;
}

async function main() {
  const url = (process.env.CONVEX_SELF_HOSTED_URL || "http://127.0.0.1:3210").replace(/\/$/, "");
  const key = process.env.CONVEX_SELF_HOSTED_ADMIN_KEY || "";
  const refused = problemWithTaTarget(url, key);
  if (refused) {
    console.error(refused);
    process.exit(1);
  }

  const outArg = process.argv.find((a) => a.startsWith("--out="))?.slice(6);
  const dateTag = new Date().toISOString().slice(0, 10);
  const outPath = path.resolve(outArg || `ta-to-ops-export-${dateTag}.zip`);

  console.log(`Reading TA System from ${url}...`);
  const [clients, positions, users, jobPosts] = await Promise.all([
    readAllPages(url, key, "integrations/opsExport:exportClientsPage"),
    readAllPages(url, key, "integrations/opsExport:exportPositionsPage"),
    readAllPages(url, key, "integrations/opsExport:exportUsersPage"),
    readAllPages(url, key, "integrations/opsExport:exportJobPostsPage"),
  ]);

  const { manifest, zipBuffer } = buildExportBundle({ clients, positions, users, jobPosts });
  mkdirSync(path.dirname(outPath), { recursive: true });
  writeFileSync(outPath, zipBuffer);

  console.log("Export complete (no candidate PII included):");
  console.log(`  File:      ${outPath} (${zipBuffer.length} bytes)`);
  console.log(`  Clients:   ${manifest.counts.clients} ${JSON.stringify(manifest.counts.clientsByStatus)}`);
  console.log(`  Positions: ${manifest.counts.positions} ${JSON.stringify(manifest.counts.positionsByStatus)}`);
  console.log(`  Orphans:   ${manifest.counts.orphanPositions} (positions without a linked clientId)`);
  console.log(`  Users:     ${manifest.counts.users} (${manifest.counts.activeUsers} active)`);
  console.log(`  JobPosts:  ${manifest.counts.jobPosts} (LinkedIn posts with links)`);
}

if (import.meta.url === `file://${process.argv[1]?.replace(/\\/g, "/")}`) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
