// Ports for suites that boot real servers: probe first, so two suites at once never lose an unchecked bind.
import { createServer } from "node:http";

import { forWorker } from "./worker-port.ts";

export const isFree = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
  });

const HANDED_OUT_MS = 120_000;
const handedOut = new Map<number, number>();

/** A base of this worker where every `base + offset` is free (the harness also opens a webhook receiver one above
 * itself). A probe, not a reservation: the ports are released before they are returned. A range too narrow to share is
 * one a suite keeps to itself. */
export async function freePortBlock(offsets: number[], from = 19_600, span = 3_000, now = Date.now): Promise<number> {
  for (let attempt = 0; attempt < 40; attempt++) {
    const picked = from + Math.floor(Math.random() * span);
    const base = span < 64 ? picked : forWorker(picked);
    const ports = offsets.map((offset) => base + offset);
    if (ports.some((port) => (handedOut.get(port) ?? 0) > now())) continue;
    for (const port of ports) handedOut.set(port, now() + HANDED_OUT_MS);
    const checks = await Promise.all(ports.map(isFree));
    if (checks.every(Boolean)) return base;
  }
  throw new Error(`no free port block for offsets ${offsets.join(",")} in ${from}..${from + span}`);
}
