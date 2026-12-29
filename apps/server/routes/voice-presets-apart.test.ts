import { describe, expect, it } from "vite-plus/test";

import type { VoicePresets, WirePreset } from "../../../packages/shared/voice-presets.ts";
import { ANOTHER, ask, DEEPGRAM_WITH, here, MIX, ON_THIS_COMPUTER, openCall, PICKED, presets, save, savedVoice, there, use, voicePresetServers } from "../testing/voice-presets-rig.ts";

describe.skipIf(process.platform === "win32")("voice presets on the server", () => {
  voicePresetServers();

  it("keeps the preset in use over a restart and on the other computer, and leaves none in use once it is deleted", async () => {
    const { id } = await save("Quick answers", DEEPGRAM_WITH(PICKED));
    expect((await use(id)).body.inUse).toBe(id);
    const seenThere = async () => { const { inUse, own } = await presets(there); return { inUse, names: own.map(({ name }) => name) }; };
    await expect.poll(seenThere, { timeout: 20_000 }).toEqual({ inUse: id, names: ["Quick answers"] });
    expect((await ask<WirePreset>("PATCH", `voice/presets/${id}`, { parts: ON_THIS_COMPUTER })).body).toMatchObject({ id, parts: ON_THIS_COMPUTER });
    expect((await presets()).inUse).toBe(id);
    expect((await ask("PATCH", `voice/presets/${id}`, { parts: DEEPGRAM_WITH(ANOTHER) })).status).toBe(200);

    await here.stop();
    await here.start();
    expect(await presets()).toMatchObject({ inUse: id, own: [{ id, name: "Quick answers", parts: DEEPGRAM_WITH(ANOTHER) }] });
    expect((await openCall()).thinks).toBe(ANOTHER);

    expect((await ask<VoicePresets>("DELETE", `voice/presets/${id}`)).body).toMatchObject({ inUse: null, own: [] });
    expect((await savedVoice()).callService).toBeNull();
    await expect.poll(seenThere, { timeout: 20_000 }).toEqual({ inUse: null, names: [] });
    expect(await use("deepgram")).toMatchObject({ status: 200, body: { inUse: "deepgram" } });
  }, 90_000);

  it("has none in use, and starts no call, when one computer deleted the preset that the other chose while apart", async () => {
    const { id } = await save("Shared", DEEPGRAM_WITH(PICKED)), { bot } = (await ask<{ bot: { id: string } }>("POST", "bots", {})).body;
    await expect.poll(async () => (await presets(there)).own.length, { timeout: 20_000 }).toBe(1);
    await there.stop();
    expect((await ask("DELETE", `voice/presets/${id}`)).status).toBe(200);
    await here.stop();
    await there.start();
    expect((await ask<VoicePresets>("PUT", "voice/presets/in-use", { id }, there)).body.inUse).toBe(id);
    await here.start();
    for (const server of [here, there]) await expect.poll(async () => { const { inUse, own } = await presets(server); return { inUse, own }; }, { timeout: 40_000 }).toEqual({ inUse: null, own: [] });
    expect(await ask("POST", "voice/call/start", { botId: bot.id, client: "desktop" })).toMatchObject({ status: 409, body: { trouble: "nothing-set-up" } });
  }, 120_000);

  it("keeps the presets saved on both computers while one of them was off", async () => {
    await there.stop();
    await save("From here", MIX);
    await here.stop();
    await there.start();
    expect((await ask("POST", "voice/presets", { name: "From there", parts: MIX }, there)).status).toBe(201);
    await here.start();
    for (const server of [here, there]) await expect.poll(async () => (await presets(server)).own.map(({ name }) => name).sort(), { timeout: 40_000 }).toEqual(["From here", "From there"]);
  }, 120_000);
});
