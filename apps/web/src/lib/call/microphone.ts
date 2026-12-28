import type { CallTrouble } from "../../../../../packages/shared/voice-call";
import { openCallMic, type CallMic } from "../voice-call/capture";
import { MicError } from "../voice-input/mic-capture";
import { CallFailed, type CallHost } from "./link";

export const MIC_TROUBLE: Record<MicError["reason"], CallTrouble> = {
  "microphone-missing": "mic-missing",
  "microphone-blocked": "mic-refused",
  "microphone-failed": "mic-refused",
};

export async function openMutedMicrophone(host: CallHost, onFrame: (frame: Float32Array) => void): Promise<CallMic> {
  // navigator.mediaDevices is undefined on a page that is not on a secure address
  if (!navigator.mediaDevices) throw new CallFailed("mic-refused");
  try {
    const mic = await openCallMic(onFrame, (reason) => host.ended(MIC_TROUBLE[reason]));
    mic.setMuted(true);
    return mic;
  } catch (error) {
    throw new CallFailed(error instanceof MicError ? MIC_TROUBLE[error.reason] : "mic-refused");
  }
}
