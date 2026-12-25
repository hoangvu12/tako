import { noteDeviceFacts, THIS_DEVICE } from "@/lib/device-facts";
import { engineListPath, type EngineListRead } from "@/lib/engine-list-path";
import { onDevice } from "@/lib/on-device";
import { api, type InstanceInfo } from "@/state/store";

const requests = new Map<string, typeof api>();
export function apiOf(deviceId: string): typeof api {
  if (deviceId === THIS_DEVICE) return api;
  const request = requests.get(deviceId) ?? onDevice(api, deviceId);
  requests.set(deviceId, request);
  return request;
}

export async function readDeviceInstances(deviceId: string, how: EngineListRead): Promise<InstanceInfo[]> {
  const { instances } = await apiOf(deviceId)<{ instances: InstanceInfo[] }>(engineListPath(how), { timeoutMs: 120_000 });
  noteDeviceFacts(deviceId, { instances });
  return instances;
}
