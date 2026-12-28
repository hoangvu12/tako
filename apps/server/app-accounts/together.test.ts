import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vite-plus/test";

import type { ConnectedAccount } from "../../../packages/shared/connected-apps.ts";
import { appAccountsDevice, request, type AppAccountsDevice } from "../testing/app-accounts-device.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { fakeActivepieces, type FakeActivepieces } from "../testing/fake-activepieces.ts";

const DRIVE_SCOPE = "https://www.googleapis.com/auth/drive";
const THREE = { also: ["googledrive", "googlesheets"] };
let dataDir: string;
let activepieces: FakeActivepieces;
let device: AppAccountsDevice;
let ahead = 0;

const post = (path: string, body: unknown) => request(`${device.url}/api/connectors/${path}`, "POST", body);
const accounts = async (): Promise<ConnectedAccount[]> => (await request(`${device.url}/api/connectors/accounts`)).body.accounts;
const idOf = (list: ConnectedAccount[], app: string) => list.find((account) => account.app === app)!.id;
const access = async (app: string, id: string) => (await device.accounts.access(app, id)).access;
async function connect(body: object = {}, { app = "googlecalendar", person = "ada@example.test", refused = [] as string[] } = {}) {
  const started = (await post(`apps/${app}/sign-in`, body)).body as { handle: string; url: string };
  return (await post(`sign-ins/${started.handle}`, { code: encodeURIComponent(activepieces.rawCodeAt(started.url, person, refused)) })).body;
}

beforeEach(async () => {
  ahead = 0;
  dataDir = mkdtempSync(join(tmpdir(), "tako-together-"));
  activepieces = fakeActivepieces();
  device = await appAccountsDevice({ dataDir, activepieces, now: () => Date.now() + ahead });
});
afterEach(async () => {
  device.server.close();
  await removeTempDir(dataDir);
});

it("connects every chosen app with one sign-in that asks for each permission once", async () => {
  const { body: { url } } = await post("apps/googlecalendar/sign-in", THREE);
  expect(new URL(url).searchParams.get("scope")!.split(" ")).toEqual(["https://www.googleapis.com/auth/calendar.events", "email", DRIVE_SCOPE, "https://www.googleapis.com/auth/spreadsheets"]);
  const answer = await connect(THREE);
  expect(answer).toMatchObject({ status: "connected", notAllowed: [], accounts: [
    { app: "googlecalendar", identity: "ada@example.test", together: { apps: ["googledrive", "googlesheets"], notAllowed: [] } }, { app: "googledrive", identity: "ada@example.test" }, { app: "googlesheets", identity: "ada@example.test" },
  ] });
  expect(activepieces.state.claims).toHaveLength(1);
  expect(await accounts()).toEqual(answer.accounts);
});

it("leaves out the app the person refused, also when it is the one they pressed Connect on", async () => {
  expect(await connect(THREE, { refused: [DRIVE_SCOPE] })).toMatchObject({ status: "connected", notAllowed: ["googledrive"], accounts: [{ app: "googlecalendar" }, { app: "googlesheets" }] });
  expect((await accounts()).map(({ app }) => app)).toEqual(["googlecalendar", "googlesheets"]);
  expect(await connect({ also: ["googlesheets"] }, { app: "googledrive", refused: [DRIVE_SCOPE] })).toMatchObject({ status: "connected", notAllowed: ["googledrive"], accounts: [{ app: "googlesheets" }] });
  expect(await connect({}, { app: "googledrive", refused: [DRIVE_SCOPE] })).toEqual({ status: "failed", message: "Not allowed on Google's page" });
});

it("renews once for all of them, even when a renewal key works only once", async () => {
  activepieces.state.eachRenewalKeyOnce = true;
  const list = (await connect(THREE)).accounts as ConnectedAccount[];
  for (const round of [1, 2]) {
    ahead += 2 * 60 * 60_000;
    const [calendar, drive] = await Promise.all([access("googlecalendar", idOf(list, "googlecalendar")), access("googledrive", idOf(list, "googledrive"))]);
    const sheets = await access("googlesheets", idOf(list, "googlesheets"));
    expect(new Set([calendar, drive, sheets].map(({ access_token }) => access_token)).size).toBe(1);
    expect(activepieces.state.renewals).toBe(round);
  }
});

it("keeps the others working when one is disconnected, also while a renewal is on its way", async () => {
  activepieces.state.eachRenewalKeyOnce = true;
  const list = (await connect(THREE)).accounts as ConnectedAccount[];
  ahead += 2 * 60 * 60_000;
  const renewing = access("googlecalendar", idOf(list, "googlecalendar"));
  await Promise.all([expect(renewing).rejects.toMatchObject({ reason: "gone" }), device.accounts.disconnect(idOf(list, "googlecalendar"))]);
  expect((await accounts()).map(({ app }) => app)).toEqual(["googledrive", "googlesheets"]);
  ahead += 2 * 60 * 60_000;
  await expect(access("googledrive", idOf(list, "googledrive"))).resolves.toHaveProperty("access_token");
});

it("asks for one new sign-in when the company ends it, and that one brings every app back as it was", async () => {
  const before = (await connect(THREE)).accounts as ConnectedAccount[];
  activepieces.revokeEverything();
  ahead += 2 * 60 * 60_000;
  await expect(access("googledrive", idOf(before, "googledrive"))).rejects.toMatchObject({ reason: "needs-reconnect" });
  expect((await accounts()).every((account) => account.needsReconnect)).toBe(true);
  await connect({ also: ["googlecalendar", "googlesheets"], replaces: idOf(before, "googledrive") }, { app: "googledrive" });
  const after = await accounts();
  expect(after.map(({ id }) => id).sort()).toEqual(before.map(({ id }) => id).sort());
  expect(after.some((account) => account.needsReconnect)).toBe(false);
});

it("takes over an app the same person connected on its own before, and adds another person's beside it", async () => {
  const { accounts: [alone] } = await connect({}, { app: "googledrive" });
  expect(idOf((await connect({ also: ["googledrive"] })).accounts, "googledrive")).toBe(alone.id);
  await connect({ also: ["googledrive"] }, { person: "bob@example.test" });
  expect((await accounts()).filter(({ app }) => app === "googledrive").map(({ identity }) => identity)).toEqual(["ada@example.test", "bob@example.test"]);
});

it("refuses to sign in together to apps that don't share a sign-in", async () => {
  expect((await post("apps/googlecalendar/sign-in", { also: ["helpdesk"] })).status).toBe(400);
  expect((await post("apps/googlecalendar/sign-in", { also: ["notes"] })).status).toBe(404);
  activepieces.state.googleSplit = true;
  expect(await post("apps/googlecalendar/sign-in", THREE)).toMatchObject({ status: 502, body: { error: expect.stringContaining("one by one") } });
  expect((await post("apps/googlecalendar/sign-in", { also: ["googledrive"] })).status).toBe(200);
});
