import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

import { moveComputerNameToDevices } from "./computer-name-moved.ts";

function saved(config: unknown, devices?: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), "computer-name-"));
  writeFileSync(join(dir, "config.json"), JSON.stringify(config));
  if (devices) writeFileSync(join(dir, "devices.json"), JSON.stringify(devices));
  return dir;
}
const read = (dir: string, file: string) => JSON.parse(readFileSync(join(dir, file), "utf8"));

describe("the computer name saved by an older version", () => {
  it("becomes the device's name and keeps the rest of both files", () => {
    const dir = saved({ computerName: " Studio ", language: "de" }, { self: { tailscaleName: "studio-pc", alwaysOn: true }, peers: { p: { name: "Laptop", alwaysOn: false } } });
    moveComputerNameToDevices(dir);
    expect(read(dir, "devices.json")).toEqual({ self: { name: "Studio", tailscaleName: "studio-pc", alwaysOn: true }, peers: { p: { name: "Laptop", alwaysOn: false } } });
    expect(read(dir, "config.json")).toEqual({ language: "de" });
  });

  it("becomes the device's name when no device was ever saved", () => {
    const dir = saved({ computerName: "Studio" });
    moveComputerNameToDevices(dir);
    expect(read(dir, "devices.json").self.name).toBe("Studio");
  });

  it("never replaces a name the device was given", () => {
    const dir = saved({ computerName: "Studio" }, { self: { name: "Desk" }, peers: {} });
    moveComputerNameToDevices(dir);
    expect(read(dir, "devices.json").self.name).toBe("Desk");
  });
});
