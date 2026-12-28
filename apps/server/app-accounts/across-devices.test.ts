import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { ConnectedAccount } from "../../../packages/shared/connected-apps.ts";
import { savedHome } from "../home/home.ts";
import { HomeOffline } from "../home/vault.ts";
import { appAccountsDevice, request, type AppAccountsDevice } from "../testing/app-accounts-device.ts";
import { fakeActivepieces } from "../testing/fake-activepieces.ts";
import { linkDevices, type LinkedDevice } from "../testing/linked-devices.ts";
import { unlessGone } from "../testing/unless-gone.ts";

type Device = AppAccountsDevice & LinkedDevice;

const SOON = { timeout: 20_000, interval: 50 };
const APP = "googlecalendar";
const activepieces = fakeActivepieces();
const printed: string[] = [];
const refusals: string[] = [];
let ahead = 0;
let closeDevices: () => Promise<void>;
let desktop: Device, server: Device, laptop: Device;

const minutes = (count: number) => count * 60_000;
const chooseHome = async (from: Device, home: Device) => expect((await request(`${from.url}/api/home`, "PUT", { home: home.link.id })).status).toBe(200);
const ids = async (device: Device) => (await device.accounts.list()).map((account) => account.id).sort();
const told = (device: Device, account: string) => device.changes.filter((change) => change.account === account).map((change) => change.kind);
const refusal = (asked: Promise<unknown>) => asked.then(() => { throw new Error("was not refused"); }, (error: Error) => { refusals.push(`${error.message} ${error.stack}`); return error; });

async function connect(device: Device, person: string): Promise<ConnectedAccount> {
  const started = await device.accounts.startSignIn({ app: APP });
  const finished = await device.accounts.finishSignIn(started.handle, activepieces.rawCodeAt(started.url, person));
  if (finished.status !== "connected") throw new Error(JSON.stringify(finished));
  return finished.accounts[0]!;
}

beforeAll(async () => {
  for (const method of ["log", "warn", "error"] as const) vi.spyOn(console, method).mockImplementation((...line) => { printed.push(line.map(String).join(" ")); });
  const linked = await linkDevices(["desktop", "server", "laptop"], savedHome);
  closeDevices = linked.close;
  const started = await Promise.all(linked.devices.map(async (device) => ({ ...device, ...await appAccountsDevice({ ...device, activepieces, now: () => Date.now() + ahead }) })));
  [desktop, server, laptop] = started as [Device, Device, Device];
  await vi.waitFor(() => { for (const { link } of started) expect(link.devices().filter((device) => device.online)).toHaveLength(3); }, SOON);
}, 40_000);

beforeEach(() => { for (const device of [desktop, server, laptop]) device.changes.length = 0; });

afterAll(async () => {
  for (const device of [desktop, server, laptop]) device?.server.close();
  vi.restoreAllMocks();
  await closeDevices();
});

describe("connected accounts on several devices", { timeout: 60_000 }, () => {
  it("move to Home when one is chosen for the first time", async () => {
    const early = await connect(laptop, "early@example.test");
    expect(await ids(desktop)).toEqual([]);

    await chooseHome(laptop, server);
    for (const device of [server, laptop, desktop]) await expect.poll(() => ids(device).catch(() => null), SOON).toEqual([early.id]);
    await expect.poll(() => laptop.accounts.store.heldHere(), SOON).toBe(false);
    expect(server.accounts.store.heldHere()).toBe(true);
    await expect.poll(() => told(desktop, early.id), SOON).toEqual(["connected"]);
    expect(told(laptop, early.id)).not.toContain("disconnected");
  });

  it("are connected on one and used on another, and each device hears of it", async () => {
    const account = await connect(desktop, "ada@example.test");
    expect(await laptop.accounts.list()).toContainEqual(account);
    expect(account).toMatchObject({ app: APP, identity: "ada@example.test", label: "ada@example.test", way: "sign-in" });

    const { access, connectedAt } = await laptop.accounts.access(APP, account.id);
    expect(await activepieces.actions.check(APP, access)).toEqual({ ok: true, identity: "ada@example.test" });
    expect(connectedAt).toBe(account.connectedAt);
    expect(JSON.stringify(access)).not.toContain("refresh");
    expect(laptop.hidden).toContain(access.access_token);
    for (const device of [desktop, server, laptop]) await expect.poll(() => told(device, account.id), SOON).toEqual(["connected"]);
  });

  it("are renewed once for two devices that ask at the same time", async () => {
    const account = await connect(desktop, "two@example.test");
    const before = (await laptop.accounts.access(APP, account.id)).access;
    const renewals = activepieces.state.renewals;
    ahead += minutes(55);
    const [one, two] = await Promise.all([desktop.accounts.access(APP, account.id), laptop.accounts.access(APP, account.id)]);
    expect(activepieces.state.renewals).toBe(renewals + 1);
    expect(one.access).toEqual(two.access);
    expect(one.access.access_token).not.toBe(before.access_token);
    ahead += minutes(55);
    await laptop.accounts.access(APP, account.id);
    expect(activepieces.state.renewals, "the first refresh token is kept, since a renewal brings no new one").toBe(renewals + 2);
  });

  it("are renewed once when an app turns the access down, and need a reconnect when it turns the next one down too", async () => {
    const account = await connect(desktop, "refused@example.test");
    const first = (await laptop.accounts.access(APP, account.id)).access;
    const renewals = activepieces.state.renewals;

    const [here, there] = await Promise.all([desktop, laptop].map((device) => device.accounts.access(APP, account.id, { refused: first })));
    const late = await desktop.accounts.access(APP, account.id, { refused: first });
    expect(activepieces.state.renewals).toBe(renewals + 1);
    expect([here!.access, there!.access]).toEqual([late.access, late.access]);

    ahead += minutes(2);
    const later = await laptop.accounts.access(APP, account.id, { refused: late.access });
    expect(activepieces.state.renewals).toBe(renewals + 2);

    expect(await refusal(laptop.accounts.access(APP, account.id, { refused: later.access }))).toMatchObject({ name: "AppAccountError", reason: "needs-reconnect" });
    expect(await refusal(desktop.accounts.access(APP, account.id))).toMatchObject({ reason: "needs-reconnect" });
    expect(activepieces.state.renewals).toBe(renewals + 2);
    expect((await desktop.accounts.list()).find((one) => one.id === account.id)).toMatchObject({ needsReconnect: true });
    await expect.poll(() => told(laptop, account.id), SOON).toEqual(["connected", "needs-reconnect"]);
  });

  it("are gone everywhere once disconnected on one", async () => {
    const account = await connect(server, "bye@example.test");
    await expect.poll(() => told(laptop, account.id), SOON).toEqual(["connected"]);
    expect((await request(`${desktop.url}/api/connectors/accounts/${account.id}`, "DELETE")).body.accounts.map((one: ConnectedAccount) => one.id)).not.toContain(account.id);
    expect(await refusal(laptop.accounts.access(APP, account.id))).toMatchObject({ name: "AppAccountError", reason: "gone" });
    await expect.poll(() => told(laptop, account.id), SOON).toEqual(["connected", "disconnected"]);
  });

  it("reach a device that was off when it's back", async () => {
    laptop.away(true);
    await expect.poll(() => laptop.link.devices().some((device) => device.id === server.link.id && device.online), SOON).toBe(false);
    const account = await connect(desktop, "missed@example.test");
    await expect.poll(() => told(desktop, account.id), SOON).toEqual(["connected"]);
    expect(told(laptop, account.id)).toEqual([]);
    laptop.away(false);
    await expect.poll(() => told(laptop, account.id), SOON).toEqual(["connected"]);
  });

  it("can't be used while Home is off, and nothing of them is on another device's disk", async () => {
    const account = await connect(laptop, "home-off@example.test");
    await laptop.accounts.access(APP, account.id);
    server.away(true);
    await expect.poll(() => laptop.accounts.list().then(() => null, (error: unknown) => error), SOON).toBeInstanceOf(HomeOffline);
    expect(await refusal(laptop.accounts.access(APP, account.id))).toBeInstanceOf(HomeOffline);
    expect(await request(`${laptop.url}/api/connectors/accounts`)).toMatchObject({ status: 503, body: { code: "home_offline" } });

    const files = readdirSync(laptop.dataDir, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
    expect(files.map((file) => file.name).filter((name) => name.endsWith(".enc"))).toEqual([]);
    const onDisk = files.map((file) => unlessGone(() => readFileSync(join(file.parentPath, file.name), "utf8")) ?? "").join("\n");
    expect([...activepieces.secrets].filter((secret) => onDisk.includes(secret))).toEqual([]);

    server.away(false);
    await expect.poll(() => ids(laptop).catch(() => []), SOON).toContain(account.id);
    for (const device of [desktop, server, laptop]) await expect.poll(() => told(device, account.id), SOON).toEqual(["connected"]);
    expect(laptop.changes.map((change) => change.kind)).not.toContain("disconnected");
  });

  it("move along when another device becomes Home", async () => {
    const before = await ids(server);
    const [account] = await laptop.accounts.list().then((all) => all.filter((one) => one.identity === "home-off@example.test"));
    await chooseHome(laptop, desktop);
    for (const device of [desktop, laptop, server]) await expect.poll(() => ids(device).catch(() => null), SOON).toEqual(before);
    await expect.poll(() => server.accounts.store.heldHere(), SOON).toBe(false);

    ahead += minutes(70);
    const renewed = await server.accounts.access(APP, account!.id);
    expect(await activepieces.actions.check(APP, renewed.access)).toMatchObject({ ok: true });
    const fresh = await connect(server, "after-the-move@example.test");
    for (const device of [desktop, laptop, server]) {
      await expect.poll(() => told(device, fresh.id), SOON).toEqual(["connected"]);
      expect(device.changes.filter((change) => change.account !== fresh.id)).toEqual([]);
    }
  });

  it("reach a device from the new Home when Home changed while that device was off", async () => {
    laptop.away(true);
    await expect.poll(() => laptop.link.devices().some((device) => device.id === desktop.link.id && device.online), SOON).toBe(false);
    const account = await connect(desktop, "missed-the-move@example.test");
    await chooseHome(desktop, server);
    await expect.poll(() => desktop.accounts.store.heldHere(), SOON).toBe(false);
    desktop.away(true);
    laptop.away(false);
    await expect.poll(() => told(laptop, account.id), SOON).toEqual(["connected"]);
    desktop.away(false);
  });

  it("leave no secret in a log line or an error, also when the app refuses", async () => {
    const started = await server.accounts.startSignIn({ app: APP });
    const code = activepieces.rawCodeAt(started.url, "leak@example.test");
    const finished = await server.accounts.finishSignIn(started.handle, code);
    const again = await server.accounts.startSignIn({ app: APP });
    expect(await server.accounts.finishSignIn(again.handle, code)).toMatchObject({ status: "failed" });
    activepieces.revokeEverything();
    ahead += minutes(70);
    if (finished.status !== "connected") throw new Error(JSON.stringify(finished));
    expect(await refusal(server.accounts.access(APP, finished.accounts[0]!.id))).toMatchObject({ reason: "needs-reconnect" });

    const written = [...printed, ...refusals].join("\n");
    expect(activepieces.secrets.size).toBeGreaterThan(10);
    expect(refusals.length).toBeGreaterThan(3);
    expect(printed.filter((line) => line.includes("refused"))).toHaveLength(2);
    expect([...activepieces.secrets].filter((secret) => written.includes(secret))).toEqual([]);
  });
});
