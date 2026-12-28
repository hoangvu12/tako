import { THIS_DEVICE } from "@/lib/device-facts";
import { t } from "@/lib/i18n";
import type { MobileDevice, MobilePairingRequest, MobilePairingResponse } from "../../../../../packages/shared/mobile-link";
import { snapshotArrays } from "../api";
import { sendTo, useChanges } from "./changes";
import type { Read } from "./read";
import { useRead, type Shown } from "./use-read";

interface Phones {
  devices: MobileDevice[];
}

const PATH = "/api/mobile/devices";
const LAST_SEEN_SENDS_NO_EVENT_MS = 60_000;

const PHONES: Read<Phones> = {
  path: PATH,
  due: { on: ["phones"], afterMs: LAST_SEEN_SENDS_NO_EVENT_MS },
  answer: (body) => snapshotArrays(body as Phones, "devices"),
};

export const usePhones = (): Shown<Phones> => useRead(PHONES);

export function usePhoneRemoval(): { remove(id: string): Promise<boolean>; notRemoved(id: string): string | undefined } {
  const { failed, save } = useChanges(PHONES, "phones", t("settings.mobile.error"));
  return {
    remove: (id) => save({ of: id, path: `${PATH}/${encodeURIComponent(id)}`, method: "DELETE",
      applied: (kept) => ({ ...kept, devices: kept.devices.filter((one) => one.id !== id) }) }),
    notRemoved: failed,
  };
}

export const createPhoneLink = (request: MobilePairingRequest): Promise<MobilePairingResponse> =>
  sendTo(THIS_DEVICE, { path: "/api/mobile/pairing", method: "POST", body: request });
