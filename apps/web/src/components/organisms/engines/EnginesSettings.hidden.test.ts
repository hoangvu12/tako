// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { typeInto } from "@/testing/type-into";
import { forgetAnswers } from "@/state/server-data/kept-answers";

const fixture = vi.hoisted(() => ({
  instances: [] as Array<Record<string, unknown>>,
  hidden: [] as Array<{ instanceId: string; displayName: string; removable?: boolean }>,
  calls: [] as Array<{ path: string; body?: unknown; method?: string }>,
  refresh: vi.fn(),
  dispatch: vi.fn(),
  apiReply: null as ((path: string, body?: unknown) => unknown) | null,
}));
vi.mock("@/state/store", async (original) => ({
  ...await original<typeof import("@/state/store")>(),
  useStore: () => ({ state: { instances: fixture.instances, bots: [] }, dispatch: fixture.dispatch, refreshInstances: fixture.refresh, refreshModels: vi.fn() }),
  api: async (path: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    fixture.calls.push({ path, ...(body !== undefined ? { body } : {}), ...(init?.method === "DELETE" ? { method: "DELETE" } : {}) });
    if (fixture.apiReply) {
      const custom = fixture.apiReply(path, body);
      if (custom !== undefined) return custom;
    }
    if (path === "/api/instances/hidden") return { instances: fixture.hidden };
    fixture.hidden = [];
    return { instances: [] };
  },
}));

const { DisconnectProvider, FoundProvider } = await import("./ProviderConnection");
const { HiddenEngines } = await import("./HiddenEngines");
const instance = (extra: object) => ({ instanceId: "grok", driverKind: "grok", displayName: "Grok", snapshot: { state: "available", authenticated: true }, models: { default: "m", options: [] }, ...extra }) as never;

let root: Root;
let host: HTMLElement;
const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((done) => setTimeout(done, 0)); };
beforeEach(() => {
  forgetAnswers();
  fixture.instances = [];
  fixture.calls = [];
  fixture.apiReply = null;
  fixture.refresh.mockReset();
  fixture.dispatch.mockReset();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => { flushSync(() => root.unmount()); host.remove(); });

describe("disconnected providers in Settings", () => {
  it("shows nothing while no provider is hidden", async () => {
    fixture.hidden = [];
    flushSync(() => root.render(createElement(HiddenEngines)));
    await settle();
    expect(host.querySelector("[data-hidden-engines]")).toBeNull();
  });

  it("lists disconnected providers as rows under their own label, and reconnects one with a click", async () => {
    fixture.hidden = [{ instanceId: "hermes", displayName: "Hermes" }, { instanceId: "pi", displayName: "pi" }];
    flushSync(() => root.render(createElement(HiddenEngines)));
    await settle();
    const list = host.querySelector("[data-hidden-engines]")!;
    expect(list.querySelector("[data-settings-heading]")!.textContent).toBe("Disconnected (2)");
    expect(list.textContent).toContain("Hermes");
    flushSync(() => host.querySelector<HTMLButtonElement>('[data-unhide-engine="hermes"]')!.click());
    await settle();
    expect(fixture.calls).toContainEqual({ path: "/api/instances/hermes", body: { hidden: false } });
    expect(fixture.refresh).toHaveBeenCalled();
  });

  it("removes a disconnected provider the person added, after asking; a built-in one can only come back", async () => {
    fixture.hidden = [{ instanceId: "hermes", displayName: "Hermes" }, { instanceId: "openai-compat-lab", displayName: "Lab", removable: true }];
    flushSync(() => root.render(createElement(HiddenEngines)));
    await settle();
    expect(host.querySelector('[data-remove-engine="hermes"]')).toBeNull();
    flushSync(() => host.querySelector<HTMLButtonElement>('[data-remove-engine="openai-compat-lab"]')!.click());
    await settle();
    expect(fixture.calls.some((call) => call.method === "DELETE")).toBe(false);
    const confirm = [...document.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Remove" && !button.hasAttribute("data-remove-engine"))!;
    flushSync(() => confirm.click());
    await settle();
    expect(fixture.calls).toContainEqual({ path: "/api/instances/openai-compat-lab", method: "DELETE" });
    expect(host.textContent).not.toContain("Lab");
    expect(fixture.refresh).toHaveBeenCalled();
  });
});

describe("a provider found on this computer", () => {
  it("says so and turns on with Use it; a chosen one shows nothing", async () => {
    flushSync(() => root.render(createElement(FoundProvider, { instance: instance({}) })));
    expect(host.textContent).toBe("");
    flushSync(() => root.render(createElement(FoundProvider, { instance: instance({ found: true }) })));
    expect(host.textContent).toContain("Found on this computer");
    flushSync(() => host.querySelector<HTMLButtonElement>('[data-use-found="grok"]')!.click());
    await settle();
    expect(fixture.calls).toContainEqual({ path: "/api/instances/grok", body: { chosen: true } });
    expect(fixture.refresh).toHaveBeenCalled();
  });
});

describe("disconnecting a provider", () => {
  it("asks first, then leaves it out of every list", async () => {
    flushSync(() => root.render(createElement(DisconnectProvider, { instance: instance({}) })));
    const button = host.querySelector<HTMLButtonElement>('[data-disconnect-engine="grok"]')!;
    expect(button.getAttribute("aria-label")).toBe("Disconnect Grok");
    flushSync(() => button.click());
    expect(fixture.calls).toEqual([]);
    const confirm = [...document.querySelectorAll<HTMLButtonElement>("button")].find((button) => button.textContent === "Disconnect" && !button.hasAttribute("data-disconnect-engine"))!;
    expect(document.body.textContent).toContain("Disconnect Grok?");
    expect(document.querySelector("[data-confirm-alternative]")).toBeNull();
    flushSync(() => confirm.click());
    await settle();
    expect(fixture.calls).toEqual([{ path: "/api/instances/grok", body: { hidden: true } }]);
  });

  const confirmButton = (label: string) => [...document.querySelectorAll<HTMLButtonElement>("button")]
    .find((button) => button.textContent === label && !button.hasAttribute("data-disconnect-engine"))!;

  it("offers to hide an AI that isn't installed, never to disconnect it, and then leaves it out of every list", async () => {
    flushSync(() => root.render(createElement(DisconnectProvider, { instance: instance({ snapshot: { state: "unavailable", reason: "Grok isn't installed" } }) })));
    expect(host.textContent).toContain("Hide Grok");
    expect(host.textContent).not.toContain("Disconnect");
    flushSync(() => host.querySelector<HTMLButtonElement>('[data-disconnect-engine="grok"]')!.click());
    expect(document.body.textContent).toContain("Hide Grok?");
    flushSync(() => confirmButton("Hide").click());
    await settle();
    expect(fixture.calls).toEqual([{ path: "/api/instances/grok", body: { hidden: true } }]);
  });

  it("signs out first where Tako can, so the signed-in app cannot bring it back", async () => {
    flushSync(() => root.render(createElement(DisconnectProvider, { instance: instance({ authentication: { method: "device-code", signOut: true } }) })));
    flushSync(() => host.querySelector<HTMLButtonElement>('[data-disconnect-engine="grok"]')!.click());
    expect(document.body.textContent).toContain("the Tako app signs out of Grok");
    flushSync(() => confirmButton("Disconnect").click());
    await settle();
    expect(fixture.calls.map((call) => call.path)).toEqual(["/api/instances/grok/auth/sign-out", "/api/instances/grok"]);
    expect(fixture.calls[1]).toEqual({ path: "/api/instances/grok", body: { hidden: true } });
  });

  it("keeps the sign-in when asked and only hides the provider", async () => {
    flushSync(() => root.render(createElement(DisconnectProvider, { instance: instance({ authentication: { method: "device-code", signOut: true } }) })));
    flushSync(() => host.querySelector<HTMLButtonElement>('[data-disconnect-engine="grok"]')!.click());
    flushSync(() => confirmButton("Keep sign-in").click());
    await settle();
    expect(fixture.calls).toEqual([{ path: "/api/instances/grok", body: { hidden: true } }]);
  });
});

describe("a provider's own page in Settings", () => {
  it("goes back to the list, once, when its provider is disconnected under it", async () => {
    const { SubPageContext } = await import("@/components/molecules/sub-page");
    const { EnginesSettings } = await import("./EnginesSettings");
    const back = vi.fn();
    const page = () => createElement(SubPageContext.Provider, { value: { at: "engine:claude", open: () => {}, back: () => back() } }, createElement(EnginesSettings));
    flushSync(() => root.render(page()));
    flushSync(() => root.render(page()));
    await settle();
    expect(back).toHaveBeenCalledTimes(1);
    expect(host.querySelector("[data-simple-engine]")).toBeNull();
  });

  it("opens a newly added Antigravity account's page and starts Google sign-in right away", async () => {
    const { SubPageContext } = await import("@/components/molecules/sub-page");
    const { EnginesSettings } = await import("./EnginesSettings");
    const primary = {
      instanceId: "antigravity", driverKind: "antigravityAgent", displayName: "Antigravity", cliDefault: "agy",
      snapshot: { state: "available", authenticated: true, account: { email: "primary@example.test" } },
      models: { default: "gemini", options: [] },
      authentication: { method: "paste-code", signOut: true },
      install: { managed: { label: "Install official Antigravity", downloadBytes: 1024 } },
    };
    const added = {
      instanceId: "antigravity-college", driverKind: "antigravityAgent", displayName: "College", cliDefault: "agy",
      snapshot: { state: "available", authenticated: false },
      models: { default: "gemini", options: [] },
      authentication: { method: "paste-code", signOut: true },
      install: { managed: { label: "Install official Antigravity", downloadBytes: 1024 } },
    };
    fixture.instances = [primary];
    const openExternal = vi.fn(async () => {});
    const writeText = vi.spyOn(navigator.clipboard, "writeText").mockResolvedValue(undefined);
    const previousDesktop = (window as unknown as { takoDesktop?: unknown }).takoDesktop;
    (window as unknown as { takoDesktop?: unknown }).takoDesktop = { openExternal };
    fixture.apiReply = (path) => {
      if (path === "/api/instances/antigravity-accounts") {
        fixture.instances = [primary, added];
        return { instanceId: added.instanceId, instances: fixture.instances };
      }
      if (path === "/api/instances/antigravity-college/auth/start") {
        return { auth: { phase: "waiting", flowId: "flow-1", authorizationUrl: "https://accounts.google.com/o/oauth2/auth?client_id=test" } };
      }
      return undefined;
    };

    try {
      let currentAt: string | undefined = "engine:antigravity";
      const opened: Array<{ id: string; title: string }> = [];
      const renderAt = () => createElement(
        SubPageContext.Provider,
        {
          value: {
            at: currentAt,
            open: (id, title) => {
              opened.push({ id, title });
              currentAt = id;
            },
            back: () => { currentAt = undefined; },
          },
        },
        createElement(EnginesSettings),
      );

      flushSync(() => root.render(renderAt()));
      expect(host.textContent).toContain("primary@example.test");
      expect(host.textContent).not.toContain("Claude connected");

      flushSync(() => host.querySelector<HTMLButtonElement>('[data-add-account-row="/api/instances/antigravity-accounts"]')!.click());
      const input = document.querySelector<HTMLInputElement>('[data-add-account="/api/instances/antigravity-accounts"] input')!;
      typeInto(input, "College");
      const submit = document.querySelector<HTMLButtonElement>('[data-panel-modal="add-account"] button[type="submit"]')!;
      flushSync(() => submit.click());
      await settle();

      expect(fixture.calls).toContainEqual({
        path: "/api/instances/antigravity-accounts",
        body: { displayName: "College", sourceInstanceId: "antigravity" },
      });
      expect(opened).toEqual([{ id: "engine:antigravity-college", title: "College" }]);

      flushSync(() => root.render(renderAt()));
      await settle();

      expect(fixture.calls).toContainEqual({ path: "/api/instances/antigravity-college/auth/start" });
      expect(openExternal).not.toHaveBeenCalled();
      expect(host.textContent).toContain("Sign in to College");
      expect(host.textContent).toContain("Open in browser");
      expect(host.textContent).toContain("Copy link");
      expect(host.textContent).not.toContain("Sign in to Claude");
      expect(host.textContent).not.toContain("Found on this computer");

      flushSync(() => host.querySelector<HTMLButtonElement>("[data-antigravity-copy-link]")!.click());
      await settle();
      expect(writeText).toHaveBeenCalledWith("https://accounts.google.com/o/oauth2/auth?client_id=test");
      expect(host.querySelector("[data-antigravity-copy-link]")?.textContent).toBe("Copied");
      expect(openExternal).not.toHaveBeenCalled();

      flushSync(() => host.querySelector<HTMLButtonElement>("[data-antigravity-open]")!.click());
      await settle();
      expect(openExternal).toHaveBeenCalledWith("https://accounts.google.com/o/oauth2/auth?client_id=test");
    } finally {
      (window as unknown as { takoDesktop?: unknown }).takoDesktop = previousDesktop;
    }
  });
});
