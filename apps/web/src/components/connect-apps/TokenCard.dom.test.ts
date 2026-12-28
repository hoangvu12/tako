// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

const fixture = vi.hoisted(() => ({ api: vi.fn(), opened: [] as string[] }));
vi.mock("@/state/store", async (original) => ({ ...await original<typeof import("@/state/store")>(), api: fixture.api }));
vi.mock("@/lib/app-links", () => ({ openExternalLink: async (url: string) => { fixture.opened.push(url); } }));

import { TokenCard } from "./TokenCard";
import { useTokenApps } from "./use-token-apps";
import { forgetAnswers } from "@/state/server-data/kept-answers";

let root: Root;
let said: Array<string | null> = [];
const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 60)); });
const card = () => document.querySelector<HTMLElement>("[data-token-app]")!;
const button = (text: string) => [...card().querySelectorAll<HTMLButtonElement>("button")].find((one) => one.getAttribute("aria-label") === text || (one.querySelector("span:not([aria-hidden])") ?? one).textContent === text)!;
const steps = () => [...card().querySelectorAll<HTMLElement>("[data-guide-step]")].map((step) => `${step.dataset.guideStep}:${step.dataset.state}`);
const type = (input: HTMLInputElement, value: string) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
};
const status = (native: Record<string, boolean> = {}, accounts: unknown[] = []) => ({ accounts, native });

function Harness({ app, preferToken }: { app: string; preferToken?: boolean }) {
  return createElement(TokenCard, { app, tokens: useTokenApps(), say: (result) => { said.push(result); }, ...(preferToken ? { preferToken } : {}) });
}

async function mount(app: string, preferToken?: boolean) {
  root ??= createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => { root.render(createElement(Harness, { app, ...(preferToken ? { preferToken } : {}) })); });
  await flush();
}

beforeEach(() => {
  forgetAnswers();
  fixture.opened = [];
  said = [];
  fixture.api.mockReset();
});
afterEach(() => { act(() => root.unmount()); root = undefined!; document.body.innerHTML = ""; });

describe("a token app's guide", () => {
  it("walks through open, make, paste: each step ticks, and a checked token says it is connected", async () => {
    let accounts: unknown[] = [];
    fixture.api.mockImplementation(async (path: string, init?: { method?: string; body?: string }) => {
      if (path === "/api/app-tokens/notion" && init?.method === "POST") {
        expect(JSON.parse(init.body!)).toEqual({ fields: { token: "ntn_secret" } });
        accounts = [{ id: "a1", app: "notion", label: "Acme", server: "notion", via: "token", connectedAt: "2026-11-13T00:00:00Z" }];
      }
      return status({}, accounts);
    });
    await mount("notion");
    expect(steps()).toEqual(["open:current", "make:next", "paste:next"]);
    expect(card().querySelector("[data-guide-step='open']")?.textContent).toContain("Open Notion and sign in.");
    await act(async () => { button("Open Notion").click(); });
    expect(fixture.opened).toEqual(["https://www.notion.so/profile/integrations"]);
    expect(steps()).toEqual(["open:done", "make:current", "paste:next"]);
    expect(button("Connect").disabled, "nothing pasted yet").toBe(true);
    await act(async () => { type(card().querySelector<HTMLInputElement>('input[type="password"]')!, "ntn_secret"); });
    expect(steps()).toEqual(["open:done", "make:done", "paste:current"]);
    await act(async () => { card().querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    await flush();
    expect(card().textContent).toContain("Acme");
    expect(card().querySelector("[data-guide-finished]")?.textContent).toBe("Notion is connected. Your bots can use it now.");
    expect(card().querySelector("form"), "the guide folds away once connected").toBeNull();
  });

  it("says why a token was refused", async () => {
    fixture.api.mockImplementation(async (_path: string, init?: { method?: string }) => {
      if (init?.method === "POST") throw new Error("The app didn't accept this token. Check it and try again.");
      return status();
    });
    await mount("clickup");
    await act(async () => { type(card().querySelector<HTMLInputElement>('input[type="password"]')!, "pk_bad"); });
    await act(async () => { card().querySelector("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })); });
    await flush();
    expect(card().querySelector('[role="alert"]')?.textContent).toBe("The app didn't accept this token. Check it and try again.");
  });

  it("signs in to Google Drive with a code: shows it and opens Google's page", async () => {
    fixture.api.mockImplementation(async (path: string) => {
      if (path === "/api/app-tokens/googledrive/device") return { handle: "h".repeat(32), userCode: "ABCD-EFGH", verificationUrl: "https://www.google.com/device", expiresIn: 1800, interval: 5 };
      return status({ googledrive: true });
    });
    await mount("googledrive");
    expect(card().querySelector("form"), "Drive has no token to paste").toBeNull();
    await act(async () => { button("Sign in with Google Drive").click(); });
    await flush();
    expect(steps()).toEqual(["sign-in:done", "code:current"]);
    expect(card().querySelector("[data-device-code]")?.textContent).toBe("ABCD-EFGH");
    button("Open Google Drive").click();
    expect(fixture.opened).toEqual(["https://www.google.com/device"]);
  });

  it("offers GitHub's sign-in first when this build has it, the token steps when the page picks them, as its other ways do", async () => {
    fixture.api.mockImplementation(async () => status({ github: true }));
    await mount("github");
    expect(steps()).toEqual(["sign-in:current", "finish:next"]);
    await mount("github", true);
    expect(steps()).toEqual(["open:current", "make:next", "paste:next"]);
  });

  it("opens a browser sign-in's page right away, since it has no code to read", async () => {
    fixture.api.mockImplementation(async (path: string) => path === "/api/app-tokens/github/device"
      ? { handle: "h".repeat(32), verificationUrl: "https://github.com/login/oauth/authorize?x=1", expiresIn: 900, interval: 2 }
      : status({ github: true }));
    await mount("github");
    await act(async () => { button("Sign in with GitHub").click(); });
    await flush();
    expect(fixture.opened).toEqual(["https://github.com/login/oauth/authorize?x=1"]);
    expect(steps()).toEqual(["sign-in:done", "finish:current"]);
  });

  it("says what the bots use next before it disconnects an account, and what is left to do at the app after", async () => {
    let accounts = ["Acme", "Side job"].map((label, index) => ({ id: `${index}`.repeat(16), app: "notion", label, server: `notion-${index}`, via: "token", connectedAt: "2026-11-13T00:00:00Z" }));
    fixture.api.mockImplementation(async (path: string, init?: { method?: string }) => {
      if (init?.method === "DELETE") accounts = accounts.filter((account) => !path.endsWith(account.id));
      return status({}, accounts);
    });
    await mount("notion");
    const press = async (name: string) => { await act(async () => { button(name).click(); }); await flush(); };
    await press("Disconnect Acme");
    expect(card().textContent).toContain("Bots on it use Side job from now on.");
    expect(said).toEqual([]);
    await press("Disconnect Acme");
    expect(card().textContent).not.toContain("Acme");
    expect(said).toEqual(["Also delete the key at Notion."]);
    await press("Disconnect Side job");
    expect(card().textContent).toContain("Bots can't use it until you connect one again.");
  });

  it("marks a refused account, and signs in again in its place with replaces", async () => {
    let accounts: unknown[] = [{ id: "a1a1a1a1a1a1a1a1", app: "notion", label: "Acme", server: "notion", via: "device", connectedAt: "2026-11-13T00:00:00Z", needsReconnect: true }];
    const posted: unknown[] = [];
    fixture.api.mockImplementation(async (path: string, init?: { method?: string; body?: string }) => {
      if (path === "/api/app-tokens/notion/device" && init?.method === "POST") {
        posted.push(JSON.parse(init.body!));
        return { handle: "h".repeat(32), verificationUrl: "https://api.notion.com/v1/oauth/authorize?x=1", expiresIn: 900, interval: 1 };
      }
      if (path.startsWith("/api/app-tokens/device/")) {
        accounts = [{ id: "b2b2b2b2b2b2b2b2", app: "notion", label: "Acme", server: "notion", via: "device", connectedAt: "2026-11-13T01:00:00Z" }];
        return { status: "connected", account: accounts[0] };
      }
      return status({ notion: true }, accounts);
    });
    await mount("notion");
    expect(card().textContent).toContain("Sign-in ran out, so bots can't use it.");
    await act(async () => { button("Sign in again to Notion as Acme").click(); });
    await flush();
    expect(posted).toEqual([{ replaces: "a1a1a1a1a1a1a1a1" }]);
    expect(fixture.opened).toEqual(["https://api.notion.com/v1/oauth/authorize?x=1"]);
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 1_100)); });
    await flush();
    expect(card().textContent).not.toContain("Sign-in ran out");
    expect(button("Sign in again to Notion as Acme")).toBeUndefined();
  });
});

it("disconnecting the account that was being signed in again doesn't say the app is connected", async () => {
  let accounts = [
    { id: "a1a1a1a1a1a1a1a1", app: "notion", label: "Acme", server: "notion", via: "token", connectedAt: "2026-11-13T00:00:00Z", needsReconnect: true },
    { id: "b2b2b2b2b2b2b2b2", app: "notion", label: "Side job", server: "notion-2", via: "token", connectedAt: "2026-11-13T00:00:00Z" },
  ];
  fixture.api.mockImplementation(async (path: string, init?: { method?: string }) => {
    if (init?.method === "DELETE") accounts = accounts.filter((account) => !path.endsWith(account.id));
    return status({}, accounts);
  });
  await mount("notion");
  const press = async (name: string) => { await act(async () => { button(name).click(); }); await flush(); };
  await press("Sign in again to Notion as Acme");
  await press("Disconnect Acme");
  await press("Disconnect Acme");
  expect(card().textContent).not.toContain("Acme");
  expect(card().querySelector("[data-guide-finished]")).toBeNull();
});

describe("a sign-in with a code, while Tako waits for it", () => {
  const start = { handle: "h".repeat(32), userCode: "ABCD-EFGH", verificationUrl: "https://www.google.com/device", expiresIn: 1800, interval: 0.01 };
  const drive = { id: "d1d1d1d1d1d1d1d1", app: "googledrive", label: "ada@acme.test", server: "drive", via: "device", connectedAt: "2026-11-13T00:00:00Z" };
  const see = (check: () => void) => vi.waitFor(async () => { await act(async () => {}); check(); });
  const signInPressed = () => act(async () => { button("Sign in with Google Drive").click(); });
  const code = () => card().querySelector("[data-device-code]")?.textContent;

  it("asks no more once cancelled, even when a check was already on its way", async () => {
    const asked = { first: 0, second: 0 };
    let answerFirst!: (poll: unknown) => void;
    const starts = [{ ...start, handle: "first" }, { ...start, handle: "second", userCode: "WXYZ-2345" }];
    fixture.api.mockImplementation(async (path: string) => {
      if (path === "/api/app-tokens/googledrive/device") return starts.shift();
      if (path.endsWith("/device/first")) { asked.first += 1; return new Promise((resolve) => { answerFirst = resolve; }); }
      if (path.endsWith("/device/second")) { asked.second += 1; return { status: "waiting" }; }
      return status({ googledrive: true });
    });
    await mount("googledrive");
    await signInPressed();
    await see(() => expect(asked.first).toBe(1));
    await act(async () => { button("Cancel").click(); });
    expect(steps()).toEqual(["sign-in:current", "finish:next"]);
    await signInPressed();
    await see(() => expect(code()).toBe("WXYZ-2345"));
    await act(async () => { answerFirst({ status: "waiting" }); });
    const before = asked.second;
    await see(() => expect(asked.second).toBeGreaterThan(before + 3));
    expect(asked.first).toBe(1);
  });

  it("asks for nothing more when the sign-in succeeds after Cancel", async () => {
    let finish: ((poll: unknown) => void) | undefined;
    let lists = 0;
    fixture.api.mockImplementation(async (path: string) => {
      if (path === "/api/app-tokens/googledrive/device") return start;
      if (path.startsWith("/api/app-tokens/device/")) return new Promise((resolve) => { finish = resolve; });
      lists += 1;
      return status({ googledrive: true });
    });
    await mount("googledrive");
    const listsBefore = lists;
    await signInPressed();
    await see(() => expect(finish).toBeDefined());
    await act(async () => { button("Cancel").click(); });
    await act(async () => { finish!({ status: "connected", account: drive }); });
    await signInPressed();
    await see(() => expect(code()).toBe("ABCD-EFGH"));
    expect(lists).toBe(listsBefore);
  });

  it("shows only the newer sign-in when an older one is refused late", async () => {
    const begun: Array<{ resolve: (started: unknown) => void; reject: (cause: Error) => void }> = [];
    fixture.api.mockImplementation(async (path: string) => {
      if (path === "/api/app-tokens/googledrive/device") return new Promise((resolve, reject) => { begun.push({ resolve, reject }); });
      return path.startsWith("/api/app-tokens/device/") ? { status: "waiting" } : status({ googledrive: true });
    });
    await mount("googledrive");
    await signInPressed();
    await signInPressed();
    await act(async () => { begun[0]!.reject(new Error("Google is busy.")); });
    await act(async () => { begun[1]!.resolve(start); });
    await see(() => expect(code()).toBe("ABCD-EFGH"));
    expect(card().textContent).not.toContain("Google is busy.");
  });

  it("asks for the list again when it can't be read right after the sign-in", async () => {
    let signedIn = false;
    let failedOnce = false;
    fixture.api.mockImplementation(async (path: string) => {
      if (path === "/api/app-tokens/googledrive/device") return start;
      if (path.startsWith("/api/app-tokens/device/")) { signedIn = true; return { status: "connected", account: drive }; }
      if (signedIn && !failedOnce) { failedOnce = true; throw new Error("no answer"); }
      return status({ googledrive: true }, signedIn ? [drive] : []);
    });
    await mount("googledrive");
    await signInPressed();
    await see(() => expect(card().textContent).toContain("ada@acme.test"));
    expect(failedOnce).toBe(true);
  });
});
