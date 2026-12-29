import { describe, expect, it } from "vite-plus/test";

import type { KeptValue } from "../../../packages/shared/kept-values.ts";
import type { LinkedServer } from "../testing/linked-servers.ts";
import { ask, here, MIX, presets, save, there, voicePresetServers } from "../testing/voice-presets-rig.ts";

describe.skipIf(process.platform === "win32")("voice presets on the server", () => {
  voicePresetServers();

  it.each([["the other computer", false], ["this computer", true]])("uses the later edit when both changed one preset while apart, and offers the earlier one back: later on %s", async (_name, laterHere) => {
    const [first, last] = laterHere ? [there, here] : [here, there];
    const { id } = await save("Shared", MIX);
    const nameOn = async (server: LinkedServer) => (await presets(server)).own.find((one) => one.id === id)?.name;
    await expect.poll(() => nameOn(there), { timeout: 20_000 }).toBe("Shared");
    await last.stop();
    expect((await ask("PATCH", `voice/presets/${id}`, { name: "Earlier" }, first)).status).toBe(200);
    await first.stop();
    await last.start();
    expect((await ask("PATCH", `voice/presets/${id}`, { name: "Later" }, last)).status).toBe(200);
    await first.start();
    const earlier = async (server: LinkedServer) => (await ask<{ kept: KeptValue[] }>("GET", "kept-values", undefined, server)).body.kept.filter(({ name }) => name === `voice.preset.${id}`);
    for (const server of [here, there]) {
      await expect.poll(() => nameOn(server), { timeout: 40_000 }).toBe("Later");
      await expect.poll(() => earlier(server), { timeout: 40_000 }).toMatchObject([{ value: { id, name: "Earlier", parts: MIX } }]);
    }
    await ask("POST", `kept-values/${(await earlier(here))[0]!.id}/use`);
    for (const server of [here, there]) await expect.poll(() => nameOn(server), { timeout: 40_000 }).toBe("Earlier");
  }, 120_000);
});
