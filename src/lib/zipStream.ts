import { crc32 } from "node:zlib";

/**
 * Zero-dependency streaming Stored ZIP + ZIP64 writer.
 *
 * Uses:
 * - method 0 (STORE): PDFs/DOCX are already compressed, so skipping deflate
 *   keeps CPU low and avoids compression buffers.
 * - general purpose bit 3 (0x0800 UTF-8 | 0x0008 data descriptor) so entries
 *   stream straight from upstream R2/storage chunks into the HTTP response with
 *   flat memory usage even for 2–5+ GB exports.
 * - ZIP64 extra fields, 64-bit data descriptors, and ZIP64 End of Central
 *   Directory when an archive exceeds 4 GiB (or 65,535 entries), or when
 *   `forceZip64` is passed (used in unit tests).
 */

const UINT32_MAX = 0xffffffff;
const UINT16_MAX = 0xffff;

interface CentralEntry {
  name: Uint8Array;
  crc: number;
  size: bigint;
  offset: bigint;
  time: number;
  date: number;
  useZip64: boolean;
}

export interface ZipStreamOptions {
  /** Overrides the 4 GiB / 65,535 threshold for testing ZIP64 output. */
  forceZip64?: boolean;
  /** Optional timestamp applied to entries. */
  at?: Date;
}

function dosTimeDate(at: Date): { time: number; date: number } {
  const year = Math.max(1980, at.getFullYear());
  return {
    time: (at.getHours() << 11) | (at.getMinutes() << 5) | (at.getSeconds() >> 1),
    date: ((year - 1980) << 9) | ((at.getMonth() + 1) << 5) | at.getDate(),
  };
}

export class StreamingZipWriter {
  private entries: CentralEntry[] = [];
  private offset = 0n;
  private readonly time: number;
  private readonly date: number;
  private readonly forceZip64: boolean;
  private readonly controller: ReadableStreamDefaultController<Uint8Array>;

  constructor(
    controller: ReadableStreamDefaultController<Uint8Array>,
    options: ZipStreamOptions = {},
  ) {
    this.controller = controller;
    const td = dosTimeDate(options.at ?? new Date());
    this.time = td.time;
    this.date = td.date;
    this.forceZip64 = Boolean(options.forceZip64);
  }

  private emit(chunk: Uint8Array): void {
    this.controller.enqueue(chunk);
    this.offset += BigInt(chunk.byteLength);
  }

  /** Write a complete in-memory file (CSVs, JSON, README). */
  addBuffer(name: string, data: Uint8Array | string): void {
    const bytes = typeof data === "string" ? Buffer.from(data, "utf8") : data;
    const nameBytes = Buffer.from(name, "utf8");
    const entryOffset = this.offset;
    const size = BigInt(bytes.byteLength);
    const useZip64 = this.forceZip64 || size > BigInt(UINT32_MAX) || entryOffset > BigInt(UINT32_MAX);
    const crc = crc32(bytes) >>> 0;

    // Local file header (no data descriptor needed for known-size buffers)
    const extraLen = useZip64 ? 20 : 0;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(useZip64 ? 45 : 20, 4);
    local.writeUInt16LE(0x0800, 6); // UTF-8
    local.writeUInt16LE(0, 8); // STORE
    local.writeUInt16LE(this.time, 10);
    local.writeUInt16LE(this.date, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(useZip64 ? UINT32_MAX : Number(size), 18);
    local.writeUInt32LE(useZip64 ? UINT32_MAX : Number(size), 22);
    local.writeUInt16LE(nameBytes.byteLength, 26);
    local.writeUInt16LE(extraLen, 28);
    this.emit(local);
    this.emit(nameBytes);

    if (useZip64) {
      const extra = Buffer.alloc(20);
      extra.writeUInt16LE(0x0001, 0);
      extra.writeUInt16LE(16, 2);
      extra.writeBigUInt64LE(size, 4);
      extra.writeBigUInt64LE(size, 12);
      this.emit(extra);
    }

    if (bytes.byteLength > 0) this.emit(bytes);

    this.entries.push({ name: nameBytes, crc, size, offset: entryOffset, time: this.time, date: this.date, useZip64 });
  }

  /** Stream a ReadableStream directly into the archive (CV files). */
  async addStream(name: string, stream: ReadableStream<Uint8Array>): Promise<{ crc: number; size: bigint }> {
    const nameBytes = Buffer.from(name, "utf8");
    const entryOffset = this.offset;
    // Always use ZIP64 data descriptor when streaming unknown sizes so >4 GiB entries never corrupt.
    const useZip64 = true;

    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(45, 4); // ZIP64 version needed
    local.writeUInt16LE(0x0808, 6); // UTF-8 + data descriptor
    local.writeUInt16LE(0, 8); // STORE
    local.writeUInt16LE(this.time, 10);
    local.writeUInt16LE(this.date, 12);
    local.writeUInt32LE(0, 14);
    local.writeUInt32LE(0, 18);
    local.writeUInt32LE(0, 22);
    local.writeUInt16LE(nameBytes.byteLength, 26);
    local.writeUInt16LE(0, 28);
    this.emit(local);
    this.emit(nameBytes);

    let crc = 0;
    let size = 0n;
    const reader = stream.getReader();
    try {
      while (true) {
        const { value, done } = await reader.read();
        if (done) break;
        if (value && value.byteLength > 0) {
          crc = crc32(value, crc) >>> 0;
          size += BigInt(value.byteLength);
          this.emit(value);
        }
      }
    } finally {
      reader.releaseLock();
    }

    // ZIP64 data descriptor (24 bytes: sig + crc32 + u64 comp + u64 uncomp)
    const dd = Buffer.alloc(24);
    dd.writeUInt32LE(0x08074b50, 0);
    dd.writeUInt32LE(crc, 4);
    dd.writeBigUInt64LE(size, 8);
    dd.writeBigUInt64LE(size, 16);
    this.emit(dd);

    this.entries.push({ name: nameBytes, crc, size, offset: entryOffset, time: this.time, date: this.date, useZip64 });
    return { crc, size };
  }

  /** Write Central Directory + EOCD (and ZIP64 EOCD/Locator when needed) and close stream. */
  finalize(): { entries: number; bytes: bigint } {
    const cdOffset = this.offset;
    for (const e of this.entries) {
      const need64Size = this.forceZip64 || e.size >= BigInt(UINT32_MAX);
      const need64Offset = this.forceZip64 || e.offset >= BigInt(UINT32_MAX);
      const fields: Buffer[] = [];
      if (need64Size) {
        const b = Buffer.alloc(16);
        b.writeBigUInt64LE(e.size, 0);
        b.writeBigUInt64LE(e.size, 8);
        fields.push(b);
      }
      if (need64Offset) {
        const b = Buffer.alloc(8);
        b.writeBigUInt64LE(e.offset, 0);
        fields.push(b);
      }
      const extraData = fields.length > 0 ? Buffer.concat(fields) : Buffer.alloc(0);
      const extraHeader = extraData.length > 0 ? Buffer.alloc(4) : Buffer.alloc(0);
      if (extraHeader.length > 0) {
        extraHeader.writeUInt16LE(0x0001, 0);
        extraHeader.writeUInt16LE(extraData.length, 2);
      }

      const cd = Buffer.alloc(46);
      cd.writeUInt32LE(0x02014b50, 0);
      cd.writeUInt16LE(e.useZip64 || extraData.length > 0 ? 45 : 20, 4); // made by
      cd.writeUInt16LE(e.useZip64 || extraData.length > 0 ? 45 : 20, 6); // needed
      cd.writeUInt16LE(0x0800, 8); // UTF-8
      cd.writeUInt16LE(0, 10); // STORE
      cd.writeUInt16LE(e.time, 12);
      cd.writeUInt16LE(e.date, 14);
      cd.writeUInt32LE(e.crc, 16);
      cd.writeUInt32LE(need64Size ? UINT32_MAX : Number(e.size), 20);
      cd.writeUInt32LE(need64Size ? UINT32_MAX : Number(e.size), 24);
      cd.writeUInt16LE(e.name.byteLength, 28);
      cd.writeUInt16LE(extraHeader.length + extraData.length, 30);
      cd.writeUInt32LE(need64Offset ? UINT32_MAX : Number(e.offset), 42);

      this.emit(cd);
      this.emit(e.name);
      if (extraHeader.length > 0) {
        this.emit(extraHeader);
        this.emit(extraData);
      }
    }

    const cdSize = this.offset - cdOffset;
    const entryCount = BigInt(this.entries.length);
    const needZip64Eocd =
      this.forceZip64 ||
      entryCount >= BigInt(UINT16_MAX) ||
      cdSize >= BigInt(UINT32_MAX) ||
      cdOffset >= BigInt(UINT32_MAX);

    if (needZip64Eocd) {
      const z64EocdOffset = this.offset;
      const z64Eocd = Buffer.alloc(56);
      z64Eocd.writeUInt32LE(0x06064b50, 0);
      z64Eocd.writeBigUInt64LE(44n, 4); // size of remaining record
      z64Eocd.writeUInt16LE(45, 12);
      z64Eocd.writeUInt16LE(45, 14);
      z64Eocd.writeUInt32LE(0, 16);
      z64Eocd.writeUInt32LE(0, 20);
      z64Eocd.writeBigUInt64LE(entryCount, 24);
      z64Eocd.writeBigUInt64LE(entryCount, 32);
      z64Eocd.writeBigUInt64LE(cdSize, 40);
      z64Eocd.writeBigUInt64LE(cdOffset, 48);
      this.emit(z64Eocd);

      const locator = Buffer.alloc(20);
      locator.writeUInt32LE(0x07064b50, 0);
      locator.writeUInt32LE(0, 4);
      locator.writeBigUInt64LE(z64EocdOffset, 8);
      locator.writeUInt32LE(1, 16);
      this.emit(locator);
    }

    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(needZip64Eocd ? UINT16_MAX : Number(entryCount), 8);
    eocd.writeUInt16LE(needZip64Eocd ? UINT16_MAX : Number(entryCount), 10);
    eocd.writeUInt32LE(needZip64Eocd ? UINT32_MAX : Number(cdSize), 12);
    eocd.writeUInt32LE(needZip64Eocd ? UINT32_MAX : Number(cdOffset), 16);
    eocd.writeUInt16LE(0, 20);
    this.emit(eocd);

    this.controller.close();
    return { entries: this.entries.length, bytes: this.offset };
  }
}

export function createZipStream(
  writerFn: (zip: StreamingZipWriter) => Promise<void>,
  options: ZipStreamOptions = {},
): ReadableStream<Uint8Array> {
  return new ReadableStream<Uint8Array>({
    async start(controller) {
      const zip = new StreamingZipWriter(controller, options);
      try {
        await writerFn(zip);
        zip.finalize();
      } catch (err) {
        controller.error(err);
      }
    },
  });
}
