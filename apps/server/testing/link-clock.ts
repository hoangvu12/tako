import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { writeFileAtomic } from "../atomic.ts";

const minutesIn = (file: string) => (existsSync(file) ? Number(readFileSync(file, "utf8")) : 0);
const setBy = (dataDir: string) => join(dataDir, "link-clock");
const readBack = (dataDir: string) => join(dataDir, "link-clock-read");

export function minutesAhead(dataDir: string): number {
  const minutes = minutesIn(setBy(dataDir));
  writeFileAtomic(readBack(dataDir), String(minutes));
  return minutes;
}

export async function letLinkTimePass({ dataDir }: { dataDir: string }, minutes: number, minutesPerRead = 4): Promise<void> {
  const until = minutesIn(setBy(dataDir)) + minutes;
  while (minutesIn(setBy(dataDir)) < until) {
    const next = Math.min(minutesIn(setBy(dataDir)) + minutesPerRead, until);
    writeFileAtomic(setBy(dataDir), String(next));
    for (const deadline = Date.now() + 15_000; minutesIn(readBack(dataDir)) !== next;) {
      if (Date.now() > deadline) throw new Error(`the link in ${dataDir} does not read its clock`);
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
  }
}
