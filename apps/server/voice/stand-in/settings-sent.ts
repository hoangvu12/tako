import type { VoiceServiceId } from "../../../../packages/shared/voice-services.ts";
import type { Message } from "./call.ts";

interface SettingsSent { model: unknown; voiceModel?: unknown; pause: unknown; words: unknown }

export const SETTINGS_SENT: Record<VoiceServiceId, (call: Message, standIn: any) => SettingsSent> = {
  deepgram: ({ received: [{ agent }] }) => {
    const { eot_threshold, eot_timeout_ms, keyterms } = agent.listen.provider;
    return { model: agent.think.provider.model, pause: eot_threshold && [eot_threshold, eot_timeout_ms], words: keyterms };
  },
  gemini: ({ received: [{ setup }] }) => {
    const pause = setup.realtimeInputConfig?.automaticActivityDetection;
    return { model: setup.model, pause: pause && [pause.endOfSpeechSensitivity, pause.silenceDurationMs], words: setup.inputAudioTranscription.customVocabulary };
  },
  elevenlabs: (_remote, standIn) => {
    const { agent, turn, asr, tts } = [...standIn.account.agents.values()].at(-1).conversation_config;
    return { model: agent.prompt.llm, voiceModel: tts.model_id, pause: turn.turn_eagerness, words: asr.keywords };
  },
  openai: ({ session: { body } }) => ({ model: body.session.model, pause: body.session.speech_eagerness, words: undefined }),
  xai: ({ asksFor, session }) => ({ model: asksFor, pause: undefined, words: session.audio.input.transcription.keyterms }),
};
