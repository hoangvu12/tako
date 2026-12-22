import { useSyncExternalStore } from "react";

import { onDevice } from "@/lib/on-device";
import type { ConfigStatus } from "@/state/config-status";
import { api, type InstanceInfo } from "@/state/store";

export interface DeviceFacts {
  instances: InstanceInfo[];
  config: ConfigStatus | null;
  platform?: string;
}

const HERE = "";
const UNREAD: DeviceFacts = { instances: [], config: null };
const known = new Map<string, DeviceFacts>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

export function noteDeviceFacts(deviceId: string, facts: Partial<DeviceFacts>): void {
  known.set(deviceId, { ...known.get(deviceId) ?? UNREAD, ...facts });
  for (const listener of listeners) listener();
}

const requests = new Map<string, typeof api>();
export function apiOf(deviceId: string | undefined): typeof api {
  if (!deviceId) return api;
  const request = requests.get(deviceId) ?? onDevice(api, deviceId);
  requests.set(deviceId, request);
  return request;
}

/** `undefined` is this device. */
export async function readDeviceInstances(deviceId: string | undefined, how: { fresh: boolean }): Promise<void> {
  const { instances } = await apiOf(deviceId)<{ instances: InstanceInfo[] }>(how.fresh ? "/api/instances?fresh=1" : "/api/instances", { timeoutMs: 120_000 });
  noteDeviceFacts(deviceId ?? HERE, { instances });
}

export function deviceOffers(deviceId: string | undefined, instanceId: string, model: string): boolean {
  return known.get(deviceId ?? HERE)?.instances.some((instance) => instance.instanceId === instanceId && instance.models.options.some((option) => option.id === model)) ?? false;
}

/** What another device last answered, kept for the app's run so its screens draw at once when opened again. */
export function useDeviceFacts(deviceId: string | undefined): DeviceFacts {
  const read = () => (deviceId ? known.get(deviceId) ?? UNREAD : UNREAD);
  return useSyncExternalStore(subscribe, read, read);
}

/** The other device's answers with this person's own choices for the app they are looking at. */
export function configForScreens(there: ConfigStatus | null, here: ConfigStatus | null): ConfigStatus | null {
  if (!there || !here) return there;
  const { skillAuthoring = false, skillsLibrary, skillReview, browser } = there.features ?? {};
  return {
    ...there,
    profile: here.profile, language: here.language, onboarding: here.onboarding, team: here.team,
    tts: here.tts, live: here.live, voiceInput: here.voiceInput, spokenProgress: here.spokenProgress,
    features: { ...here.features, skillAuthoring, skillsLibrary, skillReview, browser },
  };
}
