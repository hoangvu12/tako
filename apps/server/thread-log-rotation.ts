import { createReadStream, createWriteStream, renameSync, rmSync, statSync } from "node:fs";
import { stat } from "node:fs/promises";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { EVENTS_DIR, NATIVE_DIR } from "./config.ts";

const QUIET_MS = 60 * 60 * 1000;

export interface TrimmableThread {
  threadId: string;
  busy: () => boolean;
}

export async function trimThreadLogs(threads: Iterable<TrimmableThread>, maxBytes: number): Promise<number> {
  let trimmed = 0;
  for (const thread of threads) {
    for (const dir of [EVENTS_DIR, NATIVE_DIR]) {
      const file = join(dir, `${thread.threadId}.ndjson`);
      try {
        if (await trimToNewest(file, maxBytes, thread.busy)) trimmed++;
      } catch (error) {
        console.warn(`[retention] could not trim ${file}: ${(error as Error).message}`);
      }
    }
  }
  return trimmed;
}

async function trimToNewest(file: string, maxBytes: number, busy: () => boolean): Promise<boolean> {
  const before = await stat(file).catch(() => null);
  if (!before || before.size <= maxBytes || Date.now() - before.mtimeMs < QUIET_MS || busy()) return false;
  const keepBytes = Math.floor(maxBytes / 2);
  const start = await nextLineStart(file, before.size - keepBytes);
  if (start >= before.size) return false;
  const staging = `${file}.trim`;
  try {
    // ext4 (auto_da_alloc) writes a new file's unflushed data inside the rename() that puts it over an old one, blocking this thread.
    await pipeline(createReadStream(file, { start, end: before.size - 1 }), createWriteStream(staging, { mode: 0o600, flush: true }));
    const changed = statSync(file, { throwIfNoEntry: false })?.size !== before.size;
    if (changed || busy()) return false;
    renameSync(staging, file);
    return true;
  } finally {
    rmSync(staging, { force: true });
  }
}

async function nextLineStart(file: string, from: number): Promise<number> {
  let position = from;
  for await (const chunk of createReadStream(file, { start: from }) as AsyncIterable<Buffer>) {
    const newline = chunk.indexOf(0x0a);
    if (newline !== -1) return position + newline + 1;
    position += chunk.length;
  }
  return position;
}
