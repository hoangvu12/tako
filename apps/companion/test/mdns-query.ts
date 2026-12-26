import { createSocket } from "node:dgram";

import { encodeName } from "../src/mdns.ts";

export function query(name: string, type: number, opts: { id?: number; unicast?: boolean } = {}): Buffer {
  const header = Buffer.alloc(12);
  header.writeUInt16BE(opts.id ?? 0, 0);
  header.writeUInt16BE(0, 2); // QR=0, a question
  header.writeUInt16BE(1, 4);
  const suffix = Buffer.alloc(4);
  suffix.writeUInt16BE(type, 0);
  suffix.writeUInt16BE(opts.unicast ? 0x8001 : 1, 2);
  return Buffer.concat([header, encodeName(name), suffix]);
}

/** Over unicast, so the reply comes back to this socket. */
export const askResponder = (port: number, packet: Buffer, waitMs = 5_000) =>
  new Promise<Buffer>((resolve, reject) => {
    const socket = createSocket("udp4");
    const timer = setTimeout(() => {
      socket.close();
      reject(new Error("no response from the responder"));
    }, waitMs);
    socket.on("message", (buf) => {
      clearTimeout(timer);
      socket.close();
      resolve(buf);
    });
    socket.on("error", (err) => {
      clearTimeout(timer);
      reject(err);
    });
    socket.bind(0, "127.0.0.1", () => socket.send(packet, port, "127.0.0.1"));
  });
