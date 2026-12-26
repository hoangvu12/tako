import { z } from "zod";

import { VOICE_LANGUAGE_CODES } from "../../../packages/shared/voice-chat.ts";
import { DICTATION_SERVICE_IDS, VOICE_SERVICE_IDS } from "../../../packages/shared/voice-services.ts";

const elevenLabsId = z.string().regex(/^[\w-]{1,120}$/);
const key = z.string().trim().max(4_096).optional();

/** `voice` in config.json: which service holds calls and which one dictation, and what both share. */
export const voiceConfigSchema = z.object({
  callService: z.enum([...VOICE_SERVICE_IDS, "local"]).nullable().optional(),
  dictationService: z.enum(DICTATION_SERVICE_IDS).nullable().optional(),
  /** The language the person speaks. */
  language: z.enum(VOICE_LANGUAGE_CODES).optional(),
  readTypedReplies: z.boolean().optional(),
  idleMinutes: z.number().int().min(1).max(60).optional(),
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

export const callVoicesSchema = z.partialRecord(z.enum(VOICE_SERVICE_IDS), z.string().trim().max(200));
