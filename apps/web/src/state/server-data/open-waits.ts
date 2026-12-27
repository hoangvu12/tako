import type { DeviceName, MissingDevices } from "../../../../../packages/shared/device-link";
import type { BotWaitView } from "../../../../../packages/shared/waits";
import { THIS_DEVICE } from "@/lib/device-facts";
import { snapshotArrays } from "../api";
import { sendTo } from "./changes";
import { makeDueOn, useKeptAnswers } from "./kept-answers";
import type { Read } from "./read";
import { useRead, type Shown } from "./use-read";

export interface OpenWaits { waits: BotWaitView[]; missing: DeviceName[] }

const OPEN_WAITS: Read<OpenWaits> = {
  path: "/api/waits",
  due: { on: ["waits", "automations.stale"] },
  answer: (body) => {
    const { waits, missingDevices = [] } = snapshotArrays(body as { waits: BotWaitView[] } & MissingDevices, "waits");
    return { waits, missing: missingDevices };
  },
};

export const useOpenWaits = (): Shown<OpenWaits> => useRead(OPEN_WAITS);

export function useOpenWaitsAhead(): void {
  useRead(OPEN_WAITS);
}

export function useCancelWait(): (id: string) => Promise<void> {
  const answers = useKeptAnswers();
  return async (id) => {
    await sendTo(THIS_DEVICE, { path: `/api/waits/${id}/cancel`, method: "POST" });
    await makeDueOn(answers, "waits");
  };
}

export const cancelRunAgain = (runId: string): Promise<void> => sendTo(THIS_DEVICE, { path: `/api/routine-runs/${runId}/cancel`, method: "POST" });
