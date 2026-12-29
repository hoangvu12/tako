import { afterAll, afterEach, beforeAll, expect } from "vite-plus/test";

import type { PresetParts, VoicePresets, WirePreset } from "../../../packages/shared/voice-presets.ts";
import { STAND_IN_KEYS } from "../voice/stand-in/call.ts";
import { startDeepgramStandIn } from "../voice/stand-in/deepgram.ts";
import { CLAUDE_THAT_USES_A_CALLS_FUNCTIONS } from "./claude-on-calls.ts";
import { launchLinkedServers, type LinkedServer, type LinkedServers } from "./linked-servers.ts";

export const MIX: PresetParts = { hears: { from: "deepgram", model: "nova-3-medical" }, thinks: { by: "tako" }, speaks: { from: "elevenlabs" } };
export const DEEPGRAM_WITH = (model: string): PresetParts => ({ hears: { from: "deepgram" }, thinks: { by: "service", service: "deepgram", model }, speaks: { from: "deepgram" } });
export const ON_THIS_COMPUTER: PresetParts = { hears: { from: "local" }, thinks: { by: "tako" }, speaks: { from: "local" } };
export const PICKED = "gpt-6-luna", ANOTHER = "gpt-5.5";

let service: Awaited<ReturnType<typeof startDeepgramStandIn>>, linked: LinkedServers;
export let here: LinkedServer, there: LinkedServer;

export const ask = async <Body = { error: string }>(method: string, path: string, body?: unknown, server = here) => {
  const answer = await fetch(`${server.url}/api/${path}`, { method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: answer.status, body: await answer.json() as Body };
};
export const presets = async (server = here) => (await ask<VoicePresets>("GET", "voice/presets", undefined, server)).body;
export const save = async (name: string, parts: PresetParts) => {
  const saved = await ask<WirePreset>("POST", "voice/presets", { name, parts });
  expect(saved.status, JSON.stringify(saved.body)).toBe(201);
  return saved.body;
};
export const use = (id: string | null) => ask<VoicePresets>("PUT", "voice/presets/in-use", { id });
export const savedVoice = async () => (await ask<{ voice: { callService: string | null; models: object } }>("GET", "config")).body.voice;

export const openCall = async () => {
  const { bot } = (await ask<{ bot: { id: string } }>("POST", "bots", {})).body, opening = service.nextCall();
  const started = await ask<{ call: { callId: string; service: string } }>("POST", "voice/call/start", { botId: bot.id, client: "desktop" });
  expect(started, JSON.stringify(started.body)).toMatchObject({ status: 201, body: { call: { service: "deepgram" } } });
  const { agent } = (await opening).settings!;
  await ask("POST", "voice/call/end", { callId: started.body.call.callId });
  return { hears: agent.listen.provider.model as string, thinks: agent.think.provider.model as string, speaks: agent.speak.provider.model as string };
};
export const changeOnTheOldPage = (patch: object) => ask("PATCH", "voice/settings", patch);
export const builtInDeepgram = async () => (await presets()).builtIn.find(({ id }) => id === "deepgram")!;

export const voicePresetServers = (): void => {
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
};
