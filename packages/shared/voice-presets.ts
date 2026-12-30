import type { RunsOn } from "./own-voices.ts";
import type { DictationServiceId, ElevenLabsAgent, LocalModelState, VoiceServiceId } from "./voice-services.ts";
import type { EffortLevel } from "./wire.ts";

export const LIVE_VOICE_IDS = ["gemini", "xai", "openai"] as const satisfies readonly VoiceServiceId[];
export type LiveVoiceId = (typeof LIVE_VOICE_IDS)[number];
export const PARTS_SERVICE_IDS = ["elevenlabs", "deepgram"] as const satisfies readonly VoiceServiceId[];
export type PartsServiceId = (typeof PARTS_SERVICE_IDS)[number];
export const BUILT_IN_PRESET_IDS = [...LIVE_VOICE_IDS, ...PARTS_SERVICE_IDS, "computer"] as const;
export type BuiltInPresetId = (typeof BUILT_IN_PRESET_IDS)[number];
export const SPEAKING_IDS = ["elevenlabs", "deepgram", "openai", "gemini", "xai", "local"] as const;
export type SpeakingId = (typeof SPEAKING_IDS)[number];

/** Without a model, the recommended one. */
export interface Hears { from: DictationServiceId; model?: string }
export interface Speaks { from: SpeakingId; model?: string }
export interface ThinksPick { instanceId: string; engine: string; model: string; effort?: EffortLevel; variant?: string; fastMode?: true }
/** "service": the service's own model, only inside its own calls. "tako": without a pick, the quick model of the AI that new bots start with, or its usual one where that AI has no quick one. */
export type Thinks =
  | { by: "service"; service: PartsServiceId; model?: string }
  | { by: "tako"; pick?: ThinksPick };

export interface Mix { hears: Hears; thinks: Thinks; speaks: Speaks }
export type PresetParts = { live: LiveVoiceId; model?: string } | Mix;

/** What is saved. Built-in presets are code and never saved. */
export interface OwnPreset { id: string; name: string; parts: PresetParts }

export type KeyedService = Exclude<DictationServiceId | SpeakingId | VoiceServiceId, "local">;

export type PresetNeed =
  | { kind: "key"; service: KeyedService }
  /** `isRunning`: the download is on its way. `downloads`: the files to ask for at /api/voice/local/prepare. */
  | { kind: "download"; model: string; bytes: number; downloads: readonly string[]; isRunning?: true }
  /** This computer can't run the model at all, so there is nothing to download. */
  | { kind: "cannot-run"; model: string }
  | { kind: "agent" }
  /** A preset of the person's own speaks with the voice on this computer, which its calls can't do yet. */
  | { kind: "engine"; why: NoThinking; notReady?: PickedAiNotReady };

/** Which AI a refused call was to think with, and whether signing in is all it lacks on that computer. Only with "ai-not-ready", and only in the refusal of a call. */
export interface PickedAiNotReady { instanceId: string; engine: string; lacks: "sign-in" | "setup" }

/** "none-signed-in": no AI can answer on this computer. "nothing-picked": one can, but none was picked and the usual one can't answer. "ai-not-ready": the picked AI is signed out, off or missing here while another can answer. "model-gone": the picked AI can answer, but does not have the picked model. "no-functions": the model was tried on this computer and did not use a call's functions, so it can neither hand over work nor hang up. */
export type NoThinking = "none-signed-in" | "nothing-picked" | "ai-not-ready" | "model-gone" | "no-functions";

export interface WirePreset {
  id: string;
  /** Absent on a built-in one: the page has its name in every language. */
  name?: string;
  parts: PresetParts;
  runs: "on-the-service" | "in-tako";
  /** The parts' models by their readable names. */
  models: { live?: string; hears?: string; thinks?: string; speaks?: string };
  /** What thinks because the person picked nothing. Absent with a pick, inside a service's own call, and without any AI. */
  thinksUnpicked?: ThinksPick;
  /** The saved pick with the account that answers it on this computer, which can be another account of the same AI. Absent without a pick and when nothing here can answer it. */
  thinksPickHere?: ThinksPick;
  /** The service whose own models Thinks can take with this Hears and Speaks. Absent when they fit no service's own call. */
  thinksFrom?: PartsServiceId;
  /** Only while a service's own model thinks: the models of that service that Hears and Speaks can take without changing Thinks, beside no model at all. Any other pick that is saved makes the person's own model think. */
  thinksStaysWith?: { hears: readonly string[]; speaks: readonly string[] };
  /** The person's own agent holds the call and decides every model, so `models` is empty. */
  setInAgent?: ElevenLabsAgent;
  needs: readonly PresetNeed[];
}

/** What PATCH /api/voice/presets/:id takes as `parts`: the whole, or only the parts of a mix that change. */
export type PartsChange = PresetParts | Partial<Mix>;

/** Its answer. `thinksWas`: this change took the preset out of the service's own call, so Tako's own thinking replaced
 * that service's model. `name` is absent where the person's own agent decided the model. */
export interface ChangedPreset extends WirePreset {
  thinksWas?: { service: PartsServiceId; model?: string; name?: string };
}

export interface VoicePresets {
  inUse: string | null;
  dictation: DictationHears;
  builtIn: readonly WirePreset[];
  own: readonly WirePreset[];
}

/** What one model on the computer is like, in a few words: the sentence `voice.models.<line>` of the app's languages. */
export type ModelLine = "englishOnly" | "quickEnglishOnly" | "smallManyLanguages";

/** What GET, POST and DELETE /api/threads/:id/call-voice answer: the files that calls in this chat need on the computer it runs on. POST downloads them there, DELETE stops that. */
export interface CallVoiceOnDevice {
  device: string;
  phase: LocalModelState["phase"] | "cannot-run";
  received: number;
  bytes: number;
  offline?: true;
  /** The files of the voice are there: POST /api/threads/:id/voice-sample has one of its voices say a sentence. */
  canSaySamples?: true;
}

export interface OfferedModel {
  id: string;
  name: string;
  languages?: readonly string[];
  /** Only a model that runs on the computer. */
  line?: ModelLine;
  /** Only a model that runs on the computer. `downloadedAs`: the file it needs, by its name at /api/voice/local. `slowWithoutGpu`: it wants a GPU and doesn't run on one now. */
  onComputer?: { downloadedAs: string; bytes: number; state: LocalModelState; runsOn?: RunsOn; copiesVoices?: true; notForCommercialUse?: true; slowWithoutGpu?: true };
}

export interface PartOffer<Id extends string> {
  from: Id;
  hasKey: boolean;
  recommended: OfferedModel;
  /** "listed": every model is in `models`. "ask": read the rest when the person opens the service. */
  rest: "listed" | "ask";
  models: readonly OfferedModel[];
}

export interface ThinksOffer {
  instanceId: string;
  engine: string;
  /** Listed and not to be picked for calls. "cannot-be-limited": Tako can't yet keep this AI's program to what a call allows. */
  notOnCalls?: "cannot-be-limited";
  /** The models that passed a try on this computer, kept across restarts until this AI's settings or its program's version change: picking one is instant. Any other is tried as it is saved, which takes a few seconds, and the save is refused with the reason when it fails; picking it again tries again. */
  usesFunctions?: Readonly<Record<string, true>>;
}

/** What dictation's one row shows. `now`: what hears and what that still needs; null when dictation has no pick and calls have no hearing part to follow. `callsHear`: what "Same as calls" stands for; absent while calls have no hearing part. */
export interface DictationHears {
  offers: ReadonlyArray<PartOffer<DictationServiceId>>;
  now: { hears: Hears; name?: string; needs: readonly PresetNeed[] } | null;
  callsHear?: { from: DictationServiceId; name?: string };
}

export interface VoiceParts {
  thinks: readonly ThinksOffer[];
  hears: ReadonlyArray<PartOffer<DictationServiceId>>;
  speaks: ReadonlyArray<PartOffer<SpeakingId>>;
}
