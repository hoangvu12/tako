// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { MobileConnectionRecord } from "../../../../../packages/shared/mobile-link";
import { installSystemDialogs } from "@/lib/system-dialog";
import { installSystemMenu } from "@/lib/system-menu";
import { PlatformContext, webPlatform, type MobilePlatform } from "../platform";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/state/store", async (original) => ({
  ...await original<typeof import("@/state/store")>(),
  useStore: () => ({
    state: { connected: true, notifications: [], bots: [], config: { profile: { name: "Karol" } } },
    dispatch: vi.fn(),
  }),
}));

import { SettingsSheet } from "./SettingsSheet";

const record = (id: string, label: string, extra: Partial<MobileConnectionRecord> = {}): MobileConnectionRecord => ({
  id, environmentId: `env-${id}`, label, transport: "https", origin: `https://${id}.example.test`,
  sessionRef: `token.${id}`, deviceId: `dev-${id}`,
  capabilities: {} as MobileConnectionRecord["capabilities"], addedAt: 1, lastUsedAt: 1, ...extra,
});

let host: HTMLDivElement;
let root: Root;
let prefs: Map<string, string>;
let secrets: Map<string, string>;
let platform: MobilePlatform;
let fetchSpy: ReturnType<typeof vi.spyOn>;

function makePlatform(records: MobileConnectionRecord[], activeId: string) {
  prefs = new Map([
    ["tako.mobile.connections.v1", JSON.stringify(records)],
    ["tako.mobile.active.v1", activeId],
  ]);
  secrets = new Map(records.map((entry) => [entry.sessionRef, `secret-${entry.id}`]));
  platform = {
    ...webPlatform(),
    native: false,
    kind: "web",
    prefs: {
      get: async (key) => prefs.get(key) ?? null,
      set: async (key, value) => { prefs.set(key, value); },
      remove: async (key) => { prefs.delete(key); },
    },
    secrets: {
      get: async (key) => secrets.get(key) ?? null,
      set: async (key, value) => { secrets.set(key, value); },
      remove: async (key) => { secrets.delete(key); },
    },
  };
}

async function mountSettings() {
  await act(async () => {
    root.render(
      createElement(
        PlatformContext,
        { value: platform },
        createElement(
          "div",
          { className: "tako-mobile" },
          createElement(SettingsSheet, {
            sheet: { kind: "settings" },
            open: true,
            onClose: vi.fn(),
            onOpenSheet: vi.fn(),
            onOpenChat: vi.fn(),
          }),
        ),
      ),
    );
  });
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
}

beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  installSystemMenu(null);
  installSystemDialogs(null);
  fetchSpy = vi.spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}", { status: 200 }));
});

afterEach(() => {
  fetchSpy.mockRestore();
  installSystemMenu(null);
  installSystemDialogs(null);
  act(() => root.unmount());
  host.remove();
});

const moreButtons = () => [...host.querySelectorAll<HTMLButtonElement>("button[aria-label^='More options for']")];
const menuRow = (key: string) => document.querySelector<HTMLElement>(`[role=menuitem][data-menu-key=${key}]`)!;
const tick = () => act(async () => {});

describe("Settings Computers row 3-dots menu", () => {
  it("opens the popover menu and renames a linked computer on the phone", async () => {
    const mac = record("mac", "MacBook-Pro-Karol-3.local");
    makePlatform([mac], "mac");

    await mountSettings();
    expect(host.querySelector("[data-testid='mobile-place']")?.textContent).toContain("MacBook-Pro-Karol-3.local");

    const trigger = moreButtons()[0]!;
    expect(trigger.getAttribute("aria-label")).toBe("More options for MacBook-Pro-Karol-3.local");

    await act(async () => { trigger.click(); });
    await tick();
    const renameItem = menuRow("rename");
    expect(renameItem.textContent).toContain("Rename");
    expect(menuRow("remove").textContent).toContain("Remove connection");

    await act(async () => { renameItem.click(); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });

    const input = host.querySelector<HTMLInputElement>("[data-name-input]")!;
    expect(input).not.toBeNull();
    expect(input.value).toBe("MacBook-Pro-Karol-3.local");

    await act(async () => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
      setter.call(input, "Karol's MacBook");
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const save = host.querySelector<HTMLButtonElement>("[data-name-save]")!;
    await act(async () => { save.click(); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });

    const saved = JSON.parse(prefs.get("tako.mobile.connections.v1")!) as MobileConnectionRecord[];
    expect(saved[0]!.label).toBe("Karol's MacBook");
    expect(host.querySelector("[data-testid='mobile-place']")?.textContent).toContain("Karol's MacBook");
  });

  it("removes an inactive linked computer through the 3-dots menu without reloading the page", async () => {
    const mac = record("mac", "Studio Mac");
    const oldBox = record("old", "Old Linux Box");
    makePlatform([mac, oldBox], "mac");
    await mountSettings();
    const buttons = moreButtons();
    expect(buttons).toHaveLength(2);

    await act(async () => { buttons[1]!.click(); });
    await tick();
    const removeItem = menuRow("remove");
    await act(async () => { removeItem.click(); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });

    const question = document.querySelector<HTMLElement>("[role=alertdialog]")!;
    expect(question.textContent).toContain("Remove Old Linux Box from this phone?");
    const confirm = [...question.querySelectorAll("button")].find((button) => button.textContent === "Remove")!;
    await act(async () => { confirm.click(); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });

    const saved = JSON.parse(prefs.get("tako.mobile.connections.v1")!) as MobileConnectionRecord[];
    expect(saved.map((one) => one.id)).toEqual(["mac"]);
    expect([...host.querySelectorAll("[data-testid='mobile-place']")].map((el) => el.textContent)).toEqual(["Studio MacOnline"]);
  });

  it("offers no menu while a computer is being removed, and the next one can be removed after it", async () => {
    makePlatform([record("mac", "Studio Mac"), record("old", "Old Linux Box"), record("attic", "Attic PC")], "mac");
    const asked: string[] = [];
    installSystemDialogs({
      alert: async ({ title }) => { asked.push(title); return "confirm"; },
      form: async () => ({ saved: false }),
    });
    let firstIsRemoved = () => {};
    const firstAnswer = new Promise<Response>((answer) => { firstIsRemoved = () => answer(new Response("{}")); });
    fetchSpy.mockImplementation((url: RequestInfo | URL) => String(url).includes("dev-old") ? firstAnswer : Promise.resolve(new Response("{}")));
    const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 250)); });
    const openMenuOf = async (name: string) => {
      await act(async () => { moreButtons().find((button) => button.getAttribute("aria-label")!.endsWith(name))!.click(); });
      await tick();
    };
    const remove = async (name: string) => {
      await openMenuOf(name);
      await act(async () => { menuRow("remove").click(); });
      await settle();
    };
    await mountSettings();

    await remove("Old Linux Box");
    await openMenuOf("Attic PC");
    expect(menuRow("remove")).toBeNull();

    firstIsRemoved();
    await settle();
    await remove("Attic PC");
    expect(asked).toEqual(["Remove Old Linux Box from this phone?", "Remove Attic PC from this phone?"]);
    const saved = JSON.parse(prefs.get("tako.mobile.connections.v1")!) as MobileConnectionRecord[];
    expect(saved.map((one) => one.id)).toEqual(["mac"]);
  });

  it("closes the menu on Escape, and the rename page clears the name and disables Save when blank", async () => {
    const mac = record("mac", "Studio Mac");
    makePlatform([mac], "mac");

    await mountSettings();
    const button = moreButtons()[0]!;
    await act(async () => { button.click(); });
    await tick();
    expect(button.getAttribute("aria-expanded")).toBe("true");
    await act(async () => { document.querySelector("[role=menu]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true, cancelable: true })); });
    expect(button.getAttribute("aria-expanded")).toBe("false");
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 200)); });
    expect(document.querySelector("[role=menu]")).toBeNull();

    await act(async () => { button.click(); });
    await tick();
    await act(async () => { menuRow("rename").click(); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });

    await act(async () => { host.querySelector<HTMLButtonElement>("button[aria-label='Clear name']")!.click(); });
    const input = host.querySelector<HTMLInputElement>("[data-name-input]")!;
    const save = host.querySelector<HTMLButtonElement>("[data-name-save]")!;
    expect(input.value).toBe("");
    expect(save.disabled).toBe(true);
  });
});
