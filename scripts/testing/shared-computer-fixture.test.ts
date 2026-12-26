import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer, type VerificationServer } from "../control-tako.ts";
import { fixtureApi } from "./preview-fixture.ts";
import { createTeamVpsFixture } from "./team-vps-fixture.ts";
import { sharedComputerOwner } from "../../apps/server/shared-computer.ts";
import { vpsContainerName } from "../../apps/server/vps-computer.ts";

it("launches the isolated fake engine without a remote computer account", async () => {
  const fixture = await launchVerificationServer({});
  try {
    const config = JSON.parse(readFileSync(join(fixture.info.dataDir, "config.json"), "utf8"));
    expect(config).not.toHaveProperty("box");
    expect(config.instances).not.toHaveProperty("computer");
    const response = await fetch(`${fixture.info.url}/api/computers/vps`);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ configured: false, instances: [] });
  } finally { await fixture.close(); }
  expect(existsSync(fixture.info.dataDir)).toBe(false);
}, 30_000);

it.skipIf(process.platform === "win32")("uses the owned Docker fixture for one shared VPS desktop with no external provider", async () => {
  const vps = await createTeamVpsFixture({ frames: true });
  let fixture: VerificationServer | undefined;
  try {
    fixture = await launchVerificationServer({}, undefined, vps.localVm);
    const api = fixtureApi(fixture.info.url);
    // per-bot screens (on by default) report ready only once a turn has a screen; this checks the shared desktop itself
    await api("PUT", "/api/config", { vps: { sshAlias: "fixture-vps", mode: "shared", independentScreens: false } });
    const first = (await api("POST", "/api/bots", { name: "First bot" })).bot;
    const second = (await api("POST", "/api/bots", { name: "Second bot" })).bot;
    const outsider = (await api("POST", "/api/bots", { name: "Other work" })).bot;
    await api("PATCH", `/api/bots/${outsider.id}`, { vpsAlias: "own-vps" });
    const status = await api("GET", `/api/bots/${first.id}/computer`);
    const container = vpsContainerName(sharedComputerOwner(status.sharedComputer.id));
    expect(status).toMatchObject({ backend: "vps", sshAlias: "fixture-vps", container_name: container, ready: true });
    expect(await api("GET", `/api/bots/${second.id}/computer`)).toMatchObject({ sharedComputer: status.sharedComputer, container_name: container });
    expect((await api("GET", `/api/bots/${outsider.id}/computer`)).sharedComputer).toBeUndefined();
    const inventory = await api("GET", "/api/computers/vps");
    expect(inventory.available).toBe(true);
    expect(inventory.instances.map((entry: { ownerBotId: string }) => entry.ownerBotId)).toContain(sharedComputerOwner(status.sharedComputer.id));
    const screenshot = await api("POST", `/api/bots/${first.id}/computer/screenshot`, {});
    expect(screenshot.format).toBe("png");
    expect(screenshot.png).toMatch(/^iVBOR/);
    const config = JSON.parse(readFileSync(join(fixture.info.dataDir, "config.json"), "utf8"));
    expect(config).not.toHaveProperty("box");
    expect(readFileSync(vps.calls, "utf8")).toContain(container);
  } finally {
    await fixture?.close();
    await vps.close();
  }
  expect(existsSync(fixture!.info.dataDir)).toBe(false);
}, 30_000);
