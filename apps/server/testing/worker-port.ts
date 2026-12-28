// CI runs test files side by side on vitest's workers. A port's low bits name the worker that may use it: two workers
// never pick the same port, whatever range each asks for. Two slots each, because a harness also listens one above its
// own port. Outside a worker a port stays as it was picked.
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, rmSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";

const SLOTS = 32;
const CLAIMS = join(tmpdir(), `tako-test-ports-${userInfo().username}`);
const CLAIM_PERIOD_MS = 60_000;

export function forWorker(port: number, poolId: string | undefined = process.env.VITEST_POOL_ID): number {
  const id = Number(poolId);
  if (!Number.isSafeInteger(id) || id < 1) return port;
  return port - (port % SLOTS) + ((id - 1) % (SLOTS / 2)) * 2;
}

function claimPort(port: number): boolean {
  const period = Math.floor(Date.now() / CLAIM_PERIOD_MS);
  const claim = join(CLAIMS, `${port}-${period}`);
  try { closeSync(openSync(claim, "wx")); }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
  if (!existsSync(join(CLAIMS, `${port}-${period - 1}`))) return true;
  rmSync(claim, { force: true });
  return false;
}

export function claimPorts(ports: readonly number[]): boolean {
  mkdirSync(CLAIMS, { recursive: true });
  const lastPeriod = Math.floor(Date.now() / CLAIM_PERIOD_MS) - 1;
  for (const claim of readdirSync(CLAIMS)) if (Number(claim.split("-")[1]) < lastPeriod) rmSync(join(CLAIMS, claim), { force: true });
  return ports.every(claimPort);
}

/** A random port of this worker, for a suite that has no time to probe. Linux gives 32768 and up to outgoing connections. */
export function workerPort(): number {
  for (let attempt = 0; attempt < 500; attempt++) {
    const port = forWorker(22_600 + Math.floor(Math.random() * 10_000));
    if (claimPorts([port, port + 1])) return port;
  }
  throw new Error("every port of this test worker was taken in the last two minutes");
}
