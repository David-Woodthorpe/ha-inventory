import { closeSync, openSync, readFileSync, rmSync, writeSync } from 'node:fs';
import { deflateRawSync, inflateRawSync } from 'node:zlib';

/**
 * Minimal ZIP reader/writer for the backup archive. Backups only need regular
 * files with standard DEFLATE or stored entries, so this avoids pulling in a
 * dependency just to package inventory.db and the uploads directory.
 */

const localHeaderSignature = 0x04034b50;
const centralHeaderSignature = 0x02014b50;
const endOfCentralDirectorySignature = 0x06054b50;
const utf8Flag = 0x0800;
const maxUint16 = 0xffff;
const maxUint32 = 0xffffffff;

const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let value = i;
  for (let bit = 0; bit < 8; bit++) {
    value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  }
  crcTable[i] = value >>> 0;
}

export function crc32(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of data) {
    crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function dosDateTime(date: Date): { time: number; date: number } {
  const year = Math.min(2107, Math.max(1980, date.getUTCFullYear()));
  const month = date.getUTCMonth() + 1;
  const day = date.getUTCDate();
  const hours = date.getUTCHours();
  const minutes = date.getUTCMinutes();
  const seconds = Math.floor(date.getUTCSeconds() / 2);
  return {
    time: (hours << 11) | (minutes << 5) | seconds,
    date: ((year - 1980) << 9) | (month << 5) | day
  };
}

function writeAllSync(fd: number, buffer: Uint8Array): void {
  let offset = 0;
  while (offset < buffer.length) {
    const written = writeSync(fd, buffer, offset, buffer.length - offset);
    if (written <= 0) throw new Error('Could not write the backup archive.');
    offset += written;
  }
}

export interface ZipWriteEntry {
  name: string;
  data?: Uint8Array;
  filePath?: string;
  mtime?: Date;
}

interface CentralEntry {
  name: Buffer;
  method: number;
  crc: number;
  compressedSize: number;
  uncompressedSize: number;
  localOffset: number;
  dosTime: number;
  dosDate: number;
}

/** Write entries as a standard ZIP archive, rejecting anything that would need ZIP64. */
export function writeZipFile(outputPath: string, entries: ZipWriteEntry[]): void {
  if (entries.length > maxUint16) {
    throw new Error('The backup contains too many files to fit in a single ZIP archive.');
  }

  const fd = openSync(outputPath, 'wx', 0o600);
  const central: CentralEntry[] = [];
  let offset = 0;
  let ok = false;

  try {
    for (const entry of entries) {
      const name = Buffer.from(entry.name, 'utf8');
      if (name.length === 0 || name.length > maxUint16) {
        throw new Error('A file name in the backup is not valid for a ZIP archive.');
      }
      const data = entry.data
        ? Buffer.from(entry.data.buffer, entry.data.byteOffset, entry.data.byteLength)
        : readFileSync(entry.filePath as string);
      if (data.length > maxUint32) {
        throw new Error('A file in the backup is too large for a ZIP archive (over 4 GB).');
      }

      const crc = crc32(data);
      const compressed = deflateRawSync(data);
      let method = 8;
      let payload: Buffer = compressed;
      if (compressed.length >= data.length) {
        method = 0;
        payload = data;
      }
      if (payload.length > maxUint32) {
        throw new Error('The backup is too large for a ZIP archive (over 4 GB).');
      }

      const { time: dosTime, date: dosDate } = dosDateTime(entry.mtime ?? new Date());
      if (offset > maxUint32) {
        throw new Error('The backup is too large for a ZIP archive (over 4 GB).');
      }

      const header = Buffer.alloc(30);
      header.writeUInt32LE(localHeaderSignature, 0);
      header.writeUInt16LE(20, 4);
      header.writeUInt16LE(utf8Flag, 6);
      header.writeUInt16LE(method, 8);
      header.writeUInt16LE(dosTime, 10);
      header.writeUInt16LE(dosDate, 12);
      header.writeUInt32LE(crc, 14);
      header.writeUInt32LE(payload.length, 18);
      header.writeUInt32LE(data.length, 22);
      header.writeUInt16LE(name.length, 26);
      header.writeUInt16LE(0, 28);

      writeAllSync(fd, header);
      writeAllSync(fd, name);
      writeAllSync(fd, payload);

      central.push({
        name,
        method,
        crc,
        compressedSize: payload.length,
        uncompressedSize: data.length,
        localOffset: offset,
        dosTime,
        dosDate
      });
      offset += header.length + name.length + payload.length;
      if (offset > maxUint32) {
        throw new Error('The backup is too large for a ZIP archive (over 4 GB).');
      }
    }

    const centralStart = offset;
    for (const entry of central) {
      const header = Buffer.alloc(46);
      header.writeUInt32LE(centralHeaderSignature, 0);
      header.writeUInt16LE(0x031e, 4);
      header.writeUInt16LE(20, 6);
      header.writeUInt16LE(utf8Flag, 8);
      header.writeUInt16LE(entry.method, 10);
      header.writeUInt16LE(entry.dosTime, 12);
      header.writeUInt16LE(entry.dosDate, 14);
      header.writeUInt32LE(entry.crc, 16);
      header.writeUInt32LE(entry.compressedSize, 20);
      header.writeUInt32LE(entry.uncompressedSize, 24);
      header.writeUInt16LE(entry.name.length, 28);
      header.writeUInt16LE(0, 30);
      header.writeUInt16LE(0, 32);
      header.writeUInt16LE(0, 34);
      header.writeUInt16LE(0, 36);
      header.writeUInt32LE((0o100644 << 16) >>> 0, 38);
      header.writeUInt32LE(entry.localOffset, 42);
      writeAllSync(fd, header);
      writeAllSync(fd, entry.name);
      offset += header.length + entry.name.length;
      if (offset > maxUint32) {
        throw new Error('The backup is too large for a ZIP archive (over 4 GB).');
      }
    }

    const centralSize = offset - centralStart;
    const end = Buffer.alloc(22);
    end.writeUInt32LE(endOfCentralDirectorySignature, 0);
    end.writeUInt16LE(0, 4);
    end.writeUInt16LE(0, 6);
    end.writeUInt16LE(central.length, 8);
    end.writeUInt16LE(central.length, 10);
    end.writeUInt32LE(centralSize, 12);
    end.writeUInt32LE(centralStart, 16);
    end.writeUInt16LE(0, 20);
    writeAllSync(fd, end);
    ok = true;
  } finally {
    try {
      closeSync(fd);
    } catch {
      // ignore close failures while reporting the original error
    }
    if (!ok) rmSync(outputPath, { force: true });
  }
}

export interface ZipEntryInfo {
  name: string;
  method: number;
  crc32: number;
  compressedSize: number;
  uncompressedSize: number;
  dataStart: number;
  isDirectory: boolean;
}

export interface ZipReadLimits {
  maxEntries: number;
  maxEntryBytes: number;
  maxTotalBytes: number;
}

function validateEntryName(name: string): void {
  if (name.length === 0 || name.length > 1024) {
    throw new Error('The backup ZIP contains an invalid file name.');
  }
  if (name.includes('\0') || name.includes('\\')) {
    throw new Error('The backup ZIP contains an unsafe file name.');
  }
  if (name.startsWith('/') || /^[A-Za-z]:/.test(name)) {
    throw new Error('The backup ZIP contains an unsafe file name.');
  }
  const trimmed = name.endsWith('/') ? name.slice(0, -1) : name;
  const parts = trimmed.split('/');
  if (parts.some((part) => part === '' || part === '.' || part === '..')) {
    throw new Error('The backup ZIP contains an unsafe file name.');
  }
}

function findEndOfCentralDirectory(buffer: Buffer): number {
  if (buffer.length < 22) {
    throw new Error('The uploaded file is not a valid ZIP archive.');
  }
  const earliest = Math.max(0, buffer.length - 22 - 0xffff);
  for (let offset = buffer.length - 22; offset >= earliest; offset--) {
    if (buffer.readUInt32LE(offset) !== endOfCentralDirectorySignature) continue;
    const commentLength = buffer.readUInt16LE(offset + 20);
    if (offset + 22 + commentLength === buffer.length) return offset;
  }
  throw new Error('The uploaded file is not a valid ZIP archive.');
}

/** Read and validate the ZIP central directory without decompressing file data yet. */
export function readZipDirectory(buffer: Buffer, limits: ZipReadLimits): ZipEntryInfo[] {
  const end = findEndOfCentralDirectory(buffer);
  const diskNumber = buffer.readUInt16LE(end + 4);
  const centralDisk = buffer.readUInt16LE(end + 6);
  const entriesOnDisk = buffer.readUInt16LE(end + 8);
  const totalEntries = buffer.readUInt16LE(end + 10);
  const centralSize = buffer.readUInt32LE(end + 12);
  const centralOffset = buffer.readUInt32LE(end + 16);

  if (diskNumber !== 0 || centralDisk !== 0 || entriesOnDisk !== totalEntries) {
    throw new Error('Multi-volume ZIP backups are not supported.');
  }
  if (
    totalEntries === maxUint16 ||
    centralSize === maxUint32 ||
    centralOffset === maxUint32
  ) {
    throw new Error('ZIP64 backups are not supported. Keep the backup under 4 GB and 65,535 files.');
  }
  if (totalEntries > limits.maxEntries) {
    throw new Error(`The backup ZIP contains more than ${limits.maxEntries} files.`);
  }
  if (centralOffset + centralSize > buffer.length) {
    throw new Error('The backup ZIP is truncated or corrupt.');
  }

  const entries: ZipEntryInfo[] = [];
  const names = new Set<string>();
  let totalUncompressed = 0;
  let position = centralOffset;

  for (let index = 0; index < totalEntries; index++) {
    if (position + 46 > buffer.length || buffer.readUInt32LE(position) !== centralHeaderSignature) {
      throw new Error('The backup ZIP is truncated or corrupt.');
    }

    const flags = buffer.readUInt16LE(position + 8);
    if (flags & 0x0001) {
      throw new Error('Encrypted ZIP backups are not supported.');
    }
    const method = buffer.readUInt16LE(position + 10);
    if (method !== 0 && method !== 8) {
      throw new Error('The backup ZIP uses an unsupported compression method.');
    }

    const crc = buffer.readUInt32LE(position + 16);
    const compressedSize = buffer.readUInt32LE(position + 20);
    const uncompressedSize = buffer.readUInt32LE(position + 24);
    const nameLength = buffer.readUInt16LE(position + 28);
    const extraLength = buffer.readUInt16LE(position + 30);
    const commentLength = buffer.readUInt16LE(position + 32);
    const diskStart = buffer.readUInt16LE(position + 34);
    const localOffset = buffer.readUInt32LE(position + 42);

    if (
      diskStart !== 0 ||
      compressedSize === maxUint32 ||
      uncompressedSize === maxUint32 ||
      localOffset === maxUint32
    ) {
      throw new Error('ZIP64 backups are not supported. Keep the backup under 4 GB and 65,535 files.');
    }
    if (position + 46 + nameLength + extraLength + commentLength > buffer.length) {
      throw new Error('The backup ZIP is truncated or corrupt.');
    }

    const name = buffer
      .subarray(position + 46, position + 46 + nameLength)
      .toString('utf8');
    validateEntryName(name);
    if (names.has(name)) {
      throw new Error(`The backup ZIP contains duplicate entry "${name}".`);
    }
    names.add(name);

    const isDirectory = name.endsWith('/');
    if (uncompressedSize > limits.maxEntryBytes) {
      throw new Error('A file in the backup ZIP is too large to restore.');
    }
    totalUncompressed += uncompressedSize;
    if (totalUncompressed > limits.maxTotalBytes) {
      throw new Error('The backup ZIP expands to more data than this server allows.');
    }

    if (localOffset + 30 > buffer.length || buffer.readUInt32LE(localOffset) !== localHeaderSignature) {
      throw new Error('The backup ZIP is truncated or corrupt.');
    }
    const localNameLength = buffer.readUInt16LE(localOffset + 26);
    const localExtraLength = buffer.readUInt16LE(localOffset + 28);
    const localNameEnd = localOffset + 30 + localNameLength;
    if (localNameEnd + localExtraLength > buffer.length) {
      throw new Error('The backup ZIP is truncated or corrupt.');
    }
    const localName = buffer.subarray(localOffset + 30, localNameEnd).toString('utf8');
    if (localName !== name) {
      throw new Error('The backup ZIP has mismatched local and central file names.');
    }
    const dataStart = localNameEnd + localExtraLength;
    if (dataStart + compressedSize > buffer.length) {
      throw new Error('The backup ZIP is truncated or corrupt.');
    }

    entries.push({
      name,
      method,
      crc32: crc,
      compressedSize,
      uncompressedSize,
      dataStart,
      isDirectory
    });
    position += 46 + nameLength + extraLength + commentLength;
    if (position > centralOffset + centralSize) {
      throw new Error('The backup ZIP is truncated or corrupt.');
    }
  }

  return entries;
}

/** Decompress and verify one entry. Callers enforce a per-entry limit in readZipDirectory. */
export function readZipEntryData(buffer: Buffer, entry: ZipEntryInfo, maxEntryBytes: number): Buffer {
  if (entry.isDirectory) return Buffer.alloc(0);
  const payload = buffer.subarray(entry.dataStart, entry.dataStart + entry.compressedSize);

  let data: Buffer;
  if (entry.method === 0) {
    if (entry.compressedSize !== entry.uncompressedSize) {
      throw new Error('The backup ZIP contains a corrupt stored file.');
    }
    data = Buffer.from(payload);
  } else {
    try {
      data = inflateRawSync(payload, { maxOutputLength: maxEntryBytes });
    } catch {
      throw new Error('The backup ZIP contains a corrupt or oversized file.');
    }
  }

  if (data.length !== entry.uncompressedSize || crc32(data) !== entry.crc32) {
    throw new Error('The backup ZIP failed its file integrity check.');
  }
  return data;
}
