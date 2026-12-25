import { randomUUID } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { SharedComputers, sharedComputerId, sharedComputerOwner } from "./shared-computer.ts";
import { sharedComputerVpsTarget } from "./shared-computer-vps.ts";

const directories: string[] = [];
const fixture = () => {
  const directory = mkdtempSync(join(tmpdir(), "tako-shared-computer-"));
  directories.push(directory);
  const file = join(directory, "team-computers.json");
  const environmentId = randomUUID();
  return { file, environmentId, registry: new SharedComputers(file, environmentId) };
};
afterEach(() => { for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true }); });

describe("the workspace's one shared computer", () => {
  it("exists only once a bot is placed on it, never while bots have their own", () => {
    const { file, registry } = fixture();
    expect(registry.wouldJoin({})).toBe(true);
    expect(registry.forBot({}, false)).toBeUndefined();
    expect(registry.list()).toEqual([]);
    expect(existsSync(file)).toBe(false);
    const shared = registry.forBot({}, true)!;
    expect(registry.list()).toEqual([shared]);
    // Windows exposes synthetic POSIX mode bits; its ACLs are not represented here.
    if (process.platform !== "win32") expect(statSync(file).mode & 0o777).toBe(0o600);
  });

  it("keeps the same identity after a restart, and gives another workspace a different one", () => {
    const { file, environmentId, registry } = fixture();
    const shared = registry.forBot({ computer: "cloud" }, true)!;
    expect(shared).toEqual({ id: sharedComputerId(environmentId), name: "Shared computer" });
    const restarted = new SharedComputers(file, environmentId);
    expect(restarted.list()).toEqual([shared]);
    expect(restarted.ownedBy(sharedComputerOwner(shared.id))).toEqual(shared);
    expect(restarted.ownedBy(sharedComputerOwner(randomUUID()))).toBeUndefined();
    expect(sharedComputerId(randomUUID())).not.toBe(shared.id);
  });

  it("takes bots on Auto or the cloud computer, and leaves every other choice alone", () => {
    const { registry } = fixture();
    const shared = registry.forBot({}, true)!;
    expect(registry.forBot({ computer: "cloud" }, true)).toEqual(shared);
    for (const computer of ["off", "local", "vm", "browser"]) expect(registry.forBot({ computer }, true)).toBeUndefined();
    for (const bot of [{ vpsAlias: "private-host" }, { computer: "cloud", vpsAlias: "private-host" }]) expect(registry.forBot(bot, true)).toBeUndefined();
  });

  it("no longer knows a named team computer an older version saved", () => {
    const { file, environmentId } = fixture();
    const named = { id: randomUUID(), name: "Research desktop", section: "Research", createdAt: 1 };
    writeFileSync(file, JSON.stringify({ version: 1, environmentId, computers: [named] }));
    const registry = new SharedComputers(file, environmentId);
    expect(registry.list()).toEqual([]);
    expect(registry.ownedBy(sharedComputerOwner(named.id))).toBeUndefined();
    expect(registry.forBot({}, true)!.id).toBe(sharedComputerId(environmentId));
  });

  it.each(["{bad", "[]", JSON.stringify({ version: 2, computers: [] })])("refuses and keeps a damaged registry file: %s", contents => {
    const { file, environmentId } = fixture();
    writeFileSync(file, contents);
    const registry = new SharedComputers(file, environmentId);
    expect(() => registry.list()).toThrow(/could not be loaded/);
    expect(() => registry.forBot({}, true)).toThrow(/could not be loaded/);
    expect(readFileSync(file, "utf8")).toBe(contents);
  });

  it("refuses another workspace's registry and a symlink", () => {
    const { file, registry, environmentId } = fixture();
    registry.forBot({}, true);
    expect(() => new SharedComputers(file, randomUUID()).list()).toThrow(/another workspace/);
    const link = `${file}.link`;
    symlinkSync(file, link);
    expect(() => new SharedComputers(link, environmentId).list()).toThrow(/unsafe registry/);
  });

  it("keeps an operation on the server it started on when the settings change", () => {
    const { registry } = fixture();
    const cfg = { vps: { sshAlias: "first-vps" } };
    const target = sharedComputerVpsTarget(cfg, registry.forBot({}, true)!);
    cfg.vps.sshAlias = "next-vps";
    expect(target.config).toEqual({ vps: { sshAlias: "first-vps" } });
  });
});
