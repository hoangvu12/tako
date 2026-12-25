import { deviceVoiceAvailable } from "./device-voice";

type HostVoice = { configured?: boolean; ready?: boolean; standIn?: "system" } | undefined;

let hostVoice: HostVoice;

/** The window's server's voice status, as its config reports it. */
export function noteHostVoice(tts: HostVoice): void {
  hostVoice = tts;
}

/** Whether the window's server can speak for a bot: with a voice of its own, or the computer's standing in for a provider
 * not set up yet. Taken as yes until the server has said. */
export function hostSpeaks(tts: HostVoice, voiceId?: string): boolean {
  if (!tts) return true;
  if (tts.standIn === "system") return true;
  return tts.configured === true && (tts.ready === true || Boolean(voiceId));
}

export function localSystemVoiceActive(tts: HostVoice = hostVoice, voiceId?: string): boolean {
  return !hostSpeaks(tts, voiceId) && deviceVoiceAvailable();
}
