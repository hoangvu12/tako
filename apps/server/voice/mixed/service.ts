import type { Hears, KeyedService, Mix, Speaks, ThinksPick } from "../../../../packages/shared/voice-presets.ts";
import { MOONSHINE, PEEL } from "../../local-voice/shelf.ts";
import type { ProviderInstance, TextGenerationUsage } from "../../contracts.ts";
import type { SelectableInstance } from "../../default-model-selection.ts";
import type { ChosenService } from "../call-deps.ts";
import { CallRefused, type CallService } from "../contract.ts";
import type { DictationService } from "../dictation/contract.ts";
import { baseLanguage, heardOnThisComputer } from "../languages.ts";
import { modelUsedHere, type VoiceHere } from "../presets/models-here.ts";
import { needsToHearAndSpeak, type PartsHere } from "../presets/needs.ts";
import { traceSince } from "../service-socket.ts";
import { SPOKEN_RATE, type SpeakingService } from "../speaking/contract.ts";
import { speedsOf } from "../speaking/sound.ts";
import { pickedModel } from "../thinking/call-tools.ts";
import type { Thinker } from "../thinking/contract.ts";
import type { Thinkers } from "../thinking/thinkers.ts";
import { takoThinksWith, whatThinkingNeeds, whoThinks } from "../thinking/who-thinks.ts";
import { openMixedCall } from "./mixed-call.ts";

interface MixDeps extends Pick<PartsHere, "isSetUp"> {
  bundle(botId: string): VoiceHere;
  dictation: readonly DictationService[];
  speaking: readonly SpeakingService[];
  key(id: Hears["from"] | Speaks["from"]): string;
  keyIsAway(id: KeyedService): boolean;
  language(botId: string): string;
  computer(): string;
  engines(): Promise<readonly SelectableInstance[]>;
  modelWithoutPick(engines: readonly SelectableInstance[]): Promise<{ instanceId: string; model: string }>;
  thinkers: Pick<Thinkers, "on">;
  usageOf(botId: string): (engine: Pick<ProviderInstance, "instanceId" | "driverKind">) => (usage: TextGenerationUsage) => void;
  trace?(line: string): void;
}

export function createMixedCalls(deps: MixDeps): (botId: string, mix: Mix) => ChosenService {
  let latest: { made: string; service: CallService } | undefined;

  const thinkerFor = (botId: string, pick: ThinksPick | undefined): Thinker => ({
    async open(input, signal) {
      const usageWith = deps.usageOf(botId), engines = await deps.engines();
      const tako = await takoThinksWith(engines, deps.modelWithoutPick), { model, by } = whoThinks(pick, tako);
      if (!by) throw new CallRefused("service", "no AI is ready to think", { need: whatThinkingNeeds(pick, tako) });
      return deps.thinkers.on(by, pickedModel(by, model, pick), usageWith(by)).open(input, signal);
    },
  });

  function serviceFor(botId: string, { hears, thinks, speaks }: Mix, hearing: DictationService, speaking: SpeakingService, id: CallService["id"]): CallService {
    const thinker = thinkerFor(botId, thinks.by === "tako" ? thinks.pick : undefined), voiceList = speaking.voiceList(speaks.model);
    return {
      ...(id === "local" ? { id, voiceList } : { id, voiceList }), takesPicksInCall: true, sound: "relay", saysResults: "own-words", outputRate: SPOKEN_RATE, tellsSilence: true, models: {},
      acts: () => ({ pause: true, words: hearing.takesVocabulary(hears.model) }),
      languages: () => "auto",
      speeds: () => speedsOf(speaking, speaks.model, deps.key(speaks.from)),
      voices: (key, signal) => speaking.voices(key, signal, speaks.model),
      checkKey: (key, signal) => speaking.checkKey(key, signal),
      open: ({ key, ...call }, on, signal) => openMixedCall({
        hears: { service: hearing.asSetNow?.() ?? hearing, key: deps.key(hears.from), ...(hears.model ? { model: hears.model } : {}) },
        thinks: thinker,
        speaks: { service: speaking, key, ...(speaks.model ? { model: speaks.model } : {}) },
        log: traceSince(deps.trace),
      }, call, on, signal),
    };
  }

  function withModelsHere({ hears, thinks, speaks }: Mix, here: VoiceHere): Mix {
    const hearsWith = hears.from === "local" ? modelUsedHere("hear", hears.model, here)?.id : undefined, speaksWith = speaks.from === "local" ? modelUsedHere("speak", speaks.model, here)?.id : undefined;
    return { hears: hearsWith ? { ...hears, model: hearsWith } : hears, thinks, speaks: speaksWith ? { ...speaks, model: speaksWith } : speaks };
  }

  return (botId, saved) => {
    const here = deps.bundle(botId), mix = withModelsHere(saved, here), { hears, speaks } = mix, language = deps.language(botId);
    const hearsEnglishOnly = hears.from === "local" && (hears.model === MOONSHINE.id || hears.model === PEEL.id);
    const speaksIt = speaks.from !== "local" || language === "auto" || modelUsedHere("speak", speaks.model, here)?.languages.includes(baseLanguage(language));
    if (!speaksIt || (hearsEnglishOnly && !heardOnThisComputer(language))) return { trouble: "service", language };
    const [need] = needsToHearAndSpeak(mix, { isSetUp: deps.isSetUp, bundle: () => here });
    if (need) return { trouble: need.kind === "key" && deps.keyIsAway(need.service) ? "key-away" : "nothing-set-up", need, ...(need.kind === "key" ? {} : { device: deps.computer() }) };
    const from = deps.dictation.find(({ id }) => id === hears.from), hearing = from?.withModel?.(hears.model) ?? from, speaking = deps.speaking.find(({ id }) => id === speaks.from);
    if (!hearing || !speaking) return { trouble: "service" };
    const made = JSON.stringify([botId, mix]);
    if (latest?.made !== made) latest = { made, service: serviceFor(botId, mix, hearing, speaking, speaks.from) };
    return { service: latest.service, key: deps.key(speaks.from) };
  };
}
