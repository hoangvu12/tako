import { existsSync } from "node:fs";
import { createServer } from "node:http";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { expect, it, vi } from "vite-plus/test";

import { linkDevices, type LinkedDevice } from "../testing/linked-devices.ts";

const LONGER_THAN_BETWEEN_TWO_LOOKS_MS = 4_000;

const listenOn = ({ host, port }: LinkedDevice["address"]) => new Promise<void>((resolve, reject) => {
  const server = createServer();
  server.once("error", reject);
  server.listen(port, host, () => server.close(() => resolve()));
});

it.concurrent.each([
  ["during its first look", async () => {}],
  ["between two looks", ({ link }: LinkedDevice) => vi.waitFor(() => expect(link.name).toBe("alone"), { timeout: 20_000, interval: 50 })],
])("a link stopped %s at Tailscale never looks again and frees its address", async (_when, reached) => {
  const { devices: [device], close } = await linkDevices(["alone"], () => null);
  try {
    await reached(device!);
    await device!.link.stop();
    const looks = join(device!.dataDir, "looks");
    device!.tailscale({ statusFails: { times: 1, log: looks } });
    await wait(LONGER_THAN_BETWEEN_TWO_LOOKS_MS);
    expect(existsSync(looks)).toBe(false);
    await expect(listenOn(device!.address)).resolves.toBeUndefined();
  } finally {
    await close();
  }
}, 40_000);
