// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { publishLiveFrame } from "@/lib/live-events";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState, type Bot, type useStore } from "@/state/store";
import type { useBotSettingsDerived } from "@/components/organisms/bot-panel/useBotSettingsDerived";
import { ToolsSheet } from "@/components/organisms/bot-panel/modals/ToolsSheet";
import { SubPageContext } from "@/components/molecules/ListRows";
import { McpServersPanel } from "./McpServersPanel";
import { botNamed, control, onScreen, press, says, settled, until } from "@/components/organisms/skills/testing/skills-screen";

const server = (name: string, change: object = {}) => ({ name, command: "npx", args: [], envKeys: [], enabled: true, ...change });
const LIST = "GET /api/mcp/servers";
let servers: ReturnType<typeof server>[], own: object[], isDown: boolean, held: Promise<void> | null, asked: string[], root: Root;
const lists = () => asked.filter((one) => one === LIST).length;
function hold(): () => void {
  let release = () => {};
  held = new Promise((done) => { release = () => { held = null; done(); }; });
  return release;
}

function answer(method: string, path: string, body: { enabled?: boolean; apps?: boolean }): object {
  if (path === "/api/email") return { state: "connected", accounts: [] };
  if (path === "/api/connectors/accounts") return { accounts: [] };
  if (path === "/api/connectors/apps") return [];
  const [, name, step] = /^\/api\/mcp\/servers\/?([^/]*)\/?(.*)$/.exec(path) ?? [];
  if (step === "sign-in") { own = own.map((one) => ({ ...one, problem: undefined, signedIn: true })); return { auth: { phase: "succeeded", flowId: null, authorizationUrl: null } }; }
  if (step === "sign-out") own = own.map((one) => ({ ...one, problem: "sign-in", signedIn: undefined }));
  else if (method === "DELETE") servers = servers.filter((one) => one.name !== name);
  else if (method === "PATCH") servers = servers.map((one) => (one.name === name ? { ...one, ...body } : one));
  return { servers, own };
}

beforeEach(() => {
  servers = [server("notes")];
  own = [];
  isDown = false;
  held = null;
  asked = [];
  forgetAnswers();
  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const method = init?.method ?? "GET", path = new URL(String(input), "http://app").pathname;
    asked.push(`${method} ${path}`);
    await held;
    if (isDown) return new Response('{"error":"not now"}', { status: 503 });
    return Response.json(answer(method, path, init?.body ? JSON.parse(String(init.body)) : {}));
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  flushSync(() => root.unmount());
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

const nova: Bot = botNamed("nova", "Nova");
const TOOLS = { patch: () => {}, canUseConnectedApps: true, connectedAppsEnabled: true, connectorGrantState: "all" } as unknown as ReturnType<typeof useBotSettingsDerived>;
const store = { state: { ...initialState, bots: [nova] }, dispatch: () => {} } as unknown as ReturnType<typeof useStore>;
const PLACES = {
  "the tool servers page": { screen: () => createElement(McpServersPanel), listed: "Edit notes", changed: "Edit docs" },
  "a bot's Tools page": { screen: () => createElement(ToolsSheet, { bot: nova, derived: TOOLS }), listed: /1 of 1 on/, changed: /2 of 2 on/ },
};
const open = (place: keyof typeof PLACES) => flushSync(() => root.render(createElement(BotEditorStore, { value: store, children: PLACES[place].screen() })));
const close = () => flushSync(() => root.render(null));
const changedElsewhere = (next: typeof servers) => { servers = next; publishLiveFrame({ kind: "mcp.changed" }); };

describe.each(Object.entries(PLACES))("%s", (name, { listed, changed }) => {
  const place = name as keyof typeof PLACES;
  it("shows the servers at once when opened again and asks nothing", async () => {
    open(place);
    await until(() => control(listed));
    await settled();
    close();
    const before = asked.length;
    open(place);
    expect(Boolean(control(listed))).toBe(true);
    await settled();
    expect(asked.slice(before)).toEqual([]);
  });

  it("asks once after a change that came while it was closed, with the old servers up meanwhile", async () => {
    open(place);
    await until(() => control(listed));
    close();
    changedElsewhere([server("notes"), server("docs")]);
    await settled();
    expect(lists(), "nobody looks at it").toBe(1);
    const release = hold();
    open(place);
    await settled();
    expect(Boolean(control(listed))).toBe(true);
    release();
    await until(() => control(changed));
    expect(lists()).toBe(2);
  });
});

it("a bot's Tools page has the row for its apps in place before the answers are in", () => {
  hold();
  const elsewhere = { ...nova, device: { id: "laptop-c", name: "laptop-c" } };
  flushSync(() => root.render(createElement(BotEditorStore, { value: store, children: createElement(ToolsSheet, { bot: elsewhere, derived: TOOLS }) })));
  expect(document.querySelector("[data-sheet-row=app-limits]")).not.toBeNull();
});

it("a bot's list of apps it may use says it is checking until the connected apps are known, and then lists them all at once", async () => {
  const release = hold();
  const limited = { ...nova, connectorScopes: { apps: { slack: "read" } } } as Bot;
  flushSync(() => root.render(createElement(BotEditorStore, { value: store, children: createElement(SubPageContext.Provider, { value: { at: "apps", open: () => {}, back: () => {} } }, createElement(ToolsSheet, { bot: limited, derived: TOOLS })) })));
  await settled();
  const rows = () => [...document.querySelectorAll<HTMLElement>("[data-sheet-row]")].map((row) => row.dataset.sheetRow);
  expect(onScreen()).toContain("Checking…");
  expect(rows()).toEqual([]);
  release();
  await until(() => rows().includes("scope:slack"));
  expect(onScreen()).not.toContain("Checking…");
});

it("keeps the servers and says so when they can't be asked again", async () => {
  open("the tool servers page");
  await until(() => control("Edit notes"));
  isDown = true;
  publishLiveFrame({ kind: "mcp.changed" });
  await says("Couldn't refresh. Try again");
  expect(control("Edit notes")?.disabled).toBe(false);
  isDown = false;
  await press("Couldn't refresh. Try again");
  await until(() => !onScreen().includes("Couldn't refresh"));
});

it("tells a list that did not load from an empty one", async () => {
  isDown = true;
  open("the tool servers page");
  await until(() => control("Try again"));
  expect(onScreen()).not.toContain("No custom MCP servers yet");
  isDown = false;
  servers = [];
  await press("Try again");
  await says("No custom MCP servers yet");
});

it("holds every server's buttons while one is removed, also when a change arrives in the middle", async () => {
  servers = [server("notes"), server("docs")];
  open("the tool servers page");
  await until(() => control("Edit notes"));
  const release = hold();
  await press("Remove notes");
  await press("Remove");
  await until(() => control("Edit docs")?.disabled);
  publishLiveFrame({ kind: "mcp.changed" });
  await settled();
  expect(control("Edit docs")?.disabled).toBe(true);
  release();
  await until(() => !control("Edit notes") && control("Edit docs")?.disabled === false);
});

it("shows the servers of the person's AI apps with where they come from, and signs in to one without testing or adding it", async () => {
  servers = [];
  own = [{ name: "files", source: "cursor", problem: "not-starting" }, { name: "tracker", source: "claudeCode", problem: "sign-in" }];
  open("the tool servers page");
  await says("From Cursor. It doesn't start, so no bot gets it.");
  expect(onScreen()).toContain("From Claude Code");
  expect(onScreen()).not.toContain("No custom MCP servers yet");
  const before = asked.length;
  await press("Sign in");
  await says("Signed in");
  await settled();
  expect(asked.slice(before)).toEqual(["POST /api/mcp/servers/tracker/sign-in", LIST]);
  await press("Sign out");
  await says("Needs sign-in");
});

it("saves the apps switch and unlocks the server again", async () => {
  servers = [server("notes", { apps: true, hasApps: true })];
  open("the tool servers page");
  await press("Show apps from notes in chat");
  await until(() => control("Show apps from notes in chat")?.getAttribute("aria-checked") === "false");
  await until(() => control("Edit notes")?.disabled === false);
});
