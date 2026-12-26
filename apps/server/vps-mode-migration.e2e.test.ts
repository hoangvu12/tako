import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { launchRestartableServer, type RestartableServer } from "./testing/restartable-server.ts";

const launch = (config: Record<string, unknown> = {}) => launchRestartableServer({ config, env: { TAKO_VPS_DOCKER: "ssh" } });
const configFile = (server: RestartableServer) => join(server.dataDir, "config.json");
const savedConfig = (server: RestartableServer) => JSON.parse(readFileSync(configFile(server), "utf8"));

describe.skipIf(process.platform === "win32")("the VPS computer mode on the first start of this version", () => {
  it("gives a fresh install with a VPS the shared default", async () => {
    const server = await launch({ vps: { sshAlias: "fresh-vps" } });
    try { expect(savedConfig(server).vps).toEqual({ sshAlias: "fresh-vps", mode: "shared" }); }
    finally { await server.close(); }
  }, 40_000);

  it("keeps an upgraded VPS whose bots had their own computers per-bot, and never overrides that choice", async () => {
    const server = await launch();
    try {
      const created = await fetch(`${server.url}/api/bots`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
      expect(created.status).toBe(201);
      expect(savedConfig(server).vps).toEqual({ mode: "shared" });
      await server.stop();

      writeFileSync(configFile(server), JSON.stringify({ ...savedConfig(server), vps: { sshAlias: "existing-vps", autoStart: false } }));
      await server.start();
      expect(savedConfig(server).vps).toEqual({ sshAlias: "existing-vps", autoStart: false, mode: "per-bot" });
      const changed = await fetch(`${server.url}/api/config`, { method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify({ vps: { mode: "shared" } }) });
      expect(changed.status).toBe(200);
      await server.stop();

      await server.start();
      expect(savedConfig(server).vps.mode).toBe("shared");
    } finally { await server.close(); }
  }, 90_000);
});
