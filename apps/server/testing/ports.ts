// Ports for suites that boot real servers: probe first, so two suites at once never lose an unchecked bind.
import { createServer } from "node:http";

import { claimPorts, forWorker } from "./worker-port.ts";

export const isFree = (port: number): Promise<boolean> =>
  new Promise((resolve) => {
    const probe = createServer();
    probe.once("error", () => resolve(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
  });

/** A base of this worker where every `base + offset` is free (the harness also opens a webhook receiver one above
 * itself). The ports are released before they are returned. A range too narrow to share is
 * one a suite keeps to itself. */
export async function freePortBlock(offsets: number[], from = 19_600, span = 3_000): Promise<number> {
  for (let attempt = 0; attempt < 40; attempt++) {
    const picked = from + Math.floor(Math.random() * span);
    const base = span < 64 ? picked : forWorker(picked);
    const ports = offsets.map((offset) => base + offset);
    if (!claimPorts(ports)) continue;
    const checks = await Promise.all(ports.map(isFree));
    if (checks.every(Boolean)) return base;
  }
  throw new Error(`no free port block for offsets ${offsets.join(",")} in ${from}..${from + span}`);
}
