import { spawn, type ChildProcess } from "node:child_process";
import { closeSync, existsSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it } from "vite-plus/test";
import { launchVerificationServer, verificationServerEnvironment } from "../../scripts/control-tako.ts";
import { waitForExit } from "./testing/cleanup.ts";

it("blocks a turn when an offline engine returns without support for its saved variant", async () => {
  const fixture = await launchVerificationServer();
  const { dataDir, url, logPath } = fixture.info;
  let restarted: ChildProcess | undefined;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${url}${path}`, {
      method, headers: { "content-type": "application/json", origin: url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }), signal: AbortSignal.timeout(5_000),
    });
    return { status: response.status, body: await response.json() as any };
  };
  try {
    const created = await api("POST", "/api/bots", { name: "Returning engine fixture" });
    expect(created.status).toBe(201);
    const bot = created.body.bot;
    const selection = { instanceId: "returning-fixture", model: "claude-sonnet-5", variant: "low" };
    // Saving a choice while its engine is unavailable is supported: this is the offline-to-online transition under test.
    expect((await api("PATCH", `/api/bots/${bot.id}`, { modelSelection: selection })).status).toBe(200);
    await waitForExit(fixture.child, { signal: "SIGTERM" });
    const configPath = join(dataDir, "config.json");
    const config = JSON.parse(readFileSync(configPath, "utf8"));
    config.instances[selection.instanceId] = {
      driver: "claudeAgent", displayName: "Returned fixture engine",
      config: { cli: fileURLToPath(new URL("./testing/fake-claude-cli.ts", import.meta.url)) },
    };
    writeFileSync(configPath, JSON.stringify(config));
    const env = verificationServerEnvironment(process.env, dataDir, Number(new URL(url).port));
    const log = openSync(logPath, "a", 0o600);
    restarted = spawn(process.execPath, ["--experimental-strip-types", fileURLToPath(new URL("./index.ts", import.meta.url))], {
      cwd: fileURLToPath(new URL("../..", import.meta.url)), env, stdio: ["ignore", log, log],
    });
    closeSync(log);
    await expect.poll(async () => {
      try { return (await api("GET", "/api/bots")).status; } catch { return 0; }
    }, { timeout: 20_000 }).toBe(200);
    const instances = (await api("GET", "/api/instances")).body.instances;
    const returning = instances.find((entry: any) => entry.instanceId === selection.instanceId);
    expect(returning.capabilities.modelVariants).toBe(false);
    const current = (await api("GET", "/api/bots")).body.bots.find((entry: any) => entry.id === bot.id);
    expect(current.modelSelection).toEqual(selection);
    expect(existsSync(fixture.fixtureDumpPath)).toBe(false);
    const direct = await api("POST", `/api/bots/${bot.id}/messages`, { text: "Direct guard fixture", threadId: current.threadId });
    expect(direct.status).toBe(409);
    expect(direct.body.error).toContain("saved model variant cannot be applied");
    expect(existsSync(fixture.fixtureDumpPath), "The rejected turn may not reach the fake provider prompt").toBe(false);
  } finally {
    await waitForExit(restarted, { signal: "SIGTERM" });
    await fixture.close();
    console.info(JSON.stringify({ logPath, fixtureRemoved: !existsSync(dataDir) }));
  }
}, 45_000);
