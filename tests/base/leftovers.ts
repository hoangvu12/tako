import { mkdirSync, utimesSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const YESTERDAY = Date.now() / 1000 - 24 * 60 * 60, PROFILE = "agent-browser-profiles/shop/Default";

export const CAN_GO = "Tako can fetch or make this again", HAS_TO_STAY = "nobody can make this again";

export function leavesLeftovers(dataDir: string): void {
  const writes = (name: string, words: string) => {
    const file = join(dataDir, name);
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, words);
    return file;
  };
  for (const name of ["cache/preview", ".cache/program", `${PROFILE}/Cache/page`, `${PROFILE}/Code Cache/script`]) writes(name, CAN_GO);
  utimesSync(writes("tmp/upload-of-yesterday", CAN_GO), YESTERDAY, YESTERDAY);
  for (const name of ["tmp/upload-of-now", `${PROFILE}/Cookies`, `${PROFILE}/Local Storage/shop`]) writes(name, HAS_TO_STAY);
}
