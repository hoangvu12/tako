import { describe, expect, it, vi } from "vite-plus/test";

import {
  discoverExistingPerBotLocalVms,
  localVmInventoryEntry,
} from "./local-vm-inventory.ts";
import {
  perBotLocalVmTarget,
  type ContainerComputerStatus,
} from "./container-computer.ts";

describe("Local VM inventory", () => {
  it("finds existing VMs whatever computers their bots may use now", async () => {
    const bots = [
      { id: "none", name: "Bot without one" },
      { id: "box", name: "Box bot", computer: "0123456789ab" },
      { id: "off", name: "Off bot", computer: "off" },
      { id: "all", name: "Free bot" },
    ];
    const existingNames = new Set([
      perBotLocalVmTarget("box").containerName,
      perBotLocalVmTarget("off").containerName,
    ]);
    const exists = vi.fn(async (_runtime, target) => existingNames.has(target.containerName));

    const found = await discoverExistingPerBotLocalVms(bots, "docker", exists);

    expect(found.map(({ bot }) => bot.id)).toEqual(["box", "off"]);
    expect(exists).toHaveBeenCalledTimes(4);
  });

  it("publishes only the safe allow-listed fields and omits missing VMs", () => {
    const status = {
      container: "running",
      managed: true,
      ready: true,
      problem: null,
      viewer_url: "http://127.0.0.1:5000/vnc.html#password=secret",
      workspace_path: "/Users/person/.tako/vm-homes/private",
      commands: { remove: "docker rm private-container" },
    } as unknown as ContainerComputerStatus;

    const entry = localVmInventoryEntry(
      { id: "bot-1", name: "Research", computer: "0123456789ab" },
      status,
      true,
    );

    expect(entry).toEqual({
      botId: "bot-1",
      name: "Research",
      destination: "cloud",
      container: "running",
      managed: true,
      ready: true,
      problem: null,
      inUse: true,
    });
    expect(JSON.stringify(entry)).not.toMatch(/secret|workspace|command|target/i);
    expect(localVmInventoryEntry(
      { id: "bot-2", name: "Missing" },
      { ...status, container: "missing" } as ContainerComputerStatus,
      false,
    )).toBeNull();
  });
});
