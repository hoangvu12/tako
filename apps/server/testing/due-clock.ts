import { existsSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const marker = (dataDir: string) => join(dataDir, "look-every-second");
let secondsSinceLook = 0;

export function isTimeToLook(): boolean {
  secondsSinceLook += 1;
  if (secondsSinceLook < 60 && !existsSync(marker(process.env.TAKO_DATA_DIR!))) return false;
  secondsSinceLook = 0;
  return true;
}

export const lookEverySecond = (dataDir: string) => writeFileSync(marker(dataDir), "");
export const lookEveryMinute = (dataDir: string) => rmSync(marker(dataDir), { force: true });
