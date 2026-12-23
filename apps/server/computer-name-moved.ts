import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { writeFileAtomic } from "./atomic.ts";
import { parseJson, type JsonObject } from "./schema.ts";

const jsonObjectSchema = z.record(z.string(), z.json());

const readObject = (path: string): JsonObject => (existsSync(path) ? jsonObjectSchema.parse(parseJson(readFileSync(path, "utf8"))) : {});

/** Moves the computer name older versions kept in config.json to devices.json, unless the device was given a name there. */
export function moveComputerNameToDevices(dataDir: string): void {
  const configPath = join(dataDir, "config.json");
  const devicesPath = join(dataDir, "devices.json");
  try {
    const { computerName, ...config } = readObject(configPath);
    if (typeof computerName !== "string") return;
    const devices = readObject(devicesPath);
    const self = jsonObjectSchema.parse(devices.self ?? {});
    if (computerName.trim() && !self.name) {
      writeFileAtomic(devicesPath, `${JSON.stringify({ ...devices, self: { ...self, name: computerName.trim() } }, null, 2)}\n`);
    }
    writeFileAtomic(configPath, JSON.stringify(config, null, 2), { mode: 0o600 });
  } catch (error) {
    console.error(`[config] could not move the computer's name to devices.json: ${error instanceof Error ? error.message : String(error)}`);
  }
}
