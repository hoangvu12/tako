// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const fixture = vi.hoisted(() => ({ api: vi.fn() }));
vi.mock("@/state/store", async (original) => ({ ...await original<typeof import("@/state/store")>(), api: fixture.api }));

import { RemoteAccounts } from "./AppAccounts";
import type { Bot } from "@/state/store";
import type { AccountChoices } from "@/state/server-data/connected-apps";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { publishLiveFrame } from "@/lib/live-events";
import { LIST_CHANGED_FRAME } from "../../../../../../packages/shared/list-changes";
import { needsReconnect, type RemoteAccount, type RemoteSignIn } from "./use-remote-apps";
import type { DirectoryApp } from "../../../../../../packages/shared/connector-directory";

let root: Root | undefined;
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 60)); });
const button = (name: string) => [...document.querySelectorAll<HTMLButtonElement>("button")].find((one) => one.getAttribute("aria-label") === name || one.textContent === name);
const pick = (name: string) => document.querySelector<HTMLButtonElement>(`[role="combobox"][aria-label="Account ${name} uses for Notion"]`)!;
const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')];
const type = (input: HTMLInputElement, value: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};

let choices: AccountChoices = { defaults: {}, bots: {} };
const calls = { reconnect: [] as string[], add: [] as string[], cancelled: 0 };
const bot = (id: string, name: string, patch: Partial<Bot> = {}) => ({ id, name, ...patch }) as Bot;

async function mount(accounts: RemoteAccount[], bots = [bot("nova", "Nova")], signIn?: RemoteSignIn) {
  root ??= createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => {
    root!.render(createElement(RemoteAccounts, { appId: "notion", name: "Notion", accounts, bots, signIn, onGone: () => {}, onCancel: () => { calls.cancelled += 1; },
      onReconnect: (server) => calls.reconnect.push(server), onAdd: (account) => calls.add.push(account), onDisconnect: async (server) => {
        for (const picks of Object.values(choices.bots)) for (const [slug, picked] of Object.entries(picks)) if (picked === server) delete picks[slug];
        publishLiveFrame({ kind: LIST_CHANGED_FRAME, list: "connected-apps" });
      } }));
  });
  await flush();
}

beforeEach(() => {
  forgetAnswers();
  choices = { defaults: {}, bots: {} };
  calls.reconnect = [];
  calls.add = [];
  calls.cancelled = 0;
  fixture.api.mockReset();
  fixture.api.mockImplementation(async (path: string, init?: { method?: string; body?: string }) => {
    if (init?.method === "PUT") {
      const body = JSON.parse(init.body!) as { accountId: string | null; botId?: string };
      const slug = path.split("/")[3]!;
      const target = body.botId ? (choices.bots[body.botId] ??= {}) : choices.defaults;
      if (body.accountId) target[slug] = body.accountId; else delete target[slug];
    }
    return structuredClone(choices);
  });
});
afterEach(() => { if (root) act(() => root!.unmount()); root = undefined; document.body.innerHTML = ""; });

describe("a vendor app's accounts", () => {
  it("knows an entry to sign in to again: turned on, an OAuth app, and its sign-in gone", () => {
    const app = { id: "notion", auth: "oauth" } as DirectoryApp;
    const entry = { name: "notion", type: "http" as const, url: "https://mcp.notion.com/mcp", headerKeys: [], enabled: true };
    expect(needsReconnect(app, { ...entry, auth: "needs-sign-in" })).toBe(true);
    expect(needsReconnect(app, { ...entry, enabled: false, auth: "needs-sign-in" }), "never signed in yet").toBe(false);
    expect(needsReconnect(app, { ...entry, auth: "signed-in" })).toBe(false);
  });

  it("marks one to sign in to again, and that signs the same entry in again", async () => {
    await mount([{ name: "notion", signedIn: false, stale: true }]);
    expect(document.querySelector("[data-remote-account='notion']")?.textContent).toContain("Sign-in ran out, so bots can't use it.");
    await act(async () => { button("Sign in again to Notion as Notion")!.click(); });
    expect(calls.reconnect).toEqual(["notion"]);
  });

  it("can end a sign-in that is waiting for the browser, in the row of the account it is for", async () => {
    await mount([{ name: "notion", signedIn: false, stale: true }, { name: "notion-2", account: "Work", signedIn: true, stale: false }], undefined, { againTo: "notion" });
    expect(document.querySelector("[data-remote-account='notion']")?.textContent).toContain("Waiting for Notion");
    await act(async () => { button("Cancel")!.click(); });
    expect(calls.cancelled).toBe(1);
  });

  it("can end the sign-in of one more account, which waits after the others", async () => {
    await mount([{ name: "notion", signedIn: true, stale: false }], undefined, {});
    expect(document.querySelector("[data-remote-account='notion']")?.textContent).not.toContain("Waiting");
    expect(document.querySelector("[data-accounts]")?.textContent).toContain("Waiting for Notion");
    await act(async () => { button("Cancel")!.click(); });
    expect(calls.cancelled).toBe(1);
  });

  it("adds another account by name, keeping the first as every bot's own", async () => {
    await mount([{ name: "notion", signedIn: true, stale: false }]);
    await act(async () => { document.querySelector<HTMLButtonElement>("[data-add-account]")!.click(); });
    await act(async () => { type(document.querySelector<HTMLInputElement>("[data-accounts] input")!, "Work"); });
    await act(async () => { button("Continue")!.click(); });
    await flush();
    expect(calls.add).toEqual(["Work"]);
    expect(choices.defaults).toEqual({ "mcp-notion": "notion" });
  });

  it("with two working accounts, names each and lets each bot pick one", async () => {
    choices.defaults["mcp-notion"] = "notion";
    await mount([{ name: "notion", signedIn: true, stale: false }, { name: "notion-2", account: "Work", signedIn: true, stale: false }]);
    expect(pick("Nova").textContent).toBe("Notion");
    await act(async () => { pick("Nova").click(); });
    expect(options().map((option) => option.textContent)).toEqual(["Notion", "Work"]);
    await act(async () => { options()[1]!.click(); });
    await flush();
    expect(choices.bots).toEqual({ nova: { "mcp-notion": "notion-2" } });
  });

  it.each(["notion", "notion-2"])("a server added under a disconnected one's name is no bot's pick, with %s for new bots", async (usual) => {
    const [first, work] = [{ name: "notion", signedIn: true, stale: false }, { name: "notion-2", account: "Work", signedIn: true, stale: false }];
    choices = { defaults: { "mcp-notion": usual }, bots: { nova: { "mcp-notion": "notion-2" } } };
    await mount([first, work]);
    expect(pick("Nova").textContent).toBe("Work");
    for (const _press of ["asks first", "disconnects"]) await act(async () => { button("Disconnect Work from Notion")!.click(); });
    await mount([first]);
    expect(document.body.textContent).not.toContain("Its account is gone");
    await mount([first, { ...work, account: "Shop" }]);
    expect(pick("Nova").textContent).toBe("Notion");
  });

  it("names a device whose bots' picks it could not read, and turns off the pick of a bot that is offline", async () => {
    choices = { defaults: { "mcp-notion": "notion" }, bots: {}, missingDevices: [{ id: "laptop-c", name: "laptop-c" }] };
    await mount([{ name: "notion", signedIn: true, stale: false }, { name: "notion-2", account: "Work", signedIn: true, stale: false }],
      [bot("nova", "Nova"), bot("juniper", "Juniper", { deviceOffline: true })]);
    expect(document.body.textContent).toContain("laptop-c can't be reached, so this may be incomplete.");
    expect([pick("Nova").disabled, pick("Juniper").disabled]).toEqual([false, true]);
    expect(pick("Juniper").textContent, "its pick is not known, so none is claimed").toBe("Offline");
  });
});
