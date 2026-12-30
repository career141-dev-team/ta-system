import assert from "node:assert/strict";
import {
  csvCell,
  deriveSource,
  formatBytes,
  formatJobDescriptionText,
  matchesStageScope,
  safePathSegment,
  toCsv,
  uniqueZipPath,
} from "../src/lib/adminExport";
import { createZipStream } from "../src/lib/zipStream";
import { PARTNER_PRIVATE_TABLES, PARTNER_READ_TABLES } from "../convex/integrations/partnerRead";

let pass = 0;
const ok = (label: string, fn: () => void | Promise<void>) =>
  Promise.resolve()
    .then(fn)
    .then(() => {
      pass++;
      console.log(`  ok   ${label}`);
    });

async function readAll(stream: ReadableStream<Uint8Array>): Promise<Buffer> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  return Buffer.concat(chunks);
}

async function main() {
  // ── deriveSource ──────────────────────────────────────────────────────────
  await ok("movedFrom classified as Moved from Another Job", () => {
    assert.equal(deriveSource({ movedFrom: { jobTitle: "CFO", postTitle: "LI" } }).category, "Moved from Another Job");
  });
  await ok("SCOOP code or scoopFromUserId classified as Database / SCOOP", () => {
    assert.equal(deriveSource({ taSourcingChannel: "SCOOP" }).category, "Database / SCOOP");
    assert.equal(deriveSource({ scoopFromUserId: "u1" }).category, "Database / SCOOP");
  });
  await ok("L / HH / headhunting classified as LinkedIn Search / Headhunting (L)", () => {
    assert.equal(deriveSource({ taSourcingChannel: "L" }).category, "LinkedIn Search / Headhunting (L)");
    assert.equal(deriveSource({ taSourcingChannel: "HH" }).category, "LinkedIn Search / Headhunting (L)");
    assert.equal(deriveSource({ sourceChannel: "headhunting" }).category, "LinkedIn Search / Headhunting (L)");
  });
  await ok("linkedin or jobPostId classified as LinkedIn Post", () => {
    assert.equal(deriveSource({ sourceChannel: "linkedin" }).category, "LinkedIn Post");
    assert.equal(deriveSource({ sourceChannel: "unknown", jobPostId: "p1" }).category, "LinkedIn Post");
  });
  await ok("whatsapp, meta, email/website, workable, manual, other", () => {
    assert.equal(deriveSource({ sourceChannel: "whatsapp" }).category, "WhatsApp");
    assert.equal(deriveSource({ sourceChannel: "meta_campaign" }).category, "Meta Campaign");
    assert.equal(deriveSource({ sourceChannel: "email_campaign" }).category, "Website / Email Campaign");
    assert.equal(deriveSource({ sourceChannel: "workable" }).category, "Workable");
    assert.equal(deriveSource({ sourceChannel: "manual_upload" }).category, "Manual Upload");
    assert.equal(deriveSource({ sourceChannel: "mystery" }).category, "Other");
  });

  // ── path & CSV helpers ────────────────────────────────────────────────────
  await ok("safePathSegment strips traversal and forbidden characters", () => {
    assert.equal(safePathSegment("../../etc/passwd"), "etc passwd");
    assert.equal(safePathSegment('A:B*C?"<D>|E... '), "A B C D E");
    assert.equal(safePathSegment("   "), "Unnamed");
  });
  await ok("uniqueZipPath deduplicates case-insensitively", () => {
    const used = new Set<string>();
    assert.equal(uniqueZipPath("pos/TA/cvs/John.pdf", used), "pos/TA/cvs/John.pdf");
    assert.equal(uniqueZipPath("pos/TA/cvs/john.PDF", used), "pos/TA/cvs/john (2).PDF");
    assert.equal(uniqueZipPath("pos/TA/cvs/John.pdf", used), "pos/TA/cvs/John (3).pdf");
  });
  await ok("csvCell neutralizes formula injection and quotes special chars", () => {
    assert.equal(csvCell("=SUM(A1:A2)"), "'=SUM(A1:A2)");
    assert.equal(csvCell("+123"), "'+123");
    assert.equal(csvCell("-bad"), "'-bad");
    assert.equal(csvCell("@cmd"), "'@cmd");
    assert.equal(csvCell('He said "hi", ok'), '"He said ""hi"", ok"');
    assert.ok(toCsv(["A", "B"], [["x", "y"]]).startsWith("\uFEFFA,B\r\nx,y\r\n"));
  });

  // ── stage scopes & formatters ─────────────────────────────────────────────
  await ok("matchesStageScope respects all four scopes", () => {
    assert.equal(matchesStageScope("new_cvs", "all"), true);
    assert.equal(matchesStageScope("new_cvs", "shortlisted"), false);
    assert.equal(matchesStageScope("ta_shortlist", "shortlisted"), true);
    assert.equal(matchesStageScope("ta_shortlist", "director"), false);
    assert.equal(matchesStageScope("director_shortlist", "director"), true);
    assert.equal(matchesStageScope("director_shortlist", "selected"), false);
    assert.equal(matchesStageScope("placed", "selected"), true);
  });
  await ok("formatBytes formats readable sizes", () => {
    assert.equal(formatBytes(0), "0 B");
    assert.equal(formatBytes(2048), "2.0 KB");
    assert.equal(formatBytes(2.5 * 1024 * 1024 * 1024), "2.5 GB");
  });
  await ok("formatJobDescriptionText includes JD, skills and client", () => {
    const text = formatJobDescriptionText({
      id: "j1",
      title: "Finance Manager",
      clientName: "Acme Ltd",
      status: "active",
      requiredSkills: ["ACCA", "SAP"],
      jobDescription: "Lead monthly close.",
    });
    assert.ok(text.includes("Acme Ltd — Finance Manager"));
    assert.ok(text.includes("ACCA"));
    assert.ok(text.includes("Lead monthly close."));
  });

  // ── Streaming ZIP64 writer ────────────────────────────────────────────────
  await ok("StreamingZipWriter emits valid ZIP with streamed + buffered entries", async () => {
    const cvContent = Buffer.from("Fake PDF content for streaming test — UTF-8: Sébastien", "utf8");
    const cvStream = new ReadableStream<Uint8Array>({
      start(c) {
        c.enqueue(cvContent.subarray(0, 12));
        c.enqueue(cvContent.subarray(12));
        c.close();
      },
    });
    const zipBytes = await readAll(
      createZipStream(async (zip) => {
        zip.addBuffer("00_summary/README.txt", "Hello world");
        await zip.addStream("positions/Acme/TA/cvs/Sébastien.pdf", cvStream);
      }),
    );
    assert.equal(zipBytes.readUInt32LE(0), 0x04034b50, "local header sig");
    assert.ok(zipBytes.includes(Buffer.from("00_summary/README.txt", "utf8")));
    assert.ok(zipBytes.includes(Buffer.from("positions/Acme/TA/cvs/Sébastien.pdf", "utf8")));
    assert.ok(zipBytes.includes(cvContent), "streamed payload bytes preserved");
    assert.ok(zipBytes.includes(Buffer.from([0x50, 0x4b, 0x07, 0x08])), "data descriptor sig");
    assert.ok(zipBytes.includes(Buffer.from([0x50, 0x4b, 0x01, 0x02])), "central dir sig");
    assert.ok(zipBytes.includes(Buffer.from([0x50, 0x4b, 0x05, 0x06])), "EOCD sig");
  });

  await ok("StreamingZipWriter emits ZIP64 EOCD & Locator when forced", async () => {
    const zipBytes = await readAll(
      createZipStream(
        async (zip) => {
          zip.addBuffer("a.txt", "abc");
        },
        { forceZip64: true },
      ),
    );
    assert.ok(zipBytes.includes(Buffer.from([0x50, 0x4b, 0x06, 0x06])), "ZIP64 EOCD sig");
    assert.ok(zipBytes.includes(Buffer.from([0x50, 0x4b, 0x06, 0x07])), "ZIP64 Locator sig");
  });

  // ── partnerRead security hardening ────────────────────────────────────────
  await ok("sensitive settings/auth tables moved out of PARTNER_READ_TABLES", () => {
    const blocked = [
      "appSettings",
      "taSettings",
      "oauthStates",
      "graphSubscriptions",
      "m365Accounts",
      "whatsappSessions",
      "voiceAgentNonces",
    ];
    for (const t of blocked) {
      assert.ok((PARTNER_PRIVATE_TABLES as readonly string[]).includes(t), `${t} must be private`);
      assert.ok(!(PARTNER_READ_TABLES as readonly string[]).includes(t), `${t} must not be partner-readable`);
    }
  });

  console.log(`\n${pass} passed, 0 failed`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
