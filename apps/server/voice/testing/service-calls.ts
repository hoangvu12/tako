import { AsyncLocalStorage } from "node:async_hooks";
import { aroundEach, vi, type ExpectStatic } from "vite-plus/test";

import type { VoiceServiceId } from "../../../../packages/shared/voice-services.ts";
import { CallResults } from "../call-results.ts";
import type { VoiceConfig } from "../config.ts";
import { CALL_LOOK_UPS } from "../look-ups/look-ups.ts";
import type { CallService, OpenCall, SayUpdate, ServiceEvent } from "../contract.ts";
import { agentInUse, createElevenLabsAgents, type AgentInUse } from "../elevenlabs-agents.ts";
import { ELEVENLABS_LANGUAGES, FLUX_LANGUAGES, GEMINI_LANGUAGES, XAI_LANGUAGES } from "../languages.ts";
import { createCallServices } from "../registry.ts";
import { STAND_IN_KEYS, type Message, type StandIn } from "../stand-in/call.ts";
import { startDeepgramStandIn } from "../stand-in/deepgram.ts";
import { startElevenLabsStandIn } from "../stand-in/elevenlabs.ts";
import { startGeminiStandIn } from "../stand-in/gemini.ts";
import { startMixedStandIn } from "../stand-in/mixed.ts";
import { startOpenAiStandIn } from "../stand-in/openai.ts";
import { startXaiStandIn } from "../stand-in/xai.ts";
import type { TypedInChat } from "../typed-in-chat.ts";

const OFFER = "v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\ns=-\r\nt=0 0\r\nm=application 9 UDP/DTLS/SCTP webrtc-datachannel\r\na=mid:0\r\na=setup:actpass\r\n";
export const typed = (text: string): TypedInChat => ({ text, pictures: [] });
export const pause = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const SPOKEN = new Set<ServiceEvent["type"]>(["person-words", "voice-words"]);

export const timesIn = (saidAloud: readonly string[], text: string): number => saidAloud.join(" ").split(text).length - 1;

const CALLS_AT_ONCE = 20;
vi.setConfig({ maxConcurrency: CALLS_AT_ONCE });

const runningTest = new AsyncLocalStorage<{ expect: ExpectStatic; stops: Array<() => Promise<unknown> | void> }>();
aroundEach(async (runTest, { expect }) => {
  const stops: Array<() => Promise<unknown> | void> = [];
  await runningTest.run({ expect, stops }, runTest);
  for (const stop of stops.reverse()) await stop();
});

export const using = async <One extends StandIn>(starting: Promise<One>): Promise<One> => {
  const standIn = await starting;
  runningTest.getStore()!.stops.push(() => standIn.stop());
  return standIn;
};
export const serviceAt = (id: VoiceServiceId, standIn: StandIn, agent: AgentInUse | null = null, trace?: string, toolsMade: (agentId: string, toolIds: readonly string[]) => Promise<unknown> = async () => {}): CallService =>
  createCallServices({ elevenLabsAgent: () => agent, elevenLabsToolsMade: toolsMade, env: { ...standIn.env, ...(trace ? { TAKO_VOICE_TRACE: trace } : {}) } }).find((one) => one.id === id)!;

export async function elevenLabsWithItsAgent() {
  const standIn = await using(startElevenLabsStandIn());
  let made: VoiceConfig = {};
  const agents = createElevenLabsAgents({
    apiUrl: standIn.env.TAKO_ELEVENLABS_CALLS_API!, key: () => STAND_IN_KEYS.good, saved: () => made,
    save: async (patch) => { made = patch; },
  });
  await agents.use({ whose: "tako" });
  return { standIn, service: serviceAt("elevenlabs", standIn, agentInUse(made), undefined, async (agentId, toolIds) => { made = { ...made, elevenLabsTako: { agentId, toolIds: [...toolIds] } }; }), agents };
}

export type CallWay = VoiceServiceId | "separate parts";

export const kits: Record<CallWay, () => Promise<{ standIn: StandIn; service: CallService }>> = {
  deepgram: async () => { const standIn = await using(startDeepgramStandIn()); return { standIn, service: serviceAt("deepgram", standIn) }; },
  gemini: async () => { const standIn = await using(startGeminiStandIn()); return { standIn, service: serviceAt("gemini", standIn) }; },
  elevenlabs: elevenLabsWithItsAgent,
  openai: async () => { const standIn = await using(startOpenAiStandIn()); return { standIn, service: serviceAt("openai", standIn) }; },
  xai: async () => { const standIn = await using(startXaiStandIn()); return { standIn, service: serviceAt("xai", standIn) }; },
  "separate parts": async () => startMixedStandIn(),
};

export const LANGUAGE_SENT: Record<VoiceServiceId, { published: readonly string[]; refused: readonly string[]; in(received: Message): string | undefined }> = {
  deepgram: { published: FLUX_LANGUAGES, refused: ["ar-EG", "ar-SA", "ar-AE", "th"], in: ({ agent }) => agent.listen.provider.model === "flux-general-en" ? "en" : agent.listen.provider.language_hints?.[0] },
  gemini: { published: GEMINI_LANGUAGES, refused: [], in: ({ setup }) => setup.generationConfig.speechConfig.languageCode },
  elevenlabs: { published: ELEVENLABS_LANGUAGES, refused: [], in: ({ conversation_config_override: { agent } }) => agent.language },
  openai: { published: [], refused: [], in: () => undefined },
  xai: { published: XAI_LANGUAGES, refused: [], in: ({ session }) => session.audio.input.transcription.language_hint },
};

export const CHATTER: Record<CallWay, Message> = {
  deepgram: { type: "LatencyReport" },
  gemini: { usageMetadata: { totalTokenCount: 1 } },
  elevenlabs: { type: "vad_score", vad_score_event: { vad_score: 0.02 } },
  openai: { type: "session.usage.updated" },
  xai: { type: "ping" },
  "separate parts": {},
};

export const asked = (service: CallService, more: Partial<OpenCall> = {}): OpenCall => ({
  key: STAND_IN_KEYS.good, voice: "", speed: service.speeds({ language: "auto", voice: "" }).kind === "words" ? "normal" : 1, language: "auto", likely: [],
  instructions: "You are Ada.", lookUps: CALL_LOOK_UPS, history: [{ who: "person", text: "Check the release notes" }, { who: "bot", text: "Done: two fixes." }],
  picks: {}, pause: "normal", words: [],
  ...(service.sound === "direct" ? { offer: OFFER } : {}), ...more,
});

export async function call<Call extends StandIn["calls"][number]>({ standIn, service }: { standIn: StandIn<Call>; service: CallService }, more: Partial<OpenCall> = {}) {
  const { expect, stops } = runningTest.getStore()!;
  const events: ServiceEvent[] = [];
  let follows: (event: ServiceEvent) => void = () => {};
  const opening = standIn.nextCall();
  const line = await service.open(asked(service, more), (event) => {
    events.push(event);
    follows(event);
  }, AbortSignal.timeout(20_000));
  stops.push(() => line.close());
  const remote = await opening;
  const of = <T extends ServiceEvent["type"]>(type: T) => events.filter((event): event is Extract<ServiceEvent, { type: T }> => event.type === type);
  const sees = <T>(look: () => T, timeout = 15_000) => expect.poll(look, { timeout, interval: 20 });
  const asksAgainLikeTheCall = (...given: Array<SayUpdate & { resultId: string }>) => {
    const results = new CallResults();
    for (const { resultId: id, full } of given) results.add({ id, text: full, full, gist: full, at: 0, isInChat: true });
    follows = (event) => {
      if (event.type === "told") results.told(event.resultIds, event.turnId);
      if (event.type === "untold") for (const { id } of results.toAskAgain(event)) line.say({ ...given.find(({ resultId }) => resultId === id)!, when: "at-a-pause", again: true });
    };
  };
  const toldAsSaid = () => of("told").flatMap(({ turnId, resultIds }) => resultIds.map((id) => [id, of("voice-words").findLast((words) => words.turnId === turnId)?.text] as const));
  const talk = () => events.flatMap((event) => SPOKEN.has(event.type) && "final" in event && event.final ? [`${event.type === "person-words" ? "person" : "voice"}: ${event.text}`] : []);
  return { line, remote, events, of, sees, talk, asksAgainLikeTheCall, toldAsSaid };
}
