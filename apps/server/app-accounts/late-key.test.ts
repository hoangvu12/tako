import { setTimeout as wait } from "node:timers/promises";
import { afterEach, expect, it } from "vite-plus/test";

import { createConnectedReads } from "../connected-reads.ts";
import { savedHome } from "../home/home.ts";
import { HomeOffline } from "../home/vault.ts";
import { createRoutineChecks, type CheckReport } from "../host/routine-checks.ts";
import type { Routine } from "../routines.ts";
import { appAccountsDevice, request, type AppAccountsDevice } from "../testing/app-accounts-device.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { fakeActivepieces } from "../testing/fake-activepieces.ts";
import { linkDevices } from "../testing/linked-devices.ts";

const SOON = { timeout: 20_000, interval: 50 };
const MEETINGS: Routine = {
  id: "watch", name: "My day", prompt: "Check my day.", target: "bot", botId: "chief", runOn: "maus", enabled: true, schedule: { type: "interval", everyMinutes: 15, anchorAt: 0 },
  durationMinutes: 30, nextRunAt: null, createdAt: 0, updatedAt: 0, checks: ["calendar"], access: "read-and-draft", deliver: "brief",
};
const cleanUp: (() => unknown)[] = [];
afterEach(async () => { for (const step of cleanUp.splice(0)) await step(); });

async function meetingCheck(dataDir: string, { accounts }: AppAccountsDevice): Promise<CheckReport[]> {
  const reports: CheckReport[] = [];
  const reads = createConnectedReads({ accounts: accounts.list, choices: () => ({ defaults: {}, bots: {} }), mayRead: () => true, read: async () => ({ body: { items: [] } }) });
  const checks = createRoutineChecks({ dataDir, reads, fenced: () => true, timeZone: () => "UTC", runs: () => [], dismissedFrom: () => [], report: (report) => { reports.push(report); } });
  await checks.check(MEETINGS, { manual: false });
  return reports;
}

it("accounts whose key comes a moment after the start are away until then, never gone, on Home and on another device", async () => {
  const activepieces = fakeActivepieces();
  const { root, devices: [homeLink, readerLink] } = await linkDevices(["home", "reader"], savedHome);
  cleanUp.push(() => removeTempDir(root));
  const start = async (link: typeof homeLink, keyArrives?: Promise<void>) => {
    const device = await appAccountsDevice({ ...link!, activepieces, now: Date.now, ...(keyArrives ? { keyArrives } : {}) });
    cleanUp.unshift(() => device.server.close());
    return device;
  };

  const earlier = await appAccountsDevice({ dataDir: homeLink!.dataDir, activepieces, now: Date.now });
  const { handle, url } = await earlier.accounts.startSignIn({ app: "googlecalendar" });
  await earlier.accounts.finishSignIn(handle, activepieces.rawCodeAt(url, "ada@example.test"));
  const connected = await earlier.accounts.list();
  expect(connected).toMatchObject([{ identity: "ada@example.test" }]);
  earlier.server.close();

  let handOver!: () => void;
  const home = await start(homeLink, new Promise<void>((resolve) => { handOver = resolve; }));
  const reader = await start(readerLink);
  await expect.poll(() => readerLink!.link.devices().filter((device) => device.online).length, SOON).toBe(2);
  expect((await request(`${reader.url}/api/home`, "PUT", { home: homeLink!.link.id })).status).toBe(200);

  await Promise.all([home, reader].map(async (device) => {
    const [asked, answer] = await Promise.all([device.accounts.list().catch((error: unknown) => error), request(`${device.url}/api/connectors/accounts`)]);
    expect(asked).toBeInstanceOf(HomeOffline);
    expect(answer).toMatchObject({ status: 503, body: { code: "home_offline" } });
    expect(device.changes).toEqual([]);
  }));

  const waiting = Promise.all([home.accounts.list(), reader.accounts.list(), meetingCheck(homeLink!.dataDir, home), meetingCheck(readerLink!.dataDir, reader)]);
  expect(await Promise.race([waiting, wait(500, "still waiting")])).toBe("still waiting");
  handOver();
  const [onHome, onReader, ...checked] = await waiting;
  expect([onHome, onReader]).toEqual([connected, connected]);
  for (const [report] of checked) {
    expect(report!.meetings).toEqual([]);
    expect(report!.trouble ?? []).toEqual([]);
  }
  for (const device of [home, reader]) await expect.poll(() => device.changes.map((change) => change.kind), SOON).toEqual(["connected"]);
}, 60_000);
