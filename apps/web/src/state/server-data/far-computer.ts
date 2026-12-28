import { useCallback, useEffect, useMemo } from "react";
import { CancelledError } from "@tanstack/react-query";

import { apiOf, readDeviceInstances } from "@/lib/device-api";
import { noteDeviceFacts, THIS_DEVICE, type DeviceFacts } from "@/lib/device-facts";
import type { EngineListRead } from "@/lib/engine-list-path";
import { useOtherDevice } from "@/lib/other-device";
import type { ConfigStatus } from "../config-status";
import type { InstanceInfo } from "../store";
import { AI_APPS_HERE, AI_APPS_THERE } from "./ai-apps";
import { useKeptAnswers } from "./kept-answers";
import { keyOf, type Kept, type Read } from "./read";
import { useRead, type Shown } from "./use-read";

const SETTINGS_CHANGED_WHILE_IT_WAS_OFFLINE_SEND_NO_EVENT_MS = 60_000;
const SETTINGS_THERE: Read<ConfigStatus> = {
  path: "/api/config",
  due: { on: ["settings"], afterMs: SETTINGS_CHANGED_WHILE_IT_WAS_OFFLINE_SEND_NO_EVENT_MS },
  answer: (body) => body as ConfigStatus,
};

function useNoted<Answer>(deviceId: string, { value, isNewest, failed, askAgain }: Shown<Answer>, factsOf: (answer: Answer) => Partial<DeviceFacts>): void {
  useEffect(() => {
    if (value && isNewest) noteDeviceFacts(deviceId, factsOf(value));
  }, [deviceId, value, isNewest]);
  const failedWhileClosed = failed && !value;
  useEffect(() => {
    if (failedWhileClosed) void askAgain();
  }, [deviceId]);
}

export function FarComputerFacts(): null {
  const { id } = useOtherDevice()!;
  useNoted(id, useRead(AI_APPS_THERE), (instances) => ({ instances }));
  useNoted(id, useRead(SETTINGS_THERE), (config) => ({ config }));
  return null;
}

export function useAiAppsOfAnyComputer(): (deviceId: string) => Promise<InstanceInfo[]> {
  const answers = useKeptAnswers();
  return useCallback(async (deviceId) => {
    const read = deviceId === THIS_DEVICE ? AI_APPS_HERE : AI_APPS_THERE;
    const ask = (): Promise<Kept<InstanceInfo[]>> => answers.fetchQuery<Kept<InstanceInfo[]>>({
      queryKey: keyOf(deviceId, read),
      meta: { read },
      staleTime: read.due.afterMs,
      queryFn: async () => ({ answer: read.answer({ instances: await readDeviceInstances(deviceId, { cached: true }) }), workedOutFrom: undefined }),
    }).catch((error: unknown) => {
      const hasChangedWhileAsked = error instanceof CancelledError;
      if (hasChangedWhileAsked) return ask();
      throw error;
    });
    return (await ask()).answer;
  }, [answers]);
}

export interface FarComputer {
  note(facts: Partial<DeviceFacts>): void;
  listAiAppsAgain(how: EngineListRead): Promise<void>;
  refreshModels(instanceId: string): Promise<void>;
}

export function useFarComputer(deviceId: string): FarComputer {
  const answers = useKeptAnswers();
  return useMemo(() => {
    const keep = <Answer,>(read: Read<Answer>, answer: Answer) =>
      answers.setQueryData<Kept<Answer>>(keyOf(deviceId, read), { answer, workedOutFrom: undefined });
    const note = ({ instances, config }: Partial<DeviceFacts>) => {
      if (instances) keep(AI_APPS_THERE, instances);
      if (config) keep(SETTINGS_THERE, config);
      noteDeviceFacts(deviceId, { ...(instances && { instances }), ...(config && { config }) });
    };
    return {
      note,
      listAiAppsAgain: async (how) => { keep(AI_APPS_THERE, await readDeviceInstances(deviceId, how)); },
      refreshModels: async (instanceId) => {
        const { instances } = await apiOf(deviceId)<{ instances: InstanceInfo[] }>(`/api/instances/${encodeURIComponent(instanceId)}/refresh-models`, { method: "POST" });
        note({ instances });
      },
    };
  }, [answers, deviceId]);
}
