import type { api } from "@/state/api";
import { ON_DEVICE_PARAM } from "../../../../packages/shared/device-link";

export const pathOnDevice = (path: string, deviceId: string) => `${path}${path.includes("?") ? "&" : "?"}${ON_DEVICE_PARAM}=${encodeURIComponent(deviceId)}`;

export function onDevice(request: typeof api, deviceId: string): typeof api {
  return (path, init) => request(pathOnDevice(path, deviceId), init);
}
