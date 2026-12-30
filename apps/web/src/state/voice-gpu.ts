import { useSyncExternalStore } from "react";

import type { VoiceGpuFailed } from "../../../../packages/shared/own-voices";
import { listenLiveFrames } from "@/lib/live-events";
import { valueStore } from "./value-store";

const failed = valueStore<VoiceGpuFailed | null>(null);
listenLiveFrames({ onFrame: (frame) => { if (frame.kind === "voice-gpu-failed") failed.set(frame); } });

export const useVoiceGpuFailed = () => useSyncExternalStore(failed.subscribe, failed.get, failed.get);
export const dismissVoiceGpuFailed = (): void => failed.set(null);
