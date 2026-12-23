import { useSyncExternalStore } from "react";

import { onDevice } from "@/lib/on-device";
import type { ConfigStatus } from "@/state/config-status";
import { api, type Bot, type InstanceInfo } from "@/state/store";

export interface DeviceFacts {
  instances: InstanceInfo[];
  config: ConfigStatus | null;
  platform?: string;
}

export const THIS_DEVICE = "";
const UNREAD: DeviceFacts = { instances: [], config: null };
const known = new Map<string, DeviceFacts>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export function noteDeviceFacts(deviceId: string, facts: Partial<DeviceFacts>): void {
  known.set(deviceId, { ...known.get(deviceId) ?? UNREAD, ...facts });
  for (const listener of listeners) listener();
}

const requests = new Map<string, typeof api>();
export function apiOf(deviceId: string): typeof api {
  if (deviceId === THIS_DEVICE) return api;
  const request = requests.get(deviceId) ?? onDevice(api, deviceId);
  requests.set(deviceId, request);
  return request;
}

export async function readDeviceInstances(deviceId: string, how: { fresh: boolean }): Promise<InstanceInfo[]> {
  const { instances } = await apiOf(deviceId)<{ instances: InstanceInfo[] }>(how.fresh ? "/api/instances?fresh=1" : "/api/instances", { timeoutMs: 120_000 });
  noteDeviceFacts(deviceId, { instances });
  return instances;
}

export function offersModel(instances: readonly InstanceInfo[], instanceId: string, model: string): boolean {
  return instances.some((instance) => instance.instanceId === instanceId && instance.models.options.some((option) => option.id === model));
}

export function useDeviceFacts(deviceId: string): DeviceFacts {
  const read = () => known.get(deviceId) ?? UNREAD;
  return useSyncExternalStore(subscribe, read, read);
}

/** The settings of the Device a bot runs on; `here` are this Device's. */
export function configOf(bot: Pick<Bot, "device">, here: ConfigStatus | null): ConfigStatus | null {
  return bot.device ? known.get(bot.device.id)?.config ?? null : here;
}

const OWN_CHOICES = ["profile", "language", "onboarding", "team", "tts", "live", "voiceInput", "spokenProgress"] as const satisfies readonly (keyof ConfigStatus)[];

export function configWithOwnChoices(there: ConfigStatus | null, here: ConfigStatus | null): ConfigStatus | null {
  if (!there || !here) return there;
  const { skillAuthoring = false, skillsLibrary, skillReview, browser } = there.features ?? {};
  return {
    ...there,
    ...Object.fromEntries(OWN_CHOICES.map((own) => [own, here[own]])),
    features: { ...here.features, skillAuthoring, skillsLibrary, skillReview, browser },
  };
}
