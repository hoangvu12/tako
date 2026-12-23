import { readFile } from "node:fs/promises";
import { crc32 } from "node:zlib";

export interface ZipEntry { name: string; path: string; size: number }

const LOCAL = 0x04034b50, CENTRAL = 0x02014b50, END = 0x06054b50;
const VERSION = 20, NAMES_IN_UTF8 = 0x0800;
const LOCAL_BYTES = 30, CENTRAL_BYTES = 46, END_BYTES = 22;

const bytesOf = (name: string) => Buffer.from(name, "utf8");

export const zipLength = (entries: readonly ZipEntry[]): number =>
  entries.reduce((length, { name, size }) => length + LOCAL_BYTES + CENTRAL_BYTES + 2 * bytesOf(name).length + size, END_BYTES);

function headerOf(name: Buffer, checksum: number, size: number, made: Date): Buffer {
  const header = Buffer.alloc(26);
  header.writeUInt16LE(VERSION, 0);
  header.writeUInt16LE(NAMES_IN_UTF8, 2);
  header.writeUInt16LE((made.getHours() << 11) | (made.getMinutes() << 5) | (made.getSeconds() >> 1), 6);
  header.writeUInt16LE(((made.getFullYear() - 1980) << 9) | ((made.getMonth() + 1) << 5) | made.getDate(), 8);
  header.writeUInt32LE(checksum, 10);
  header.writeUInt32LE(size, 14);
  header.writeUInt32LE(size, 18);
  header.writeUInt16LE(name.length, 22);
  return header;
}

const number = (value: number, bytes = 4) => {
  const buffer = Buffer.alloc(bytes);
  buffer.writeUIntLE(value, 0, bytes);
  return buffer;
};

export async function* zipOf(entries: readonly ZipEntry[]): AsyncGenerator<Buffer> {
  const directory: Buffer[] = [], made = new Date();
  let at = 0;
  for (const { name: text, path } of entries) {
    const data = await readFile(path), name = bytesOf(text), header = headerOf(name, crc32(data), data.length, made);
    directory.push(Buffer.concat([number(CENTRAL), number(VERSION, 2), header, Buffer.alloc(10), number(at), name]));
    yield Buffer.concat([number(LOCAL), header, name]);
    yield data;
    at += LOCAL_BYTES + name.length + data.length;
  }
  const central = Buffer.concat(directory);
  yield central;
  yield Buffer.concat([number(END), Buffer.alloc(4), number(entries.length, 2), number(entries.length, 2), number(central.length), number(at), Buffer.alloc(2)]);
}
