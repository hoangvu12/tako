import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";
import { TeamComputers, teamComputerOwner } from "./team-computers.ts";
import { teamComputerVpsTarget } from "./team-computer-vps.ts";
import { TurnResources } from "./turn-resources.ts";
import { vpsContainerName } from "./vps-computer.ts";

const directories: string[] = [];
afterEach(() => { for (const directory of directories.splice(0)) rmSync(directory, { recursive: true, force: true }); });
const fixture = () => {
  const directory = mkdtempSync(join(tmpdir(), "tako-team-vps-"));
  directories.push(directory);
  const registry = new TeamComputers(join(directory, "team-computers.json"), randomUUID());
  const computer = registry.create("Research desktop");
  registry.assign(computer.id, "Research");
  return { registry, computer };
};

describe("shared VPS computer routing", () => {
  it("uses one workspace-owned container and turn lock for members with different personal VPS aliases", () => {
    const { registry, computer } = fixture();
    const cfg = { vps: { sshAlias: "workspace-vps" } };
    const members = [
      { section: "Research", cloudBackend: "vps", vpsAlias: "member-one-vps" },
      { section: "Research", vpsAlias: "member-two-vps" },
    ];
    const targets = members.map((bot) => teamComputerVpsTarget(cfg, registry.forBot(bot)!));
    expect(targets[0]).toEqual(targets[1]);
    expect(targets[0]).toEqual({ ownerId: teamComputerOwner(computer.id), config: cfg, containerName: vpsContainerName(teamComputerOwner(computer.id)), resource: `computer:vps:workspace-vps:${teamComputerOwner(computer.id)}` });
    const locks = new TurnResources();
    const first = { threadId: "first", generation: "one" }, second = { threadId: "second", generation: "two" };
    expect(locks.claim(targets[0]!.resource, first)).toBe(true);
    expect(locks.claim(targets[1]!.resource, second)).toBe(false);
    locks.release(first);
    expect(locks.claim(targets[1]!.resource, second)).toBe(true);
  });
  it("keeps an operation on its snapshotted workspace alias when config reloads", () => {
    const { computer } = fixture();
    const cfg = { vps: { sshAlias: "first-vps" } };
    const target = teamComputerVpsTarget(cfg, computer);
    cfg.vps.sshAlias = "next-vps";
    expect(target.config.vps?.sshAlias).toBe("first-vps");
    expect(target.resource).toContain(":first-vps:");
  });
});
