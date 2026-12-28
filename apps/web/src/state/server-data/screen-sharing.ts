import { THIS_DEVICE } from "@/lib/device-facts";
import { t } from "@/lib/i18n";
import type { ScreenSharing } from "../../../../../packages/shared/screens";
import { useChanges } from "./changes";
import type { Read } from "./read";
import { useRead } from "./use-read";

const CHANGED_ON_THE_DEVICE_ITSELF_SENDS_NO_EVENT_MS = 3_000;

const sharingOf = (deviceId: string): Read<ScreenSharing> => ({
  path: `/api/screens/${encodeURIComponent(deviceId)}/sharing`,
  due: { afterMs: CHANGED_ON_THE_DEVICE_ITSELF_SENDS_NO_EVENT_MS },
  whileRunning: { isRunning: () => true, askEveryMs: CHANGED_ON_THE_DEVICE_ITSELF_SENDS_NO_EVENT_MS },
  answer: (body) => body as ScreenSharing,
  alwaysOfThisServer: true,
});

export interface ScreenShared {
  isShared: boolean | undefined;
  notSwitched: string | undefined;
  setShared(on: boolean): Promise<ScreenSharing>;
}

export function useScreenShared(deviceId: string): ScreenShared {
  const read = sharingOf(deviceId);
  const { value } = useRead(read);
  const { failed, saveForReply } = useChanges(read, "only this read", t("error.plain.generic"));
  return {
    isShared: value?.on,
    notSwitched: failed("switch"),
    setShared: (on) => saveForReply<ScreenSharing>({
      of: "switch", onDevice: THIS_DEVICE, path: read.path, method: "POST", body: { on }, undoable: true,
      applied: (kept) => ({ ...kept, on }), replied: (_kept, now) => now,
    }),
  };
}
