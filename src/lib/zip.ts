import {crc32} from 'node:zlib';

/**
 * [41] A ZIP archive of files stored as they are (no compression), without a library: a local header and the bytes
 * for each file, then the central directory and its end record (PKWARE APPNOTE 4.3). Names are UTF-8. Enough for a
 * bundle of CSV files that any unzip tool opens; not for files of 4 GB or more.
 *
 * [55] `zipStoredStream` writes the same layout while streaming: each file's body may arrive in chunks. The local
 * header uses the data-descriptor flag (bit 3) so CRC and sizes follow the body; the central directory still holds
 * the real values. `readStoredZip` reads sizes from the central directory, so both shapes round-trip.
 */

export type ZipEntry = {name: string; content: string | Buffer};

/** One file in a streamed archive: a name and a body that may arrive in chunks (bytes or UTF-8 text). */
export type ZipStreamEntry = {name: string; body: AsyncIterable<Uint8Array | string> | Uint8Array | string};

const LOCAL_HEADER = 0x04034b50;
const CENTRAL_HEADER = 0x02014b50;
const END_OF_CENTRAL_DIRECTORY = 0x06054b50;
/** Optional data-descriptor signature (APPNOTE); widely written and accepted. */
const DATA_DESCRIPTOR = 0x08074b50;
/** Version 2.0: the lowest that knows folders and the UTF-8 flag. */
const VERSION = 20;
/** Bit 11: the file name is UTF-8. */
const UTF8_NAMES = 0x0800;
/** Bit 3: CRC and sizes come in a data descriptor after the file body (needed to stream a file). */
const DATA_DESCRIPTOR_FLAG = 0x0008;
const STORED = 0;
/** 1 Jan 1980 00:00, the earliest DOS date: the bundle's files carry no meaningful time. */
const DOS_DATE = 0x21;
const LOCAL_HEADER_SIZE = 30;
const CENTRAL_HEADER_SIZE = 46;
const DATA_DESCRIPTOR_SIZE = 16;
const END_SIZE = 22;

function asBuffer(chunk: Uint8Array | string): Buffer {
  return typeof chunk === 'string' ? Buffer.from(chunk, 'utf8') : Buffer.from(chunk);
}

function localHeader(name: Buffer, flags: number, checksum: number, size: number): Buffer {
  const local = Buffer.alloc(LOCAL_HEADER_SIZE);
  local.writeUInt32LE(LOCAL_HEADER, 0);
  local.writeUInt16LE(VERSION, 4);
  local.writeUInt16LE(flags, 6);
  local.writeUInt16LE(STORED, 8);
  local.writeUInt16LE(0, 10);
  local.writeUInt16LE(DOS_DATE, 12);
  local.writeUInt32LE(checksum, 14);
  local.writeUInt32LE(size, 18);
  local.writeUInt32LE(size, 22);
  local.writeUInt16LE(name.length, 26);
  local.writeUInt16LE(0, 28);
  return local;
}

function dataDescriptor(checksum: number, size: number): Buffer {
  const descriptor = Buffer.alloc(DATA_DESCRIPTOR_SIZE);
  descriptor.writeUInt32LE(DATA_DESCRIPTOR, 0);
  descriptor.writeUInt32LE(checksum, 4);
  descriptor.writeUInt32LE(size, 8);
  descriptor.writeUInt32LE(size, 12);
  return descriptor;
}

function centralHeader(name: Buffer, flags: number, checksum: number, size: number, offset: number): Buffer {
  const header = Buffer.alloc(CENTRAL_HEADER_SIZE);
  header.writeUInt32LE(CENTRAL_HEADER, 0);
  header.writeUInt16LE(VERSION, 4);
  header.writeUInt16LE(VERSION, 6);
  header.writeUInt16LE(flags, 8);
  header.writeUInt16LE(STORED, 10);
  header.writeUInt16LE(0, 12);
  header.writeUInt16LE(DOS_DATE, 14);
  header.writeUInt32LE(checksum, 16);
  header.writeUInt32LE(size, 20);
  header.writeUInt32LE(size, 24);
  header.writeUInt16LE(name.length, 28);
  header.writeUInt32LE(offset, 42);
  return header;
}

function endOfCentralDirectory(count: number, directoryLength: number, directoryOffset: number): Buffer {
  const end = Buffer.alloc(END_SIZE);
  end.writeUInt32LE(END_OF_CENTRAL_DIRECTORY, 0);
  end.writeUInt16LE(count, 8);
  end.writeUInt16LE(count, 10);
  end.writeUInt32LE(directoryLength, 12);
  end.writeUInt32LE(directoryOffset, 16);
  return end;
}

export function zipStored(entries: ZipEntry[]): Buffer {
  const parts: Buffer[] = [];
  const central: Buffer[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const data = typeof entry.content === 'string' ? Buffer.from(entry.content, 'utf8') : entry.content;
    const checksum = crc32(data);
    parts.push(localHeader(name, UTF8_NAMES, checksum, data.length), name, data);
    central.push(centralHeader(name, UTF8_NAMES, checksum, data.length, offset), name);
    offset += LOCAL_HEADER_SIZE + name.length + data.length;
  }
  const directory = Buffer.concat(central);
  return Buffer.concat([...parts, directory, endOfCentralDirectory(entries.length, directory.length, offset)]);
}

/**
 * [55] Yields the ZIP a chunk at a time. Each entry's body is written as it arrives; CRC and sizes follow in a
 * data descriptor so a large CSV never has to sit in memory whole before the local header.
 */
export async function* zipStoredStream(entries: AsyncIterable<ZipStreamEntry>): AsyncGenerator<Uint8Array> {
  const central: Buffer[] = [];
  let offset = 0;
  let count = 0;
  for await (const entry of entries) {
    const name = Buffer.from(entry.name, 'utf8');
    const flags = UTF8_NAMES | DATA_DESCRIPTOR_FLAG;
    yield localHeader(name, flags, 0, 0);
    yield name;
    let checksum = 0;
    let size = 0;
    const body: AsyncIterable<Uint8Array | string> =
      typeof entry.body === 'string' || entry.body instanceof Uint8Array
        ? (async function* () {
            yield entry.body as Uint8Array | string;
          })()
        : entry.body;
    for await (const chunk of body) {
      const data = asBuffer(chunk);
      if (data.length === 0) {
        continue;
      }
      checksum = crc32(data, checksum);
      size += data.length;
      yield data;
    }
    yield dataDescriptor(checksum, size);
    central.push(centralHeader(name, flags, checksum, size, offset), name);
    offset += LOCAL_HEADER_SIZE + name.length + size + DATA_DESCRIPTOR_SIZE;
    count++;
  }
  const directory = Buffer.concat(central);
  yield directory;
  yield endOfCentralDirectory(count, directory.length, offset);
}

/** Collect a streamed archive into one Buffer (tests and callers that still need the whole file). */
export async function bufferFromZipStream(stream: ReadableStream<Uint8Array> | AsyncIterable<Uint8Array>): Promise<Buffer> {
  const parts: Buffer[] = [];
  if (Symbol.asyncIterator in stream) {
    for await (const chunk of stream) {
      parts.push(Buffer.from(chunk));
    }
  } else {
    const reader = stream.getReader();
    for (;;) {
      const {done, value} = await reader.read();
      if (done) {
        break;
      }
      parts.push(Buffer.from(value));
    }
  }
  return Buffer.concat(parts);
}

/** The files in an archive zipStored (or zipStoredStream) wrote, read back through its central directory. */
export function readStoredZip(archive: Buffer): ZipEntry[] {
  const end = archive.length - END_SIZE;
  if (archive.readUInt32LE(end) !== END_OF_CENTRAL_DIRECTORY) {
    throw new Error('Not a ZIP archive');
  }
  const count = archive.readUInt16LE(end + 10);
  let at = archive.readUInt32LE(end + 16);
  const entries: ZipEntry[] = [];
  for (let index = 0; index < count; index++) {
    const size = archive.readUInt32LE(at + 20);
    const nameLength = archive.readUInt16LE(at + 28);
    const local = archive.readUInt32LE(at + 42);
    const name = archive.subarray(at + CENTRAL_HEADER_SIZE, at + CENTRAL_HEADER_SIZE + nameLength).toString('utf8');
    const start = local + LOCAL_HEADER_SIZE + archive.readUInt16LE(local + 26);
    const content = archive.subarray(start, start + size);
    if (crc32(content) !== archive.readUInt32LE(at + 16)) {
      throw new Error(`Damaged file in the archive: ${name}`);
    }
    entries.push({name, content});
    at += CENTRAL_HEADER_SIZE + nameLength;
  }
  return entries;
}
