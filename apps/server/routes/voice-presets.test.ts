import { afterAll, afterEach, beforeAll, describe, expect, it } from "vite-plus/test";

import type { KeptValue } from "../../../packages/shared/kept-values.ts";
import type { ChangedPreset, PresetParts, VoiceParts, VoicePresets, WirePreset } from "../../../packages/shared/voice-presets.ts";
import { CLAUDE_THAT_USES_A_CALLS_FUNCTIONS } from "../testing/claude-on-calls.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "../testing/linked-servers.ts";
import { STAND_IN_KEYS } from "../voice/stand-in/call.ts";
import { startDeepgramStandIn } from "../voice/stand-in/deepgram.ts";

const MIX: PresetParts = { hears: { from: "deepgram", model: "nova-3-medical" }, thinks: { by: "tako" }, speaks: { from: "elevenlabs" } };
const DEEPGRAM_WITH = (model: string): PresetParts => ({ hears: { from: "deepgram" }, thinks: { by: "service", service: "deepgram", model }, speaks: { from: "deepgram" } });
const ON_THIS_COMPUTER: PresetParts = { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: "local" } };
const PICKED = "gpt-6-luna", ANOTHER = "gpt-5.5";

describe.skipIf(process.platform === "win32")("voice presets on the server", () => {
  let service: Awaited<ReturnType<typeof startDeepgramStandIn>>, linked: LinkedServers, here: LinkedServer, there: LinkedServer;

  const ask = async <Body = { error: string }>(method: string, path: string, body?: unknown, server = here) => {
    const answer = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    return { status: answer.status, body: await answer.json() as Body };
  };
  const presets = async (server = here) => (await ask<VoicePresets>("GET", "voice/presets", undefined, server)).body;
  const save = async (name: string, parts: PresetParts) => {
    const saved = await ask<WirePreset>("POST", "voice/presets", { name, parts });
    expect(saved.status, JSON.stringify(saved.body)).toBe(201);
    return saved.body;
  };
  const use = (id: string | null) => ask<VoicePresets>("PUT", "voice/presets/in-use", { id });
  const savedVoice = async () => (await ask<{ voice: { callService: string | null; models: object } }>("GET", "config")).body.voice;

  beforeAll(async () => {
    service = await startDeepgramStandIn();
    linked = await launchLinkedServers(["Studio PC", "Workshop PC"], { env: { ...service.env, TAKO_DEEPGRAM_API_KEY: STAND_IN_KEYS.good, TAKO_NO_TEST_BOTS: "1", ...CLAUDE_THAT_USES_A_CALLS_FUNCTIONS } });
    [here, there] = linked.servers as [LinkedServer, LinkedServer];
    await ask("PUT", "home", { home: here.id });
  }, 120_000);
  afterAll(async () => {
    await linked?.close();
    await service?.stop();
  }, 60_000);

  afterEach(async () => {
    for (const { id } of (await presets()).own) await ask("DELETE", `voice/presets/${id}`);
    await ask("PATCH", "voice/settings", { models: { deepgram: { answering: null } } });
    await use("deepgram");
  });

  const openCall = async () => {
    const { bot } = (await ask<{ bot: { id: string } }>("POST", "bots", {})).body, opening = service.nextCall();
    const started = await ask<{ call: { callId: string; service: string } }>("POST", "voice/call/start", { botId: bot.id, client: "desktop" });
    expect(started, JSON.stringify(started.body)).toMatchObject({ status: 201, body: { call: { service: "deepgram" } } });
    const { agent } = (await opening).settings!;
    await ask("POST", "voice/call/end", { callId: started.body.call.callId });
    return { hears: agent.listen.provider.model as string, thinks: agent.think.provider.model as string, speaks: agent.speak.provider.model as string };
  };
  const changeOnTheOldPage = (patch: object) => ask("PATCH", "voice/settings", patch);
  const builtInDeepgram = async () => (await presets()).builtIn.find(({ id }) => id === "deepgram")!;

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
