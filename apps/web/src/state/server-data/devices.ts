import { THIS_DEVICE } from "@/lib/device-facts";
import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import type { DeviceSettings, DevicesView } from "../../../../../packages/shared/device-link";
import { snapshotArrays } from "../api";
import { sendTo, useChanges } from "./changes";
import type { Read } from "./read";
import { useRead, type Shown } from "./use-read";

const DEVICES: Read<DevicesView> = {
  path: "/api/devices",
  due: { on: ["devices"] },
  answer: (body) => snapshotArrays(body as DevicesView, "devices"),
  alwaysOfThisServer: true,
};

const devicesOf = (botId: string): Read<Pick<DevicesView, "devices">> => ({
  path: `/api/bots/${botId}/devices`,
  due: { on: ["devices"] },
  answer: (body) => snapshotArrays(body as DevicesView, "devices"),
});

export const useDevices = (): Shown<DevicesView> => useRead(DEVICES);
export const useDevicesOf = (bot: Pick<Bot, "id">): Shown<Pick<DevicesView, "devices">> => useRead(devicesOf(bot.id));

export interface DeviceSaves {
  rename(name: string): Promise<boolean>;
  notRenamed: string | undefined;
  setAlwaysOn(alwaysOn: boolean): Promise<boolean>;
  alwaysOnFailed: string | undefined;
}

export function useDeviceSaves(deviceId: string): DeviceSaves {
  const { failed, save } = useChanges(DEVICES, "devices", t("error.plain.generic"));
  const change = (of: string, settings: DeviceSettings) => ({
    of, path: `/api/devices/${deviceId}`, method: "PATCH", body: settings,
    applied: (kept: DevicesView) => ({ ...kept, devices: kept.devices.map((one) => (one.id === deviceId ? { ...one, ...settings } : one)) }),
  }) as const;
  const name = `${deviceId} name`, alwaysOn = `${deviceId} always on`;
  return {
    rename: (to) => save(change(name, { name: to })),
    notRenamed: failed(name),
    setAlwaysOn: (on) => save({ ...change(alwaysOn, { alwaysOn: on }), undoable: true }),
    alwaysOnFailed: failed(alwaysOn),
  };
}

export const sendBotToDevice = (botId: string, deviceId: string, confirm: string | undefined): Promise<unknown> =>
  sendTo(THIS_DEVICE, { path: `/api/device-moves/${botId}`, method: "POST", body: { deviceId, confirm } });

export const moveThreadToDevice = (botId: string, threadId: string, device: string): Promise<{ afterReply: boolean }> =>
  sendTo(THIS_DEVICE, { path: `/api/bots/${botId}/tasks/${threadId}/device`, method: "POST", body: { device } });

export const startOnDevice = (bot: Pick<Bot, "id" | "threadId">, device: string, message: string): Promise<unknown> =>
  sendTo(THIS_DEVICE, { path: `/api/bots/${bot.id}/device-threads`, method: "POST", body: { device, threadId: bot.threadId, message } });
