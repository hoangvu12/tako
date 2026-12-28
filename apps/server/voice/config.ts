import { z } from "zod";

import { VOICE_LANGUAGE_CODES } from "../../../packages/shared/voice-chat.ts";
import { LIVE_VOICE_IDS, PARTS_SERVICE_IDS, SPEAKING_IDS } from "../../../packages/shared/voice-presets.ts";
import { DICTATION_SERVICE_IDS, LONGEST_WORD_TO_KNOW, MOST_WORDS_TO_KNOW, PAUSE_STEPS, SAVED_MODEL_USES, VOICE_SERVICE_IDS } from "../../../packages/shared/voice-services.ts";
import { EFFORT_LEVELS, VOICE_LIST_IDS } from "../../../packages/shared/wire.ts";
import { isModelVariant } from "../contracts.ts";
import type { JsonObject } from "../schema.ts";
import { eachOnce } from "./words.ts";

const elevenLabsId = z.string().regex(/^[\w-]{1,120}$/);
const key = z.string().trim().max(4_096).optional();

const MODEL_ID = /^[\w./:-]{1,200}$/;
const modelId = z.string().regex(MODEL_ID);
export const modelPickChangesSchema = z.partialRecord(z.enum(VOICE_SERVICE_IDS), z.partialRecord(z.enum(SAVED_MODEL_USES), modelId.nullable()));
export const pauseSchema = z.enum(PAUSE_STEPS);
export const wordsSchema = z.array(z.string().trim().min(1).max(LONGEST_WORD_TO_KNOW)).overwrite(eachOnce).max(MOST_WORDS_TO_KNOW);

export const LONGEST_PRESET_NAME = 200;
export const presetNameSchema = z.string().trim().min(1).max(LONGEST_PRESET_NAME);
export const NO_PRESET = "";
const presetId = z.string().regex(/^[\w-]{1,120}$/);
const freeText = z.string().min(1).max(200);
export const hearsSchema = z.strictObject({ from: z.enum(DICTATION_SERVICE_IDS), model: freeText.optional() })
  .refine(({ from, model }) => from === "own-server" || model === undefined || MODEL_ID.test(model));
const liveSchema = z.strictObject({ live: z.enum(LIVE_VOICE_IDS), model: modelId.optional() });
const mixSchema = z.strictObject({
  hears: hearsSchema,
  thinks: z.discriminatedUnion("by", [
    z.strictObject({ by: z.literal("service"), service: z.enum(PARTS_SERVICE_IDS), model: modelId.optional() }),
    z.strictObject({ by: z.literal("tako"), pick: z.strictObject({
      instanceId: freeText, engine: freeText, model: freeText, effort: z.enum(EFFORT_LEVELS).optional(), variant: z.string().refine(isModelVariant).optional(), fastMode: z.literal(true).optional(),
    }).refine(({ effort, variant }) => !effort || !variant).optional() }),
  ]),
  speaks: z.strictObject({ from: z.enum(SPEAKING_IDS), model: modelId.optional() }),
});
export const presetPartsSchema = z.union([liveSchema, mixSchema]);
export const partsChangeSchema = z.union([liveSchema, mixSchema.partial().refine((parts) => Object.keys(parts).length > 0)]);

/** `voice` in config.json: which service holds calls and which one dictation, and what both share. */
export const voiceConfigSchema = z.object({
  callService: z.enum([...VOICE_SERVICE_IDS, "local"]).nullable().optional(),
  callPreset: z.union([presetId, z.literal(NO_PRESET)]).nullable().optional(),
  presets: z.array(z.object({ id: presetId, name: presetNameSchema, parts: presetPartsSchema })).optional(),
  /** What dictation hears through when it has a pick of its own; absent while it follows what hears on calls. */
  dictationHears: hearsSchema.nullable().optional(),
  /** The language the person speaks. */
  language: z.enum(VOICE_LANGUAGE_CODES).optional(),
  readTypedReplies: z.boolean().optional(),
  idleMinutes: z.number().int().min(1).max(60).optional(),
  /** The model picked for each use of each service; an absent one is the recommended one. */
  models: z.partialRecord(z.enum(VOICE_SERVICE_IDS), z.partialRecord(z.enum(SAVED_MODEL_USES), modelId)).optional(),
  /** How long a call waits before it answers a person who paused. */
  pause: pauseSchema.optional(),
  /** Names and words that calls and dictation should hear right. */
  words: wordsSchema.optional(),
  sarvamKey: key,
  sonioxKey: key,
  ownServerKey: key,
  ownServerUrl: z.string().trim().max(2_048).refine((url) => url === "" || /^https?:\/\//i.test(url), "the speech server's address must start with http:// or https://").optional(),
  ownServerModel: z.string().trim().max(200).optional(),
  /** Whose ElevenLabs agent takes the calls; absent while they are off. */
  elevenLabsUses: z.enum(["tako", "own"]).nullable().optional(),
  /** What Tako made in the person's ElevenLabs account, kept to find and remove exactly that again. */
  elevenLabsTako: z.object({ agentId: elevenLabsId, toolIds: z.array(elevenLabsId).max(10) }).nullable().optional(),
  elevenLabsOwn: z.object({ agentId: elevenLabsId, name: z.string().max(200), setsSpeed: z.boolean() }).nullable().optional(),
});
export type VoiceConfig = z.output<typeof voiceConfigSchema>;

export const callVoicesSchema = z.partialRecord(z.enum(VOICE_LIST_IDS), z.string().trim().max(200));

const HEARING = "hearing";
const jsonObjectSchema = z.record(z.string(), z.json());

export function withDictationsOwnPick(voice: JsonObject): JsonObject {
  const { dictationService, ...kept } = voice;
  const models = jsonObjectSchema.safeParse(voice.models).data ?? {};
  const pickOf = (service: string) => jsonObjectSchema.safeParse(models[service]).data ?? {};
  const leftOf = (service: string) => Object.fromEntries(Object.entries(pickOf(service)).filter(([use]) => use !== HEARING));
  const left = Object.fromEntries(Object.keys(models).map((service) => [service, leftOf(service)] as const).filter(([, picks]) => Object.keys(picks).length > 0));
  if (Object.keys(models).length > 0) kept.models = left;
  if (typeof dictationService !== "string" || kept.dictationHears !== undefined) return kept;
  const model = pickOf(dictationService)[HEARING];
  return { ...kept, dictationHears: { from: dictationService, ...(typeof model === "string" ? { model } : {}) } };
}
