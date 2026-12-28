import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Window } from "happy-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { DeviceLink } from "../device-link/link.ts";
import { appAccountsDevice, request, type AppAccountsDevice } from "../testing/app-accounts-device.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { fakeActivepieces, type FakeActivepieces } from "../testing/fake-activepieces.ts";
import { APP_ACCOUNTS_FILE } from "./store.ts";

const REDIRECT = "https://secrets.activepieces.com/redirect";
let dataDir: string;
let activepieces: FakeActivepieces;
let device: AppAccountsDevice;
let ahead = 0;

const now = () => Date.now() + ahead;
const post = (path: string, body: unknown) => request(`${device.url}/api/connectors/${path}`, "POST", body);
const signIn = async (body: object = {}, app = "googlecalendar") => (await post(`apps/${app}/sign-in`, body)).body as { handle: string; url: string; page: string };
const accounts = async () => (await request(`${device.url}/api/connectors/accounts`)).body.accounts;
const posted = (code: string) => encodeURIComponent(code);
async function connect(person: string, body: object = {}) {
  const started = await signIn(body);
  return (await post(`sign-ins/${started.handle}`, { code: posted(activepieces.rawCodeAt(started.url, person)) })).body;
}

beforeEach(async () => {
  ahead = 0;
  dataDir = mkdtempSync(join(tmpdir(), "tako-app-accounts-"));
  activepieces = fakeActivepieces();
  device = await appAccountsDevice({ dataDir, activepieces, now });
});
afterEach(async () => {
  vi.useRealTimers();
  device.server.close();
  await removeTempDir(dataDir);
});

describe("signing in to an app", () => {
  it("sends the person to the app with a challenge and a state, and takes the code as the redirect page posts it", async () => {
    const started = await signIn();
    const asked = Object.fromEntries(new URL(started.url).searchParams);
    expect(asked).toMatchObject({
      client_id: "calendar-client", redirect_uri: REDIRECT, response_type: "code", access_type: "offline", prompt: "consent",
      scope: "https://www.googleapis.com/auth/calendar.events email", code_challenge_method: "S256", state: expect.stringMatching(/^\w{16,}$/),
    });
    expect((await request(`${device.url}/api/connectors/sign-ins/${started.handle}`)).body).toEqual({ status: "waiting" });

    const code = activepieces.rawCodeAt(started.url, "ada@example.test");
    expect((await post(`sign-ins/${started.handle}`, { code: posted(code) })).body).toMatchObject({ status: "connected", accounts: [{ identity: "ada@example.test" }], notAllowed: [] });
    expect(activepieces.state.claims).toMatchObject([{ code, edition: "ce", pieceName: "@activepieces/piece-google-calendar", tokenUrl: "https://oauth2.googleapis.com/token" }]);
    expect((await request(`${device.url}/api/connectors/sign-ins/${started.handle}`)).body.status).toBe("connected");
  });

  it("takes one code, once", async () => {
    const started = await signIn();
    const [first, second] = ["one@example.test", "two@example.test"].map((person) => activepieces.rawCodeAt(started.url, person));
    const answers = await Promise.all([first, second].map((code) => post(`sign-ins/${started.handle}`, { code: posted(code!) })));
    expect(answers.map((answer) => answer.body.status).sort()).toEqual(["connected", "failed"]);
    expect((await post(`sign-ins/${started.handle}`, { code: posted(second!) })).body.status).toBe("failed");
    expect(await accounts()).toHaveLength(1);
  });

  it.each(["status", "in-data", "unexplained"] as const)("connects nothing with an invented code, however that is answered: %s", async (refusals) => {
    Object.assign(activepieces.state, { refusals, appsDown: true });
    const started = await signIn();
    expect((await post(`sign-ins/${started.handle}`, { code: "invented" })).body).toMatchObject({ status: "failed" });
    expect(await accounts()).toEqual([]);
  });

  it("takes a pasted address, but not one of another page or another sign-in", async () => {
    const started = await signIn();
    const code = activepieces.rawCodeAt(started.url, "ada@example.test");
    const address = (base: string, state: string) => `${base}?${new URLSearchParams({ code, state })}`;
    const state = new URL(started.url).searchParams.get("state")!;
    for (const wrong of [address("https://evil.example/redirect", state), address(REDIRECT, "of-another"), "hello"]) {
      expect((await post(`sign-ins/${started.handle}`, { address: wrong })).status, wrong).toBe(400);
    }
    for (const cut of [REDIRECT, `${REDIRECT}?${new URLSearchParams({ code })}`, `${REDIRECT}?${new URLSearchParams({ state })}`]) {
      expect(await post(`sign-ins/${started.handle}`, { address: cut }), cut).toEqual({ status: 400, body: { error: "That address has no sign-in in it. Copy the whole address." } });
    }
    expect((await post(`sign-ins/${started.handle}`, { address: address(REDIRECT, state) })).body.status).toBe("connected");
  });

  it("is over after 15 minutes, and when another one starts", async () => {
    const first = await signIn();
    const second = await signIn();
    expect((await post(`sign-ins/${first.handle}`, { code: posted(activepieces.rawCodeAt(first.url, "a@example.test")) })).body.status).toBe("failed");
    ahead += 15 * 60_000;
    expect((await post(`sign-ins/${second.handle}`, { code: posted(activepieces.rawCodeAt(second.url, "a@example.test")) })).body.status).toBe("failed");
    expect(await accounts()).toEqual([]);
  });

  it("puts what the person filled in into the address, and never lets it lead to another site", async () => {
    expect((await post("apps/helpdesk/sign-in", {})).body.error).toContain("Subdomain");
    for (const subdomain of ["evil.example/", "evil.example#", "evil.example?x=", "me@evil", "evil.example:443/"]) {
      expect((await post("apps/helpdesk/sign-in", { values: { subdomain } })).status, subdomain).toBe(400);
    }
    const { url } = await signIn({ values: { subdomain: "Acme" } }, "helpdesk");
    expect(url).toMatch(/^https:\/\/acme\.helpdesk\.example\/oauth\/authorize\?/);
    expect(new URL(url).searchParams.get("scope")).toBe("read");
    expect([...new URL(url).searchParams.keys()]).not.toEqual(expect.arrayContaining(["audience"]));
    expect([...new URL(url).searchParams.keys()]).not.toEqual(expect.arrayContaining(["code_challenge"]));
  });

  it("says so when the sign-in service can't be reached", async () => {
    activepieces.state.down = true;
    expect(await post("apps/googlecalendar/sign-in", {})).toMatchObject({ status: 502, body: { error: expect.stringContaining("Try again") } });
  });
});

describe("when the app can't be asked whether the access works", () => {
  it("connects a sign-in under the app's name, and asks to try a key again", async () => {
    activepieces.state.appsDown = true;
    expect(await connect("ada@example.test")).toMatchObject({ status: "connected", accounts: [{ label: "Google Calendar" }] });
    expect(await post("apps/notes/key", { values: { site: "acme.example", key: "good-ada-7f3a9c" } })).toMatchObject({ status: 502, body: { error: expect.stringContaining("Try again") } });
    expect(await accounts()).toHaveLength(1);
  });
});

describe("reconnecting", () => {
  it("keeps the account for the same person, and makes a new one for somebody else", async () => {
    const { accounts: [account] } = await connect("ada@example.test", { label: "Work" });
    ahead += 1_000;
    const again = await connect("Ada@example.test", { replaces: account.id });
    expect(again.accounts[0]).toEqual({ ...account, identity: "Ada@example.test" });
    const other = await connect("bob@example.test", { replaces: account.id });
    expect(other.accounts[0]).toMatchObject({ label: "bob@example.test", identity: "bob@example.test" });
    expect((await accounts()).map((one: { id: string }) => one.id).sort()).toEqual([account.id, other.accounts[0].id].sort());
    expect((await post("apps/helpdesk/sign-in", { replaces: account.id, values: { subdomain: "acme" } })).status).toBe(404);
  });

  it("connects a new account when the one to reconnect is gone, by sign-in and by key", async () => {
    const { accounts: [account] } = await connect("ada@example.test");
    expect((await request(`${device.url}/api/connectors/accounts/${account.id}`, "DELETE")).status).toBe(200);
    expect(await signIn({ replaces: account.id })).toHaveProperty("url");
    const again = await connect("ada@example.test", { replaces: account.id });
    expect(again).toMatchObject({ status: "connected", accounts: [{ identity: "ada@example.test" }] });
    const keyed = await post("apps/notes/key", { replaces: account.id, values: { site: "acme.example", key: "good-ada-7f3a9c" } });
    expect(keyed).toMatchObject({ status: 201, body: { account: { app: "notes" } } });
    expect((await accounts()).map((one: { id: string }) => one.id)).toEqual([again.accounts[0].id, keyed.body.account.id]);
  });

  it("is needed once the app refuses to renew, and works again after it, but not when the service is only away", async () => {
    const { accounts: [account] } = await connect("ada@example.test");
    ahead += 2 * 60 * 60_000;
    activepieces.state.down = true;
    await expect(device.accounts.access("googlecalendar", account.id)).rejects.toThrow("Try again");
    expect((await accounts())[0]).not.toHaveProperty("needsReconnect");

    activepieces.state.down = false;
    activepieces.revokeEverything();
    activepieces.state.refusals = "unexplained";
    await expect(device.accounts.access("googlecalendar", account.id)).rejects.toThrow("Try again");
    expect((await accounts())[0]).not.toHaveProperty("needsReconnect");
    activepieces.state.refusals = "in-data";
    await expect(device.accounts.access("googlecalendar", account.id)).rejects.toMatchObject({ reason: "needs-reconnect" });
    expect((await connect("ada@example.test", { replaces: account.id })).accounts[0]).not.toHaveProperty("needsReconnect");
    expect((await device.accounts.access("googlecalendar", account.id)).connectedAt).toBe(account.connectedAt);
  });
});

describe("connecting with a key", () => {
  it("checks the key at the app, keeps it sealed and hides it in texts", async () => {
    const values = { site: "acme.example", key: "good-ada-7f3a9c" };
    expect((await post("apps/notes/key", { values: { site: "acme.example" } })).body.error).toContain("Key");
    expect(await post("apps/notes/key", { values: { ...values, key: "bad" } })).toMatchObject({ status: 400, body: { error: "Notes doesn't know this key." } });
    const { status, body } = await post("apps/notes/key", { values, label: "Team notes" });
    expect({ status, account: body.account }).toMatchObject({ status: 201, account: { app: "notes", way: "key", label: "Team notes", identity: "ada@example.test" } });
    expect(JSON.stringify(body)).not.toContain(values.key);

    const { access } = await device.accounts.access("notes", body.account.id);
    expect(access).toEqual({ type: "CUSTOM_AUTH", props: values });
    expect([...device.hidden]).toEqual([values.key]);
    expect(readFileSync(join(dataDir, APP_ACCOUNTS_FILE)).includes(values.key)).toBe(false);
    await expect(device.accounts.access("googlecalendar", body.account.id)).rejects.toMatchObject({ reason: "gone" });
    await expect(device.accounts.access("notes", body.account.id, { refused: access })).rejects.toMatchObject({ reason: "needs-reconnect" });
  });
});

describe("the key the accounts are sealed with", () => {
  it("is never kept beside them", async () => {
    await connect("ada@example.test");
    expect(readdirSync(dataDir)).toEqual([APP_ACCOUNTS_FILE]);
  });
});

describe("renewing by itself", () => {
  it("happens on Home before the access runs out, and never on a device that isn't Home any more", async () => {
    vi.useFakeTimers({ toFake: ["setInterval"] });
    await connect("ada@example.test");
    ahead += 55 * 60_000;
    let isHome = false;
    const link = { id: "here", devices: () => [], handle: () => {} } as unknown as DeviceLink;
    device.accounts.start(link, () => ({ home: isHome ? "here" : "elsewhere", isHome }));
    vi.advanceTimersByTime(5 * 60_000);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(activepieces.state.renewals).toBe(0);
    isHome = true;
    vi.advanceTimersByTime(5 * 60_000);
    await expect.poll(() => activepieces.state.renewals).toBe(1);
  });
});

describe("the sign-in page for a browser outside the app", () => {
  type Said = { window: Window; popup: object; status: () => string; opened: string[] };
  async function open(page: string): Promise<Said> {
    const url = device.url + page;
    const window = new Window({ url, settings: { enableJavaScriptEvaluation: true, suppressInsecureJavaScriptEnvironmentWarning: true } });
    const popup = { close: () => {} };
    const opened: string[] = [];
    Object.assign(window, {
      open: (address: string) => { opened.push(address); return popup; },
      fetch: (path: string, init: RequestInit) => fetch(new URL(path, url), init),
    });
    window.document.write(await (await fetch(url)).text());
    return { window, popup, opened, status: () => window.document.querySelector("[role=status]")!.textContent };
  }
  const say = ({ window }: Said, from: { origin: string; source: object }, code: string) =>
    window.dispatchEvent(new window.MessageEvent("message", { ...from, data: { code } } as never));

  it("takes the code only from the window it opened and only from the redirect page", async () => {
    const started = await signIn();
    const page = await open(started.page);
    const origin = new URL(REDIRECT).origin;
    const code = posted(activepieces.rawCodeAt(started.url, "ada@example.test"));
    say(page, { origin, source: page.popup }, code);
    page.window.document.querySelector("button")!.click();
    expect(page.opened).toEqual([started.url]);
    say(page, { origin: "https://evil.example", source: page.popup }, code);
    say(page, { origin, source: {} }, code);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(activepieces.state.claims).toEqual([]);

    say(page, { origin, source: page.popup }, code);
    await expect.poll(page.status).toContain("Google Calendar is connected");
    expect(await accounts()).toHaveLength(1);
    expect((await fetch(device.url + started.page)).status).toBe(404);
    await page.window.happyDOM.close();
  });

  it("can't be framed or stored, sends no referrer, and its secret opens nothing else", async () => {
    const { page, handle } = await signIn();
    const { headers } = await fetch(device.url + page);
    expect(headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(headers.get("referrer-policy")).toBe("no-referrer");
    expect(headers.get("cache-control")).toBe("no-store");

    const secret = page.split("/").at(-1)!;
    for (const other of [`${page}x`, page.slice(0, -1), `${page}/accounts`, "/api/connectors/sign-in-page/", `/api/connectors/sign-in-page/${"a".repeat(43)}`]) {
      expect((await fetch(device.url + other)).status, other).toBe(404);
    }
    expect((await fetch(`${device.url}/api/connectors/sign-ins/${secret}`)).status).toBe(404);
    expect((await request(device.url + page, "DELETE")).status).toBe(405);
    ahead += 15 * 60_000;
    expect((await fetch(device.url + page)).status).toBe(404);
    expect((await request(`${device.url}/api/connectors/sign-ins/${handle}`)).body.status).toBe("failed");
  });

  it("tells the browser only how it went, and lets a wrong address be corrected", async () => {
    const started = await signIn();
    const code = activepieces.rawCodeAt(started.url, "ada@example.test");
    const state = new URL(started.url).searchParams.get("state")!;
    expect((await request(device.url + started.page, "POST", { address: "https://example.test/" })).status).toBe(400);
    expect(await request(device.url + started.page, "POST", { address: `${REDIRECT}?${new URLSearchParams({ code, state })}` })).toEqual({ status: 200, body: { status: "connected" } });
    expect((await request(device.url + started.page, "POST", { code: posted(code) })).status).toBe(404);
  });
});
