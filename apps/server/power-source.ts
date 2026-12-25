// Whether this machine runs on battery, so background work that starts other programs can wait for mains power. Unknown
// (Windows, a server with no battery, a check that failed) reads as mains.
import { execFile } from "node:child_process";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/** macOS `pmset -g ps` (13 to 15): its first line names the source, "Now drawing from 'Battery Power'". */
export function batteryFromPmset(output: string): boolean {
  return /drawing from 'Battery Power'/.test(output.split("\n")[0] ?? "");
}

/** Linux: on battery when a mains supply exists and is offline. */
export function batteryFromSysfs(root = "/sys/class/power_supply"): boolean {
  try {
    const supplies = readdirSync(root);
    const mains = supplies.filter((name) => readFileSync(join(root, name, "type"), "utf8").trim() === "Mains");
    return mains.length > 0 && mains.every((name) => readFileSync(join(root, name, "online"), "utf8").trim() === "0");
  } catch {
    return false;
  }
}

export async function onBatteryPower(platform: NodeJS.Platform = process.platform, pmset = "/usr/bin/pmset"): Promise<boolean> {
  if (platform === "linux") return batteryFromSysfs();
  if (platform !== "darwin") return false;
  return new Promise((resolve) => {
    execFile(pmset, ["-g", "ps"], { timeout: 5_000 }, (error, stdout) => resolve(!error && batteryFromPmset(String(stdout))));
  });
}
