// BotWirePrivateKeys enforces the projection at compile time, but a `...rest` spread carrying a private key out does not
// fail typecheck, so this pins it at runtime against the real server with the private field live on the stored record.
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";

import { launchRestartableServer, type RestartableServer } from "./testing/restartable-server.ts";

describe("bot wire privacy against the real server", () => {
  let server: RestartableServer;

  const api = async (method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> => {
    const response = await fetch(server.url + path, {
      method, headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json().catch(() => ({})) };
  };

  beforeAll(async () => { server = await launchRestartableServer(); }, 40_000);
  afterAll(() => server?.close());

  it("never serializes a private field the record carries", async () => {
    const created = await api("POST", "/api/bots", { name: "Wire Privacy Bot" });
    expect(created.status, JSON.stringify(created.body)).toBe(201);
    const botId = created.body.bot.id as string;
    await server.stop();

    const packageBase = { name: { r: "package name", w: "written name" } };
    const bots = JSON.parse(readFileSync(join(server.dataDir, "bots.json"), "utf8")) as any[];
    bots.find((bot) => bot.id === botId)!.packageBase = packageBase;
    writeFileSync(join(server.dataDir, "bots.json"), JSON.stringify(bots, null, 2));

    await server.start();
    const listed = await api("GET", "/api/bots?messages=0");
    expect(listed.status, JSON.stringify(listed.body)).toBe(200);
    expect(listed.body.bots.some((bot: any) => bot.id === botId)).toBe(true);
    expect(JSON.stringify(listed.body)).not.toContain("packageBase");
    await server.stop();

    const stored = (JSON.parse(readFileSync(join(server.dataDir, "bots.json"), "utf8")) as any[]).find((bot) => bot.id === botId)!;
    expect(stored.packageBase).toEqual(packageBase);
  });
});
