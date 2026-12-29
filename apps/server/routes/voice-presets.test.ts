import { describe, expect, it } from "vite-plus/test";

import type { ChangedPreset, PresetParts, VoiceParts, WirePreset } from "../../../packages/shared/voice-presets.ts";
import { ANOTHER, ask, builtInDeepgram, changeOnTheOldPage, DEEPGRAM_WITH, MIX, ON_THIS_COMPUTER, openCall, PICKED, presets, save, savedVoice, there, use, voicePresetServers } from "../testing/voice-presets-rig.ts";

describe.skipIf(process.platform === "win32")("voice presets on the server", () => {
  voicePresetServers();

  it("lists the six ready-made ones, marks the service calls already use, and says what each part can come from", async () => {
    const { inUse, builtIn, own } = await presets();
    expect(builtIn.map(({ id }) => id)).toEqual(["gemini", "xai", "openai", "elevenlabs", "deepgram", "computer"]);
    expect({ inUse, own }).toEqual({ inUse: "deepgram", own: [] });
    expect(builtIn.find(({ id }) => id === "gemini")!.needs).toEqual([{ kind: "key", service: "gemini" }]);
    expect(builtIn.find(({ id }) => id === "elevenlabs")!.models).toEqual({ hears: "Scribe v3 Live", thinks: "GLM 5.2", speaks: "Eleven v4 Turbo" });
    const { body } = await ask<VoiceParts>("GET", "voice/parts");
    expect(body.hears.map(({ from }) => from)).toEqual(expect.arrayContaining(["deepgram", "groq", "own-server"]));
    expect(body.speaks.map(({ from }) => from)).toEqual(expect.arrayContaining(["elevenlabs", "deepgram", "openai", "gemini", "xai"]));
  });

  it("saves a mix, renames it, and moves calls from another service to the built-in Deepgram, with the models it names", async () => {
    const { id } = await save("  Mine  ", MIX);
    expect((await presets()).own).toMatchObject([{ id, name: "Mine", parts: MIX, runs: "in-tako", models: { hears: "nova-3-medical" }, needs: [{ kind: "key", service: "elevenlabs" }] }]);
    expect((await ask<WirePreset>("PATCH", `voice/presets/${id}`, { name: "Daily calls" })).body).toMatchObject({ id, name: "Daily calls", parts: MIX });
    expect((await use("gemini")).body.inUse).toBe("gemini");
    expect((await use("deepgram")).body.inUse).toBe("deepgram");
    expect(await builtInDeepgram()).toMatchObject({ runs: "on-the-service", needs: [], models: { hears: "Flux", thinks: "Claude Haiku 5.5", speaks: "Flux" } });
    expect(await openCall()).toEqual({ hears: expect.stringMatching(/^flux-/), thinks: "claude-haiku-5-5", speaks: expect.stringMatching(/^flux-/) });
    expect((await presets()).inUse).toBe("deepgram");
  }, 40_000);

  it("chooses live voices, ElevenLabs and the voice on this computer as well", async () => {
    for (const [id, callService] of [["xai", "xai"], ["elevenlabs", "elevenlabs"], ["computer", "local"], ["deepgram", "deepgram"]] as const) {
      expect((await use(id)).body.inUse).toBe(id);
      expect((await savedVoice()).callService).toBe(callService);
    }
  });

  it("refuses parts that can't work, an empty name, and the computer's voice in an own preset for calls, and changes nothing", async () => {
    const before = await presets();
    const inDeepgram = DEEPGRAM_WITH(PICKED) as Extract<PresetParts, { hears: unknown }>, mix = MIX as typeof inDeepgram;
    const refused: [PresetParts, string][] = [
      [{ ...inDeepgram, speaks: { from: "elevenlabs" } }, "a"], [{ ...inDeepgram, hears: { from: "deepgram", model: "nova-3-medical" } }, "a"],
      [{ ...mix, speaks: { from: "nobody" } } as unknown as PresetParts, "a"], [{ ...mix, hears: { from: "nobody" } } as unknown as PresetParts, "a"], [{ ...mix, speaks: { from: "deepgram", model: "no-such-model" } }, "a"], [{ ...mix, hears: { from: "groq", model: "no-such-model" } }, "a"], [MIX, "   "],
    ];
    for (const [parts, name] of refused) expect((await ask("POST", "voice/presets", { name, parts })).status, JSON.stringify(parts)).toBe(400);
    expect((await ask("POST", "voice/presets", { name: "a", parts: { live: "deepgram" } })).status).toBe(400);
    for (const [method, path] of [["PATCH", "voice/presets/nobody"], ["DELETE", "voice/presets/deepgram"]] as const) expect((await ask(method, path, { name: "b" })).status).toBe(404);
    expect((await use("nobody")).status).toBe(404);
    expect(await presets()).toEqual(before);
  });

  it("takes calls with a preset of the person's own that speaks on this computer, and says what it still has to download", async () => {
    const { id } = await save("Mix", ON_THIS_COMPUTER);
    expect(await use(id)).toMatchObject({ status: 200, body: { inUse: id } });
    const mine = (await presets()).own.find((one) => one.id === id)!;
    expect(mine.needs.every((need) => need.kind === "download")).toBe(true);
    expect(mine.needs.length).toBeGreaterThan(0);
  });

  it("holds calls by a mix once it is chosen, and lets the preset in use become one", async () => {
    const { id } = await save("Mix", MIX);
    expect((await use(id)).body).toMatchObject({ inUse: id });
    const { id: other } = await save("Other", DEEPGRAM_WITH(PICKED));
    expect((await use(other)).body.inUse).toBe(other);
    expect((await ask<WirePreset>("PATCH", `voice/presets/${other}`, { parts: MIX })).body).toMatchObject({ id: other, runs: "in-tako", parts: MIX });
    expect((await ask<WirePreset>("PATCH", `voice/presets/${other}`, { parts: { hears: { from: "groq" } } })).body).toMatchObject({ parts: { ...MIX, hears: { from: "groq" } } });
    expect((await ask("PATCH", `voice/presets/${other}`, { parts: {} })).status).toBe(400);
    expect((await presets()).inUse).toBe(other);
    for (const gone of [id, other]) await ask("DELETE", `voice/presets/${gone}`);
    await use("deepgram");
  });

  it("changes one part alone, keeps the change of another part made at the same moment, and answers with the whole preset", async () => {
    const { id } = await save("Mine", MIX), change = (parts: object) => ask<ChangedPreset>("PATCH", `voice/presets/${id}`, { parts });
    const answers = await Promise.all([change({ hears: { from: "groq" } }), change({ speaks: { from: "deepgram" } }), ask<ChangedPreset>("PATCH", `voice/presets/${id}`, { name: "Daily" })]);
    expect(answers.map(({ status }) => status)).toEqual([200, 200, 200]);
    const both = { hears: { from: "groq" }, thinks: { by: "tako" }, speaks: { from: "deepgram" } };
    expect((await presets()).own).toMatchObject([{ id, name: "Daily", parts: both }]);
    expect((await change({ thinks: { by: "tako" } })).body).toMatchObject({ id, name: "Daily", parts: both, runs: "in-tako" });
    for (const nothing of [{}, { hears: null }, { live: "gemini", hears: { from: "groq" } }]) expect((await change(nothing)).status).toBe(400);
  });

  it("lets the person's own model think once a picked model can't be in Deepgram's own call, and says what thought before", async () => {
    const { id } = await save("Mine", DEEPGRAM_WITH(PICKED));
    const { status, body } = await ask<ChangedPreset>("PATCH", `voice/presets/${id}`, { parts: { hears: { from: "deepgram", model: "nova-3-medical" } } });
    expect({ status, body }).toMatchObject({ status: 200, body: { runs: "in-tako", parts: { thinks: { by: "tako" }, speaks: { from: "deepgram" } }, thinksWas: { service: "deepgram", model: PICKED } } });
    expect((await presets()).own[0]).not.toHaveProperty("thinksWas");
  });

  it("says which models keep Deepgram thinking, and offers Deepgram's own models only where a save takes them", async () => {
    const { id } = await save("Mine", DEEPGRAM_WITH(PICKED)), own = async () => (await presets()).own[0]!;
    expect(await own()).toMatchObject({ thinksFrom: "deepgram", thinksStaysWith: { hears: [], speaks: ["flux"] } });
    await ask("PATCH", `voice/presets/${id}`, { parts: { hears: { from: "deepgram", model: "nova-3-medical" } } });
    expect(await own()).not.toHaveProperty("thinksFrom");
    expect((await ask("PATCH", `voice/presets/${id}`, { parts: { thinks: { by: "service", service: "deepgram" } } })).status).toBe(400);
  });

  it("says which account answers a pick saved on another computer, and why nothing answers one that can't work", async () => {
    const { id, thinksUnpicked } = await save("Mine", MIX), { engine, model } = thinksUnpicked!;
    const thinkWith = async (pick: object) => (await ask<ChangedPreset>("PATCH", `voice/presets/${id}`, { parts: { thinks: { by: "tako", pick } } })).body;
    const elsewhere = { instanceId: "another-computers-account", engine, model, effort: "high" };
    expect(await thinkWith(elsewhere)).toMatchObject({ parts: { thinks: { pick: elsewhere } }, thinksPickHere: { ...elsewhere, instanceId: thinksUnpicked!.instanceId } });
    expect((await thinkWith({ ...elsewhere, model: "no-such-model" })).needs).toContainEqual({ kind: "engine", why: "model-gone" });
    expect((await thinkWith({ ...elsewhere, instanceId: "nobody", engine: "piAgent" })).needs).toContainEqual({ kind: "engine", why: "ai-not-ready" });
  });

  it("keeps what the person picked for Deepgram when its built-in preset is chosen, and shows it", async () => {
    await changeOnTheOldPage({ models: { deepgram: { answering: PICKED } } });
    await use("gemini");
    await use("deepgram");
    await ask("GET", "voice/services/deepgram/models/answering");
    expect(await builtInDeepgram()).toMatchObject({ parts: { thinks: { model: PICKED } }, models: { thinks: "GPT-6 Luna" } });
    expect((await openCall()).thinks).toBe(PICKED);
  }, 40_000);

  it("holds calls by the person's own preset, whatever the old page changes, until another service is chosen there", async () => {
    const { id } = await save("Quick answers", DEEPGRAM_WITH(PICKED));
    await use(id);
    await changeOnTheOldPage({ models: { deepgram: { answering: ANOTHER } } });
    expect((await presets()).inUse).toBe(id);
    expect((await openCall()).thinks).toBe(PICKED);
    expect((await builtInDeepgram()).parts).toMatchObject({ thinks: { model: ANOTHER } });
    await changeOnTheOldPage({ callService: "gemini" });
    expect(await presets()).toMatchObject({ inUse: "gemini", own: [{ id, parts: DEEPGRAM_WITH(PICKED) }] });
  }, 40_000);

  it("stops using a built-in or an own preset without deleting it, also on the other computer, and calls then have none", async () => {
    const { id } = await save("Paused", DEEPGRAM_WITH(PICKED));
    const { bot } = (await ask<{ bot: { id: string } }>("POST", "bots", {})).body;
    for (const one of ["deepgram", id]) {
      expect((await use(one)).body.inUse).toBe(one);
      expect(await use(null)).toMatchObject({ status: 200, body: { inUse: null, own: [{ id }] } });
      await expect.poll(async () => (await presets(there)).inUse, { timeout: 20_000 }).toBeNull();
      expect(await ask("POST", "voice/call/start", { botId: bot.id, client: "desktop" })).toMatchObject({ status: 409, body: { trouble: "nothing-set-up" } });
    }
    expect((await use("deepgram")).body.inUse).toBe("deepgram");
  }, 60_000);
});
