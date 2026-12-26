// One renewal at a time per login, across every process of this install (the desktop's server, a cloud's server, each
// bot's CLI). Claude Code and Codex rotate a refresh token on every renewal, so two processes that renew the same login
// together leave the loser holding a retired token, which the provider answers with invalid_grant or "refresh token was
// already used". Whoever spawns an engine process while its login is due for renewal first takes this lock, and holds it
// until the renewal is saved (or the process is gone, or the limit passed); the next one then finds a fresh login.
//
// Security invariant: only fingerprints of tokens are compared here, never returned, logged or kept.
import { createHash } from "node:crypto";
import { closeSync, mkdirSync, openSync, readFileSync, rmSync, statSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { processAlive } from "../browser-processes.ts";

const RENEWAL_LOCK_STALE_MS = 60_000;
const RENEWAL_WAIT_MS = 45_000;
const RENEWAL_HOLD_MS = 20_000;
const POLL_MS = 200;

const poll = () => new Promise<void>((resolve) => { setTimeout(resolve, POLL_MS).unref(); });

/** What a login file says about its renewal. `version` changes when the tokens do. */
export interface RenewalSource {
  /** The login's file; the lock is named after it, so every process on this install agrees on it. */
  key: string;
  due(now: number): boolean;
  version(): string | null;
}

export interface RenewalClock {
  /** Where lock files live. */
  lockDir?: string;
  waitMs?: number;
}

export interface RenewalHold {
  /** Keeps the lock until the renewal `child` may be making is saved, then releases it. */
  track(child: { exitCode: number | null; signalCode: NodeJS.Signals | null }): void;
  release(): void;
}

const NONE: RenewalHold = { track() {}, release() {} };

export const fingerprint = (text: string): string => createHash("sha256").update(text).digest("hex");

const lockPath = (key: string, dir: string) => join(dir, `${createHash("sha256").update(key).digest("hex").slice(0, 24)}.lock`);

function stale(path: string): boolean {
  try {
    const owner = Number(readFileSync(path, "utf8").split(" ")[0]);
    if (Number.isInteger(owner) && owner > 0 && !processAlive(owner)) return true;
    return Date.now() - statSync(path).mtimeMs > RENEWAL_LOCK_STALE_MS;
  } catch {
    return false;
  }
}

function tryTake(path: string): boolean {
  try {
    const fd = openSync(path, "wx", 0o600);
    try { writeSync(fd, `${process.pid} ${Date.now()}`); } finally { closeSync(fd); }
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false;
    throw error;
  }
}

function removeStale(path: string): boolean {
  const turnToRemove = `${path}.removing`;
  if (!tryTake(turnToRemove)) {
    if (stale(turnToRemove)) rmSync(turnToRemove, { force: true });
    return false;
  }
  try {
    if (!stale(path)) return false;
    rmSync(path, { force: true });
    return true;
  } finally {
    rmSync(turnToRemove, { force: true });
  }
}

/** Resolves at once when the login is not due. Otherwise waits for the lock (never longer than `waitMs`: a turn is not
 * held back for good) and gives it up again, with nothing to track, when the renewal landed while it waited. */
export async function enterRenewal(source: RenewalSource | null, clock: RenewalClock = {}): Promise<RenewalHold> {
  if (!source || !source.due(Date.now())) return NONE;
  const dir = clock.lockDir ?? join(tmpdir(), "tako-login-renewal");
  const path = lockPath(source.key, dir);
  try { mkdirSync(dir, { recursive: true, mode: 0o700 }); } catch { return NONE; }
  const end = Date.now() + (clock.waitMs ?? RENEWAL_WAIT_MS);
  let held = false;
  try {
    while (!(held = tryTake(path))) {
      if (stale(path) && removeStale(path)) continue;
      if (Date.now() >= end) return NONE;
      await poll();
      if (!source.due(Date.now())) return NONE;
    }
  } catch {
    return NONE;
  }
  const release = () => {
    if (!held) return;
    held = false;
    try { rmSync(path, { force: true }); } catch {}
  };
  if (!source.due(Date.now())) { release(); return NONE; }
  const before = source.version();
  let tracking = false;
  return {
    release,
    track(child) {
      if (tracking) return;
      tracking = true;
      const limit = Date.now() + RENEWAL_HOLD_MS;
      void (async () => {
        try {
          while (held && Date.now() < limit && child.exitCode === null && child.signalCode === null) {
            await poll();
            try { if (source.version() !== before || !source.due(Date.now())) break; } catch { break; }
          }
        } finally { release(); }
      })();
    },
  };
}
