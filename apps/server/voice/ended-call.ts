import type { CallFrame } from "../../../packages/shared/voice-call.ts";
import type { LiveCallState } from "../../../packages/shared/wire.ts";
import type { SoundCall, SoundPage } from "./sound-socket.ts";

export const endedFrame = ({ trouble, refusedModel }: LiveCallState): CallFrame => ({ type: "ended", ...(trouble ? { trouble } : {}), ...(refusedModel ? { refusedModel } : {}) });

export const soundOfEnded = (state: LiveCallState) => (page: SoundPage): SoundCall => {
  page.tell(endedFrame(state));
  page.close();
  return { sound: () => {}, heard: () => {}, pause: () => {}, gone: () => {} };
};
