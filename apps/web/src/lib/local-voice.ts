import { deviceVoiceAvailable } from "./device-voice";

type HostVoice = { configured?: boolean; ready?: boolean; standIn?: "system" } | undefined;

let hostVoice: HostVoice;

export function noteHostVoice(tts: HostVoice): void {
  hostVoice = tts;
}

export function hostSpeaks(tts: HostVoice, voiceId?: string): boolean {
  if (!tts) return true;
  if (tts.standIn === "system") return true;
  return tts.configured === true && (tts.ready === true || Boolean(voiceId));
}

export function localSystemVoiceActive(tts: HostVoice = hostVoice, voiceId?: string): boolean {
  return !hostSpeaks(tts, voiceId) && deviceVoiceAvailable();
}
