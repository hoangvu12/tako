// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import type { ConnectedAccount } from "../../../../../../packages/shared/connected-apps";
import type { Message } from "@/state/store";
import { cancelAppSignIn } from "@/lib/app-sign-in";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState } from "@/state/store";
import { ConnectAppsHost } from "@/components/organisms/connect-apps";
import { closeConnectApps } from "@/components/organisms/connect-apps/open";
import { ConnectorCard } from "./ConnectorCard";

const field = (name: string, kind = "text") => ({ name, label: name, kind, required: true });
const listings = [
  { id: "desk", label: "Desk", about: "", categories: [], ways: [{ kind: "key", fields: [field("host"), field("username"), field("password", "secret")] }], actions: 1 },
  { id: "imap", label: "IMAP", about: "", categories: [], ways: [{ kind: "key", fields: [] }], actions: 1 },
  { id: "gmail", label: "Gmail", about: "", categories: [], ways: [{ kind: "sign-in", fields: [] }], actions: 1 },
];
const google = (id: string, label: string, ticked?: true) =>
  ({ id, label, about: "", categories: [], ways: [{ kind: "sign-in", fields: [] }], actions: 1, signInCompany: { name: "Google", ...(ticked ? { ticked } : {}) } });
const GOOGLE_APPS = [google("gmail", "Gmail", true), google("googlecalendar", "Google Calendar", true), google("googledrive", "Google Drive", true), google("googledocs", "Google Docs")];
let shownListings: unknown[] = listings;
let sent: Array<{ path: string; body: unknown }>, refuse: string | null, connected: ConnectedAccount[] | null, host: HTMLElement, root: Root;

beforeEach(() => {
  forgetAnswers();
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  setLocale("en");
  sent = []; refuse = null; connected = []; shownListings = listings;
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    if (path.endsWith("/api/connectors/apps")) return Response.json(shownListings);
    if (path.endsWith("/api/connectors/directory")) return Response.json({ apps: [] });
    if (path.endsWith("/api/connectors/account-choices")) return Response.json({ defaults: {}, bots: {} });
    if (path.endsWith("/api/connectors/accounts")) return connected ? Response.json({ accounts: connected }) : Response.json({ error: "no" }, { status: 500 });
    if (!/\/(key|sign-in)$/.test(path)) return Response.json({ connected: false });
    sent.push({ path, body: JSON.parse(String(init?.body)) });
    if (path.endsWith("/sign-in") && !refuse) return Response.json({ handle: "h1", url: "https://login.example/gmail", page: "/api/connectors/sign-in-page/s1" });
    if (refuse) return Response.json({ error: refuse }, { status: 400 });
    const account: ConnectedAccount = { id: "a1", app: "desk", label: "shop", way: "key", connectedAt: 1 };
    connected = [account];
    return Response.json({ account });
  });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(() => { act(() => { cancelAppSignIn(); root.unmount(); }); host.remove(); vi.unstubAllGlobals(); });

async function show(slug: string, label: string, connector: Partial<NonNullable<Message["connector"]>> = {}) {
  const message: Message = { id: slug, role: "bot", kind: "connector", at: 1,
    connector: { slug, label, description: `Connect ${label} so the bot can continue`, status: "required", resumeKey: "r1", ...connector } };
  await act(async () => root.render(createElement(ConnectorCard, { botId: "atlas", threadId: "thread", message })));
  await act(async () => { await new Promise((done) => setTimeout(done, 0)); });
}
const openWindow = () => document.body.querySelector(":not([data-leaving]) > [role=dialog]");
const press = (label: string) => act(async () => { [...document.body.querySelectorAll("button")].find((button) => button.textContent === label)!.click(); });
async function type(name: string, value: string) {
  const input = host.querySelector<HTMLInputElement>(`input[name="${name}"]`)!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

it("takes an app's own fields and key in the card, for the account the bot named", async () => {
  await show("desk", "Desk", { alias: "shop" });
  expect(host.textContent).toContain("shop");
  expect(host.textContent).not.toMatch(/browser|sign in|connection page/i);
  await press("Connect");
  await type("host", "desk.example");
  await type("username", "ada@example.test");
  await type("password", "wrong");
  refuse = "Desk didn't take this password.";
  await press("Connect");
  expect(host.querySelector("[role=alert]")?.textContent).toBe(refuse);
  expect(host.querySelector<HTMLInputElement>("input[name=host]")!.value).toBe("desk.example");
  refuse = null;
  await type("password", "right");
  await press("Connect");
  expect(sent.at(-1)).toEqual({ path: "/api/connectors/apps/desk/key", body: { label: "shop", values: { host: "desk.example", username: "ada@example.test", password: "right" } } });
  await vi.waitFor(async () => { await act(async () => {}); expect(host.querySelector("input")).toBeNull(); });
});

it("says what connecting Gmail means in a small window first, and starts the sign-in on Continue", async () => {
  vi.stubGlobal("open", () => null);
  await show("gmail", "Gmail");
  await press("Connect");
  expect(openWindow()?.textContent).toContain("Connect to Gmail");
  expect(sent).toEqual([]);
  await press("Continue");
  expect(sent).toEqual([{ path: "/api/connectors/apps/gmail/sign-in", body: {} }]);
  expect(openWindow()).toBeNull();
  expect(host.textContent).toContain("Waiting for Gmail authorization…");
});

it("says where connections are managed on the device it is on: the sidebar's button, or the phone's own page", async () => {
  await show("gmail", "Gmail");
  await press("Connect");
  expect(openWindow()?.textContent).toContain("Manage connections anytime from “Connect apps” in the sidebar");
  await act(async () => { root.unmount(); });
  document.documentElement.dataset.mobileApp = "ios";
  try {
    root = createRoot(host);
    await show("gmail", "Gmail");
    await press("Connect");
    expect(document.body.textContent).toContain("Manage connections anytime in You and settings › Connected apps");
    expect(document.body.textContent).not.toContain("sidebar");
  } finally {
    delete document.documentElement.dataset.mobileApp;
  }
});

it("closes the small window without starting anything", async () => {
  await show("gmail", "Gmail");
  await press("Connect");
  await act(async () => { document.body.querySelector<HTMLButtonElement>("[role=dialog] button[aria-label=Close]")!.click(); });
  expect(openWindow()).toBeNull();
  expect(sent).toEqual([]);
});

it("counts the connected accounts while the task waits, and is one line that names the app once the bot carries on", async () => {
  connected = [{ id: "a1", app: "gmail", label: "ada@example.test", way: "sign-in", connectedAt: 1 }];
  await show("gmail", "Gmail", { status: "connected", connectedAs: "ada@example.test" });
  expect(host.textContent).toContain("Connected · 1 account");
  await show("gmail", "Gmail", { status: "connected", connectedAs: "ada@example.test", resumed: true });
  expect(host.textContent).toBe("Connected Gmail");
});

it.each([
  ["the app's own page, with its connected account,", undefined, "Connected Gmail", "Gmail", "ada@example.test"],
  ["the list of apps, with all it connected,", { apps: ["googlecalendar"], notAllowed: [] }, "Connected 2 Google apps", "Your apps", "Google Calendar"],
])("opens %s when the line is pressed", async (_, together, line, title, shows) => {
  shownListings = GOOGLE_APPS;
  connected = ["gmail", "googlecalendar"].map((app) => ({ id: app, app, label: "ada@example.test", way: "sign-in", connectedAt: 1 }));
  const message: Message = { id: "gmail", role: "bot", kind: "connector", at: 1,
    connector: { slug: "gmail", label: "Gmail", description: "Read mail", status: "connected", resumeKey: "r1", resumed: true, ...(together ? { together } : {}) } };
  const value = { state: { ...initialState, connected: true }, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root.render(createElement(BotEditorStore, { value, children: [
    createElement(ConnectorCard, { key: "card", botId: "atlas", threadId: "thread", message }), createElement(ConnectAppsHost, { key: "apps" })] })));
  try {
    await press(line);
    await vi.waitFor(async () => {
      await act(async () => { await new Promise((done) => setTimeout(done, 0)); });
      expect([...(openWindow()?.querySelectorAll("h2") ?? [])].map((heading) => heading.textContent)).toContain(title);
      expect(openWindow()?.textContent).toContain(shows);
    }, 10_000);
  } finally {
    act(() => closeConnectApps());
  }
});

it.each<[string, ConnectedAccount[] | null]>([
  ["stopped working", [{ id: "a7", app: "gmail", label: "shop", way: "sign-in", connectedAt: 1, needsReconnect: true }]],
  ["was disconnected since", []],
  ["is not known here, as the accounts could not be read", null],
])("signs in again for the account the bot asked about when it %s", async (_, accounts) => {
  vi.stubGlobal("open", () => null);
  connected = accounts;
  await show("gmail", "Gmail", { alias: "shop", account: "a7" });
  await press("Connect");
  await press("Continue");
  expect(sent).toEqual([{ path: "/api/connectors/apps/gmail/sign-in", body: { label: "shop", replaces: "a7" } }]);
});

it("names the account once connected, unless it only repeats the app", async () => {
  await show("gmail", "Gmail", { status: "connected", connectedAs: "ada@example.test" });
  expect(host.textContent).toContain("Connected as ada@example.test");
  await show("imap", "IMAP", { status: "connected", connectedAs: "IMAP" });
  expect(host.textContent).not.toContain("Connected as");
});

const ticks = () => [...document.body.querySelectorAll<HTMLButtonElement>("[role=dialog] [role=checkbox]")];
const labelOf = (one: HTMLButtonElement) => [...one.labels].map((label) => label.textContent).join();
const tick = (label: string) => ticks().find((one) => labelOf(one) === label)!;
const shownTicks = () => ticks().map((one) => [labelOf(one), one.getAttribute("aria-checked"), one.disabled]);

it("lists the company's other apps with ticks, and signs in for the ones left ticked", async () => {
  vi.stubGlobal("open", () => null);
  shownListings = GOOGLE_APPS;
  await show("gmail", "Gmail");
  await press("Connect");
  expect(shownTicks()).toEqual([["Gmail", "true", true], ["Google Calendar", "true", false], ["Google Drive", "true", false], ["Google Docs", "false", false]]);
  await act(async () => { tick("Google Docs").click(); });
  await press("Connect 4 apps");
  expect(sent.at(-1)?.body).toEqual({ also: ["googlecalendar", "googledrive", "googledocs"] });
});

it("connects only the pressed app when every other tick is taken away", async () => {
  vi.stubGlobal("open", () => null);
  shownListings = GOOGLE_APPS;
  await show("gmail", "Gmail");
  await press("Connect");
  await act(async () => { tick("Google Calendar").click(); });
  await act(async () => { tick("Google Drive").click(); });
  await press("Connect Gmail");
  expect(sent.at(-1)).toEqual({ path: "/api/connectors/apps/gmail/sign-in", body: { also: [] } });
});

it("leaves apps that are already connected out of the list", async () => {
  shownListings = GOOGLE_APPS;
  connected = [{ id: "a1", app: "googledrive", label: "ada@example.test", way: "sign-in", connectedAt: 1 }];
  await show("gmail", "Gmail");
  await press("Connect");
  expect(shownTicks().map(([label]) => label)).toEqual(["Gmail", "Google Calendar", "Google Docs"]);
});

it("names what one sign-in connected, and tries the app that was not allowed again by itself", async () => {
  vi.stubGlobal("open", () => null);
  shownListings = GOOGLE_APPS;
  connected = [
    { id: "a1", app: "gmail", label: "ada@example.test", way: "sign-in", connectedAt: 1 },
    { id: "d1", app: "googledrive", label: "ada@example.test", way: "sign-in", connectedAt: 1, needsReconnect: true },
  ];
  const card = { status: "connected" as const, connectedAs: "ada@example.test", together: { apps: ["googlecalendar"], notAllowed: ["googledrive"] } };
  await show("gmail", "Gmail", card);
  expect(host.textContent).toContain("2 Google apps connected");
  expect(host.textContent).toContain("Continue task");
  expect(host.querySelector("[data-left-out]")?.textContent).toContain("Google DriveNot allowed on Google");
  await show("gmail", "Gmail", { ...card, resumed: true });
  expect(host.textContent).not.toContain("Continue task");
  await press("Try again");
  expect(sent).toEqual([{ path: "/api/connectors/apps/googledrive/sign-in", body: { replaces: "d1" } }]);
  await show("gmail", "Gmail", { ...card, resumed: true, together: { apps: ["googlecalendar", "googledrive"], notAllowed: [] } });
  expect(host.textContent).toBe("Connected 3 Google apps");
});

it("opens the ticks again, as they were, after a sign-in that failed", async () => {
  shownListings = GOOGLE_APPS;
  vi.stubGlobal("open", () => null);
  refuse = "These apps can't share a sign-in right now. Connect them one by one.";
  await show("gmail", "Gmail");
  await press("Connect");
  await act(async () => { tick("Google Drive").click(); });
  await press("Connect 2 apps");
  await vi.waitFor(async () => { await act(async () => {}); expect(host.textContent).toContain(refuse); });
  await press("Try again");
  expect(shownTicks()).toEqual([["Gmail", "true", true], ["Google Calendar", "true", false], ["Google Drive", "false", false], ["Google Docs", "false", false]]);
});
