import type { CallTrouble } from "../../../../../packages/shared/voice-call";
import { openCallMic, type CallMic } from "../voice-call/capture";
import { MicError } from "../voice-input/mic-capture";
import { CallFailed, type CallHost } from "./link";

export const MIC_TROUBLE: Record<MicError["reason"], CallTrouble> = {
  "microphone-missing": "mic-missing",
  "microphone-blocked": "mic-refused",
  "microphone-failed": "mic-refused",
};

export async function openMicrophone(host: CallHost, muted: boolean, onFrame: (frame: Float32Array) => void): Promise<CallMic> {
  // A page that is not on a secure address has no microphone to ask for.
  if (!navigator.mediaDevices) throw new CallFailed("mic-refused");
  try {
    const mic = await openCallMic(onFrame, (reason) => host.ended(MIC_TROUBLE[reason]));
    mic.setMuted(muted);
    return mic;
  } catch (error) {
    throw new CallFailed(error instanceof MicError ? MIC_TROUBLE[error.reason] : "mic-refused");
  }
}
