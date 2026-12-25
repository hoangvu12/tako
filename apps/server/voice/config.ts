import { z } from "zod";

import { VOICE_LANGUAGE_CODES } from "../../../packages/shared/voice-chat.ts";
import { DICTATION_SERVICE_IDS, VOICE_SERVICE_IDS } from "../../../packages/shared/voice-services.ts";

const key = z.string().trim().max(4_096).optional();

/** `voice` in config.json: which service holds calls and which one dictation, and what both share. The keys Tako had before
 * stay where they are (`tts`, `openai`, `xai`, `groq`); only services it did not know keep theirs here. */
export const voiceConfigSchema = z.object({
  callService: z.enum([...VOICE_SERVICE_IDS, "local"]).optional(),
  dictationService: z.enum(DICTATION_SERVICE_IDS).optional(),
  /** The language the person speaks. */
  language: z.enum(VOICE_LANGUAGE_CODES).optional(),
  readTypedReplies: z.boolean().optional(),
  idleMinutes: z.number().int().min(1).max(60).optional(),
  sarvamKey: key,
  sonioxKey: key,
  ownServerKey: key,
  ownServerUrl: z.string().trim().max(2_048).refine((url) => url === "" || /^https?:\/\//i.test(url), "the speech server's address must start with http:// or https://").optional(),
  ownServerModel: z.string().trim().max(200).optional(),
});
export type VoiceConfig = z.output<typeof voiceConfigSchema>;

/** A bot's own voice per call service; "" goes back to the service's own first choice. */
export const callVoicesSchema = z.partialRecord(z.enum(VOICE_SERVICE_IDS), z.string().trim().max(200));
