import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";

import { BUILT_IN_PRESET_IDS, type BuiltInPresetId, type ChangedPreset, type Hears, type KeyedService, type Mix, type NoThinking, type OwnPreset, type PartsChange, type PresetNeed, type PresetParts, type Speaks, type Thinks, type ThinksOffer, type ThinksPick, type VoiceParts, type VoicePresets, type WirePreset } from "../../../../packages/shared/voice-presets.ts";
import { VOICE_COMPANIES, type Voice, type VoiceServiceId } from "../../../../packages/shared/voice-services.ts";
import type { VoiceListId, VoicesInUse } from "../../../../packages/shared/wire.ts";
import type { AppConfig } from "../../config.ts";
import type { ModelGroup } from "../../local-voice/models.ts";
import type { SelectableInstance } from "../../default-model-selection.ts";
import { engineFailureKind } from "../../drivers/engine-errors.ts";
import { LONGEST_PRESET_NAME, NO_PRESET, type VoiceConfig } from "../config.ts";
import type { KeyedCallService, ModelShelf } from "../contract.ts";
import { troubleIn, type Shelves } from "../models.ts";
import { callMixOf, callPresetOf, callsHear, dictationHearsOf, isSetUp, lacksAgent, ownAgent, serviceKey, speaksOnCalls } from "../settings.ts";
import { canSaySample } from "../samples/samples.ts";
import type { SpeakingService } from "../speaking/contract.ts";
import { SPEAKING } from "../speaking/registry.ts";
import { pickedModel } from "../thinking/call-tools.ts";
import { thinksOnCalls } from "../thinking/on-calls.ts";
import type { Thinkers } from "../thinking/thinkers.ts";
import { labelOn, takoThinksWith, whoThinks, whyNothingThinks, type TakoThinks } from "../thinking/who-thinks.ts";
import { BUILT_IN_PARTS, callPicksOf, IN_ITS_OWN_CALL, serviceHolding, serviceThinkingIn } from "./built-in.ts";
import { keysMissing, needsToHearAndSpeak } from "./needs.ts";
import { idOnComputer, modelOnComputer, modelUsedHere, type VoiceHere } from "./models-here.ts";
import { hearingShelf, voiceParts, type Offering } from "./offers.ts";

const VOICES_ANSWER_MS = 10_000;

export interface PresetChange { name?: string; parts?: PartsChange }

export function freeName(name: string, taken: readonly string[]): string {
  let free = name;
  for (let count = 2; taken.includes(free); count += 1) free = `${name.slice(0, LONGEST_PRESET_NAME - ` ${count}`.length).trimEnd()} ${count}`;
  return free;
}

type ServiceThinks = Extract<Thinks, { by: "service" }>;

const refusal = (status: 400 | 404 | 409, message: string) => Object.assign(new Error(message), { status });

function partsAfter(before: PresetParts, change: PartsChange): { parts: PresetParts; thinksWas?: ServiceThinks } {
  if ("live" in change) return { parts: change };
  const { hears, thinks, speaks } = { ...("live" in before ? {} : before), ...change };
  if (!hears || !thinks || !speaks) throw refusal(400, "A live voice is replaced as a whole: send what hears, thinks and speaks together.");
  const parts = { hears, thinks, speaks };
  const leavesTheService = thinks.by === "service" && !serviceHolding(parts) && !("live" in before) && isDeepStrictEqual(thinks, before.thinks);
  return leavesTheService ? { parts: { ...parts, thinks: { by: "tako" } }, thinksWas: thinks } : { parts };
}

export interface VoicePresetDeps extends Shelves {
  services: readonly KeyedCallService[];
  speaking: readonly SpeakingService[];
  config(): AppConfig;
  save(patch: VoiceConfig): Promise<unknown>;
  bundle(): VoiceHere;
  ownVoices(speaks: VoiceListId): Promise<Omit<NonNullable<VoicesInUse["own"]>, "model"> | undefined>;
  engines(): Promise<readonly SelectableInstance[]>;
  modelWithoutPick(engines: readonly SelectableInstance[]): Promise<{ instanceId: string; model: string }>;
  thinkers: Pick<Thinkers, "passedOn" | "usedNoFunctions" | "tryOut">;
}

async function voicesRead(hasKey: boolean, read: (signal: AbortSignal) => Promise<readonly Voice[]>): Promise<Pick<VoicesInUse, "voices" | "trouble">> {
  if (!hasKey) return { voices: [], trouble: "key" };
  try { return { voices: await read(AbortSignal.timeout(VOICES_ANSWER_MS)) }; }
  catch (error) { return { voices: [], trouble: troubleIn(error) }; }
}

function thinkingInTako(pick: ThinksPick | undefined, tako: TakoThinks): string | undefined {
  const { model, by } = whoThinks(pick, tako);
  return ((by && labelOn(by, model)) ?? tako.engines.map((engine) => labelOn(engine, model)).find(Boolean) ?? model) || undefined;
}

const picksThinker = (parts: PresetParts): boolean => !("live" in parts) && parts.thinks.by === "tako" && parts.thinks.pick !== undefined;

function thinksPickHere(parts: PresetParts, tako: TakoThinks): ThinksPick | undefined {
  const pick = "live" in parts || parts.thinks.by !== "tako" ? undefined : parts.thinks.pick, by = pick && whoThinks(pick, tako).by;
  return by && { ...pick, instanceId: by.instanceId };
}

function thinksUnpicked(parts: PresetParts, { engines, withoutPick }: TakoThinks): ThinksPick | undefined {
  if ("live" in parts || parts.thinks.by !== "tako" || parts.thinks.pick) return undefined;
  const ai = engines.find(({ instanceId }) => instanceId === withoutPick.instanceId);
  return ai && { ...withoutPick, engine: ai.driverKind };
}

export function createVoicePresets(deps: VoicePresetDeps) {
  const own = (): readonly OwnPreset[] => deps.config().voice?.presets ?? [];
  const isBuiltIn = (id: string): id is BuiltInPresetId => BUILT_IN_PRESET_IDS.some((one) => one === id);
  const ownNamed = (id: string): OwnPreset => {
    const found = own().find((one) => one.id === id);
    if (!found) throw refusal(404, "There is no such saved preset.");
    return found;
  };

  const agentDecides = (service: VoiceServiceId) => ownAgent(deps.config(), service);
  const inUse = () => callPresetOf(deps.config(), deps.services.map(({ id }) => id));

  function mixInUse(): Mix | undefined {
    const id = inUse(), parts = id && isBuiltIn(id) ? BUILT_IN_PARTS[id] : own().find((one) => one.id === id)?.parts;
    return parts && !("live" in parts) ? parts : undefined;
  }
  const hearsWithoutAMix = (): Hears => dictationHearsOf(deps.config(), deps.services.map(({ id }) => id)) ?? { from: "local" };

  const offering = (): Offering => {
    const cfg = deps.config();
    return { dictation: deps.dictation, ownServerModel: cfg.voice?.ownServerModel || "whisper-1", isSetUp: (id) => isSetUp(cfg, id), bundle: deps.bundle() };
  };

  function named(shelf: ModelShelf | undefined, model: string | undefined, service: KeyedService): string | undefined {
    return ((model && shelf?.lastReadOrAsIs(model, serviceKey(deps.config(), service))) || shelf?.recommended)?.name;
  }

  const nameOnComputer = (part: ModelGroup, model: string | undefined) => modelOnComputer(part, idOnComputer(part, model, deps.bundle()))?.name;

  const answeringName = (service: VoiceServiceId, model?: string) => named(deps.services.find(({ id }) => id === service)?.models.answering, model, service);

  const hearingName = (hears: Hears): string | undefined =>
    hears.from === "local" ? nameOnComputer("hear", hears.model) : named(hearingShelf(offering(), hears.from), hears.model, hears.from);

  function modelNames(parts: PresetParts, tako: TakoThinks): WirePreset["models"] {
    if ("live" in parts) return { live: answeringName(parts.live, parts.model) };
    const { hears, thinks, speaks } = parts;
    if (thinks.by === "service") {
      const inCall = IN_ITS_OWN_CALL[thinks.service];
      return { hears: inCall.hears.name, thinks: answeringName(thinks.service, thinks.model), speaks: named(inCall.speaks, speaks.model, thinks.service) };
    }
    return {
      hears: hearingName(hears),
      thinks: thinkingInTako(thinks.pick, tako),
      speaks: speakingName(speaks),
    };
  }

  const speakingName = ({ from, model }: Speaks): string | undefined =>
    from === "local" ? nameOnComputer("speak", model) : named(SPEAKING.find(({ id }) => id === from)?.models, model, from);

  const here = { isSetUp: (id: KeyedService) => isSetUp(deps.config(), id), bundle: () => deps.bundle() };

  function whyNoCall(pick: ThinksPick | undefined, tako: TakoThinks): NoThinking | undefined {
    const { model, by } = whoThinks(pick, tako);
    if (!by) return whyNothingThinks(pick, tako);
    return deps.thinkers.usedNoFunctions(by, model) ? "no-functions" : undefined;
  }

  function needsOf({ parts }: { parts: PresetParts }, tako: TakoThinks): PresetNeed[] {
    const service = serviceHolding(parts);
    if (service) return [...keysMissing([service], here), ...(lacksAgent(deps.config(), service) ? [{ kind: "agent" } as const] : [])];
    if ("live" in parts) return [];
    const why = parts.thinks.by === "tako" && whyNoCall(parts.thinks.pick, tako);
    return [...needsToHearAndSpeak(parts, here), ...(why ? [{ kind: "engine", why } as const] : [])];
  }

  function onTheWire(preset: { id: string; name?: string; parts: PresetParts }, tako: TakoThinks): WirePreset {
    const service = serviceHolding(preset.parts), agent = service && agentDecides(service), unpicked = thinksUnpicked(preset.parts, tako), pickHere = thinksPickHere(preset.parts, tako);
    return {
      ...preset, runs: service ? "on-the-service" : "in-tako", needs: needsOf(preset, tako), ...(unpicked ? { thinksUnpicked: unpicked } : {}), ...(pickHere ? { thinksPickHere: pickHere } : {}), ...serviceThinkingIn(preset.parts),
      ...(agent ? { models: {}, setInAgent: agent } : { models: modelNames(preset.parts, tako) }),
    };
  }

  function builtInParts(id: BuiltInPresetId): PresetParts {
    const parts = BUILT_IN_PARTS[id], service = serviceHolding(parts);
    if (!service || agentDecides(service)) return parts;
    const { answering, voice } = deps.picks(service), thinksWith = answering ? { model: answering } : {};
    if ("live" in parts) return { ...parts, ...thinksWith };
    return { ...parts, thinks: parts.thinks.by === "service" ? { ...parts.thinks, ...thinksWith } : parts.thinks, speaks: { ...parts.speaks, ...(voice ? { model: voice } : {}) } };
  }

  async function takoThinks(): Promise<TakoThinks> {
    const engines = await deps.engines();
    return takoThinksWith(engines, deps.modelWithoutPick);
  }

  async function dictation(): Promise<VoicePresets["dictation"]> {
    const cfg = deps.config(), available = deps.services.map(({ id }) => id);
    const hears = dictationHearsOf(cfg, available), name = hears && hearingName(hears), onCalls = callsHear(cfg, available), followed = onCalls && hearingName(onCalls);
    const callsHearWith = onCalls && { from: onCalls.from, ...(followed ? { name: followed } : {}) };
    return {
      offers: (await voiceParts(offering())).hears,
      now: hears && { hears, ...(name ? { name } : {}), needs: needsToHearAndSpeak({ hears }, here) },
      ...(callsHearWith ? { callsHear: callsHearWith } : {}),
    };
  }

  function dictationKeepsHearing(callsNext: PresetParts): VoiceConfig {
    const cfg = deps.config();
    if (!("live" in callsNext) || cfg.voice?.dictationHears) return {};
    const isReady = (hears: Hears) => needsToHearAndSpeak({ hears }, here).length === 0;
    const heardWith = dictationHearsOf(cfg, deps.services.map(({ id }) => id)), theLiveVoiceItself = deps.dictation.find(({ id }) => id === callsNext.live)?.id;
    const pick = heardWith && isReady(heardWith) ? heardWith : theLiveVoiceItself && isReady({ from: theLiveVoiceItself }) ? { from: theLiveVoiceItself } : null;
    return pick ? { dictationHears: pick } : {};
  }

  async function list(): Promise<VoicePresets> {
    const tako = await takoThinks();
    return {
      inUse: inUse(),
      dictation: await dictation(),
      builtIn: BUILT_IN_PRESET_IDS.map((id) => onTheWire({ id, parts: builtInParts(id) }, tako)),
      own: own().map((preset) => onTheWire(preset, tako)),
    };
  }

  function speakerNamed(list: VoiceListId): string {
    const mix = callMixOf(deps.config()), service = deps.services.find(({ id }) => id === list)?.id;
    return (mix && (mix.speaks.from === "local" ? nameOnComputer("speak", list) : speakingName(mix.speaks))) ?? (service ? VOICE_COMPANIES[service].name : list);
  }

  async function voicesInUse(): Promise<VoicesInUse | null> {
    const speaks = speaksOnCalls(deps.config(), deps);
    if (!speaks) return null;
    const { list, speeds, usualVoice, hasKey, saysSamples } = speaks, read = await voicesRead(hasKey, speaks.voices), own = await deps.ownVoices(list);
    const voices = read.voices.map((voice): Voice => !voice.sampleUrl && saysSamples && canSaySample(saysSamples.part, voice.id) ? { ...voice, canSaySample: true } : voice);
    return { list, speeds, usual: usualVoice === undefined ? voices[0]?.id ?? null : usualVoice, ...read, voices, ...(own ? { own: { ...own, model: speakerNamed(list) } } : {}) };
  }

  function refuseWhatCannotWork(parts: PresetParts): void {
    if ("live" in parts) return;
    const { hears, thinks, speaks } = parts;
    if (thinks.by === "service" && !serviceHolding(parts)) throw refusal(400, "A service's own thinking model works only in that service's own call, with the hearing and voice models that call uses.");
    if (thinks.by === "service") return;
    const refuseUnless = (isThere: (model: string) => unknown, model: string | undefined) => { if (model && !isThere(model)) throw refusal(400, `There is no model ${model} for that part.`); };
    const on = (shelf: ModelShelf | undefined, service: KeyedService) => (model: string) => shelf?.lastReadOrAsIs(model, serviceKey(deps.config(), service));
    refuseUnless(hears.from === "local" ? (model) => modelOnComputer("hear", model) : on(hearingShelf(offering(), hears.from), hears.from), hears.model);
    refuseUnless(speaks.from === "local" ? (model) => modelOnComputer("speak", model) : on(SPEAKING.find(({ id }) => id === speaks.from)?.models, speaks.from), speaks.model);
  }

  function refuseThinkerNotOnCalls(parts: PartsChange): void {
    const pick = "live" in parts || parts.thinks?.by !== "tako" ? undefined : parts.thinks.pick;
    if (pick && !thinksOnCalls(pick.engine)) throw refusal(400, "That AI can't think on calls yet: Tako can't limit what it may reach on one.");
  }

  async function refuseThinkerThatFails(parts: PresetParts): Promise<void> {
    if ("live" in parts || parts.thinks.by !== "tako") return;
    const { pick } = parts.thinks, { model, by } = whoThinks(pick, await takoThinks());
    if (!by || deps.thinkers.passedOn(by).includes(model)) return;
    await deps.thinkers.tryOut(by, pickedModel(by, model, pick)).catch((error: Error) => {
      throw refusal(409, error.name === "TimeoutError" ? "That model took too long to answer. Try again, or pick another one."
        : engineFailureKind(error.message) === "network" ? "Tako couldn't reach that AI just now. Try again." : error.message);
    });
  }

  function refuseForCalls(parts: PresetParts): void {
    const service = serviceHolding(parts);
    if (!service) return;
    const picksModels = Object.keys(callPicksOf(parts)).length > 0 || (!("live" in parts) && parts.hears.model !== undefined);
    if (agentDecides(service) && picksModels) throw refusal(409, "Your own ElevenLabs agent decides the models of its calls. Use a preset that picks none, or change them in the agent.");
  }

  function workingPartsAfter({ id, parts: before }: OwnPreset, change: PartsChange) {
    const after = partsAfter(before, change);
    refuseWhatCannotWork(after.parts);
    refuseThinkerNotOnCalls(change);
    if (inUse() === id) refuseForCalls(after.parts);
    return after;
  }

  async function refuseThinkerChange(id: string, change: PartsChange): Promise<void> {
    const before = ownNamed(id), { parts } = workingPartsAfter(before, change);
    const isUntouched = !("thinks" in change) && !("live" in parts) && !("live" in before.parts) && isDeepStrictEqual(parts.thinks, before.parts.thinks);
    if (!isUntouched && (picksThinker(parts) || inUse() === id)) await refuseThinkerThatFails(parts);
  }

  const wired = async (id: string): Promise<WirePreset> => onTheWire(ownNamed(id), await takoThinks());

  return {
    list,
    voicesInUse,
    speaksWith(): { list: VoiceListId; name: string } | null {
      const speaks = speaksOnCalls(deps.config(), deps);
      return speaks && { list: speaks.list, name: speakerNamed(speaks.list) };
    },
    async parts(): Promise<VoiceParts> {
      const engines = await deps.engines();
      const thinks = engines.map((engine): ThinksOffer => {
        const { instanceId, driverKind } = engine, offer = { instanceId, engine: driverKind };
        return thinksOnCalls(driverKind) ? { ...offer, usesFunctions: Object.fromEntries(deps.thinkers.passedOn(engine).map((model) => [model, true as const])) } : { ...offer, notOnCalls: "cannot-be-limited" };
      });
      return { ...await voiceParts(offering()), thinks };
    },

    async add({ name, parts }: Pick<OwnPreset, "name" | "parts">): Promise<WirePreset> {
      refuseWhatCannotWork(parts);
      refuseThinkerNotOnCalls(parts);
      if (picksThinker(parts)) await refuseThinkerThatFails(parts);
      const id = randomUUID();
      await deps.save({ presets: [...own(), { id, name: freeName(name, own().map((one) => one.name)), parts }] });
      return wired(id);
    },

    async change(id: string, { name, parts: change }: PresetChange): Promise<ChangedPreset> {
      if (change) await refuseThinkerChange(id, change);
      const before = ownNamed(id), others = own().filter((one) => one !== before).map((one) => one.name);
      const { parts, thinksWas } = change ? workingPartsAfter(before, change) : { parts: before.parts };
      const after: OwnPreset = { id, name: name === undefined ? before.name : freeName(name, others), parts };
      await deps.save({ presets: own().map((one) => one === before ? after : one), ...(inUse() === id ? dictationKeepsHearing(parts) : {}) });
      if (!thinksWas) return wired(id);
      const { service, model } = thinksWas, was = agentDecides(service) ? undefined : answeringName(service, model);
      return { ...await wired(id), thinksWas: { service, ...(model ? { model } : {}), ...(was ? { name: was } : {}) } };
    },

    hearingToDownloadForFirstCalls(): string | undefined {
      const hears = mixInUse() ? undefined : hearsWithoutAMix();
      return hears?.from === "local" ? modelUsedHere("hear", hears.model, deps.bundle())?.downloadedAs : undefined;
    },

    async speakOnThisComputerWith(model: string): Promise<void> {
      const id = inUse(), mine = own().find((one) => one.id === id), speaks = { from: "local", model } as const;
      if (mine && !("live" in mine.parts)) return void await this.change(mine.id, { parts: { speaks } });
      const hears = mixInUse()?.hears ?? hearsWithoutAMix();
      const { id: added } = await this.add({ name: nameOnComputer("speak", model)!, parts: { hears, thinks: { by: "tako" }, speaks } });
      try {
        await this.use(added);
      } catch (error) {
        await this.remove(added);
        throw error;
      }
    },

    async remove(id: string): Promise<VoicePresets> {
      const gone = ownNamed(id);
      await deps.save({ presets: own().filter((one) => one !== gone), ...(inUse() === id ? { callPreset: NO_PRESET } : {}) });
      return list();
    },

    async use(id: string | null): Promise<VoicePresets> {
      if (id !== null && !isBuiltIn(id)) {
        const { parts } = ownNamed(id);
        refuseForCalls(parts);
        await refuseThinkerThatFails(parts);
      }
      const callsNext = id === null ? null : isBuiltIn(id) ? BUILT_IN_PARTS[id] : ownNamed(id).parts;
      await deps.save({ callPreset: id ?? NO_PRESET, ...(callsNext ? dictationKeepsHearing(callsNext) : {}) });
      return list();
    },
  };
}

export type VoicePresetsHere = ReturnType<typeof createVoicePresets>;
