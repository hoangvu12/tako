import { afterAll, afterEach, beforeAll } from "vite-plus/test";

import type { LinkedServer } from "./linked-servers.ts";
import { launchScriptedBots, type ScriptedBots } from "./scripted-bots.ts";

export let bots: ScriptedBots;
export let here: LinkedServer;
export let there: LinkedServer;

export const start = (title: string, message: string, device?: string) => ({ tool: "start_thread", arguments: { title, message, ...(device ? { device } : {}) } });
export function botsOnTwoDevices(): void {
  beforeAll(async () => {
    bots = await launchScriptedBots(["desktop-d", "server-a"], { wires: true });
    [here, there] = bots.servers as [LinkedServer, LinkedServer];
  }, 120_000);

  afterEach(() => { for (const wire of bots.wires) wire.letEverythingThrough(); });

  afterAll(async () => { await bots?.close(); }, 60_000);
}
