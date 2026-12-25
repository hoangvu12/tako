import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it, vi } from "vite-plus/test";

import { APP_ACCOUNTS_SEEN_FILE, watchAccounts } from "./changes.ts";

afterEach(() => { vi.useRealTimers(); });

it("tells the other devices of a change although the list can't be saved", async () => {
  vi.useFakeTimers({ toFake: ["setInterval"] });
  const dataDir = mkdtempSync(join(tmpdir(), "tako-app-accounts-"));
  try {
    const watch = watchAccounts({ dataDir, listed: async () => [{ id: "a1", app: "slack", signedInAt: 1, needsReconnect: false }] });
    mkdirSync(join(dataDir, APP_ACCOUNTS_SEEN_FILE));
    const told: string[] = [];
    const link = {
      id: "home", handle: () => {}, call: async (device: string) => { told.push(device); return {}; },
      devices: () => [{ id: "home", self: true, online: true }, { id: "laptop", self: false, online: true }],
    } as unknown as Parameters<typeof watch.start>[0];
    watch.start(link, () => ({ home: "home" }) as ReturnType<Parameters<typeof watch.start>[1]>);
    watch.look();
    await expect.poll(() => told).toEqual(["laptop"]);
  } finally {
    rmSync(dataDir, { recursive: true, force: true });
  }
});
