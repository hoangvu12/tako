import { AsyncLocalStorage } from "node:async_hooks";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, rmdirSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";

import { DATA_DIR } from "./config.ts";
import type { ProviderInstance } from "./contracts.ts";

export const SCRATCH_IDLE_MS = 7 * 24 * 60 * 60_000;
const ID = /^[A-Za-z0-9_-]{1,128}$/;
const TEMP_NAMES = ["TMPDIR", "TEMP", "TMP"];
const turnScratch = new AsyncLocalStorage<string>();

export function scratchRoot(dataDir: string = DATA_DIR, temp: string = tmpdir()): string {
  return join(temp, "takodachi-scratch", createHash("sha256").update(resolve(dataDir)).digest("hex").slice(0, 8));
}

/** Security: on Linux the system temp folder is shared by every local account, so a folder someone else made (or a link
 * they planted) would hand them the bots' files or aim the sweep at their target. */
function ownRoot(root: string): boolean {
  try {
    mkdirSync(root, { recursive: true, mode: 0o700 });
    return [dirname(root), root].every((dir) => {
      const stat = lstatSync(dir);
      return stat.isDirectory() && (process.getuid === undefined || stat.uid === process.getuid());
    });
  } catch {
    return false;
  }
}

export function touchScratchFolder(botId: string, threadId: string, root: string = scratchRoot()): string | null {
  if (!ID.test(botId) || !ID.test(threadId) || !ownRoot(root)) return null;
  try {
    const dir = join(root, botId, threadId);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const now = new Date();
    utimesSync(dir, now, now);
    return dir;
  } catch {
    return null;
  }
}

function driverChoseTemp(env: Record<string, string | undefined>, tempKeys: readonly string[], dir: string): boolean {
  return tempKeys.some((key) => env[key] !== undefined && env[key] !== dir && env[key] !== process.env[key]);
}

export function scratchEnv<T extends Record<string, string | undefined>>(env: T): T {
  const dir = turnScratch.getStore();
  if (!dir) return env;
  // Windows reads these names in any case, so other spellings go.
  const tempKeys = Object.keys(env).filter((key) => TEMP_NAMES.includes(key.toUpperCase()));
  if (driverChoseTemp(env, tempKeys, dir)) return env;
  const out: Record<string, string | undefined> = { ...env };
  for (const key of tempKeys) delete out[key];
  for (const name of TEMP_NAMES) out[name] = dir;
  return out as T;
}

export function turnScratchFolder(): string | undefined {
  return turnScratch.getStore();
}

export function outsideScratch<T>(start: () => T): T {
  return turnScratch.exit(start);
}

export function withScratchFolders(instance: ProviderInstance, root: string = scratchRoot()): ProviderInstance {
  const adapter = instance.adapter;
  (instance as { adapter: ProviderInstance["adapter"] }).adapter = {
    ...adapter,
    sendTurn: (input) => {
      const dir = input.botId ? touchScratchFolder(input.botId, input.threadId, root) : null;
      return dir ? turnScratch.run(dir, () => adapter.sendTurn(input)) : adapter.sendTurn(input);
    },
  };
  return instance;
}

export interface ScratchSweep {
  root?: string;
  now?: number;
  conversationExists(botId: string, threadId: string): boolean;
}

export function sweepScratchFolders({ root = scratchRoot(), now = Date.now(), conversationExists }: ScratchSweep): string[] {
  const removed: string[] = [];
  if (!ownRoot(root)) return removed;
  const folders = (dir: string) => {
    try { return readdirSync(dir, { withFileTypes: true }).filter((entry) => entry.isDirectory() && ID.test(entry.name)).map((entry) => entry.name); } catch { return []; }
  };
  for (const botId of folders(root)) {
    const botDir = join(root, botId);
    for (const threadId of folders(botDir)) {
      const dir = join(botDir, threadId);
      try {
        if (conversationExists(botId, threadId) && now - lstatSync(dir).mtimeMs < SCRATCH_IDLE_MS) continue;
        rmSync(dir, { recursive: true, force: true });
        removed.push(dir);
      } catch {}
    }
    try { rmdirSync(botDir); } catch {}
  }
  return removed;
}
