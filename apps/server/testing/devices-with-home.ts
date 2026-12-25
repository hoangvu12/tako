import { expect, vi } from "vite-plus/test";

import type { SharedDoc } from "../home/docs.ts";
import { savedHome, startHome } from "../home/home.ts";
import { linkDevices, type LinkedDevice } from "./linked-devices.ts";

export const SHOWS = { timeout: 20_000, interval: 50 };
export const regularLooks = (count: number) => new Promise((resolve) => setTimeout(resolve, count * 2_500));

export type Synced<T> = T & { device: LinkedDevice; home: ReturnType<typeof startHome> };

/** Devices in one process that keep `docs` the same through Home, which is the first one. */
export async function devicesWithHome<T extends { docs: SharedDoc[] }>(names: readonly string[], make: (device: LinkedDevice, name: string, soon: () => void) => T): Promise<{ devices: Synced<T>[]; close(): Promise<void> }> {
  const { devices: linked, close } = await linkDevices(names, savedHome);
  await vi.waitFor(() => { for (const { link } of linked) expect(link.devices().filter((one) => one.online)).toHaveLength(names.length); }, SHOWS);
  const devices = linked.map((device, index): Synced<T> => {
    let home: ReturnType<typeof startHome> | undefined;
    const made = make(device, names[index]!, () => home?.soon());
    home = startHome({ dataDir: device.dataDir, link: device.link, docs: made.docs, planFor: async () => ({ plan: { staysBehind: [] }, lists: {} }) as never });
    return { ...made, device, home };
  });
  const first = devices[0]!;
  await first.home.routes({ req: {}, res: {}, path: "/api/home", method: "PUT", json: () => {}, readBody: async () => ({ home: first.device.link.id }) } as never);
  await vi.waitFor(() => { for (const { home } of devices) expect(home.home()).toBe(first.device.link.id); }, SHOWS);
  return { devices, close };
}
