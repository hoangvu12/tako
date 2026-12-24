import type { Readable, Writable } from "node:stream";

// Chrome ends a native messaging host that sends it a message over 1 MB.
const MESSAGE_LIMIT = 1 << 20;
const ENVELOPE_BYTES = 64;
const CHUNK_CHARACTERS = 128 << 10;

/** The extension's service worker at the other end of this process's stdin and stdout. */
export class NativeMessages {
  readonly #output: Writable;

  constructor(input: Readable, output: Writable, received: (message: Record<string, unknown>) => void) {
    this.#output = output;
    let parts: Buffer[] = [];
    let size = 0;
    input.on("data", (part: Buffer) => {
      parts.push(part);
      size += part.length;
      while (size >= 4) {
        if (parts[0]!.length < 4) parts = [Buffer.concat(parts)];
        const end = 4 + parts[0]!.readUInt32LE(0);
        if (size < end) return;
        const all = Buffer.concat(parts);
        parts = [all.subarray(end)];
        size -= end;
        received(JSON.parse(all.toString("utf8", 4, end)) as Record<string, unknown>);
      }
    });
  }

  send(message: object): void {
    const body = Buffer.from(JSON.stringify(message));
    const length = Buffer.alloc(4);
    length.writeUInt32LE(body.length);
    this.#output.write(Buffer.concat([length, body]));
  }

  sendCommand(connection: number, command: object): void {
    const text = JSON.stringify(command);
    if (Buffer.byteLength(text) + ENVELOPE_BYTES <= MESSAGE_LIMIT) return this.send({ c: connection, m: command });
    for (let at = 0; at < text.length; at += CHUNK_CHARACTERS) {
      this.send({ c: connection, chunk: text.slice(at, at + CHUNK_CHARACTERS), last: at + CHUNK_CHARACTERS >= text.length });
    }
  }
}
