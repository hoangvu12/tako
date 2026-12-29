// @vitest-environment happy-dom
import { act, createElement, useReducer } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { publishLiveFrame } from "@/lib/live-events";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState, reducer, type AppState, type InstanceInfo } from "@/state/store";
import { PlatformContext, webPlatform } from "../platform";
import { PermissionsPage } from "./PermissionsPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const devices = [["studio", "Studio PC", true, true], ["laptop", "Travel laptop", false, true], ["attic", "Attic server", false, false]] as const;
const listed = devices.map(([id, name, self, online]) => ({ id, name, self, online, alwaysOn: false, platform: "win32" as const }));

let root: Root;
let may: Record<string, string>;
let sent: unknown[];
let down: string[];
beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  [may, sent, down] = [{ studio: "ask", laptop: "always" }, [], []];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (down.includes(path)) return Response.json({ error: "down" }, { status: 500 });
    if (path === "/api/devices") return Response.json({ tailnet: true, devices: listed });
    if (path === "/api/config" && init?.method === "PATCH") {
      const body = JSON.parse(String(init.body));
      sent.push({ path, body });
      return Response.json(body);
    }
    if (!path.startsWith("/api/computer-use/")) return Response.json({});
    const id = path.split("/").at(-1)!;
    if (init?.method === "PUT") {
      sent.push({ path, body: JSON.parse(String(init.body)) });
      may[id] = JSON.parse(String(init.body)).may;
    }
    return Response.json({ unavailable: null, may: may[id] });
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => { act(() => root.unmount()); document.body.replaceChildren(); delete document.documentElement.dataset.mobileApp; vi.unstubAllGlobals(); });

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
function Page({ start }: { start: AppState }) {
  const [state, dispatch] = useReducer(reducer, start);
  const value = { state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  return createElement(BotEditorStore, { value, children: createElement(PermissionsPage, { onClose: () => {} }) });
}
const show = async (start: AppState) => {
  await act(async () => root.render(createElement(PlatformContext, { value: { ...webPlatform(), native: false, kind: "web" } }, createElement(Page, { start }))));
  await settle();
};
const button = (words: string) => [...document.querySelectorAll("button")].find((one) => one.textContent?.includes(words));
const press = async (words: string) => {
  await act(async () => button(words)!.click());
  await settle();
};

it("picks the checking model on the model picker's own page", async () => {
  document.documentElement.dataset.mobileApp = "";
  const hermes = {
    instanceId: "hermes", driverKind: "hermesAgent", displayName: "Hermes", quickCheckModel: "quick", snapshot: { state: "available", authenticated: true },
    models: { default: "big", options: [{ id: "big", label: "Hermes Big" }, { id: "quick", label: "Hermes Quick" }] },
  } as unknown as InstanceInfo;
  await show({ ...initialState, instances: [hermes] });
  const row = () => document.querySelector('button[aria-label^="Checking model: "]')!;
  expect(row().textContent).toContain("Automatic");
  await act(async () => (row() as HTMLElement).click());
  await settle();
  const pushed = document.querySelector('[role="dialog"][aria-label="Checking model"]')!;
  await act(async () => pushed.querySelector<HTMLElement>('button[aria-label^="Hermes Quick"]')!.click());
  await settle();
  expect(sent).toEqual([{ path: "/api/config", body: { permissions: { checkingModel: { instanceId: "hermes", model: "quick" } } } }]);
  expect(row().getAttribute("aria-label")).toBe("Checking model: Hermes Quick");
  expect(row().textContent).toContain("Quick");
  expect(row().textContent).not.toContain("Hermes Quick");
});

it("lists each computer with its choice, saves a new one from the computer's own page, and offers none for a computer that is off", async () => {
  await show(initialState);
  expect([button("Studio PC")?.textContent, button("Travel laptop")?.textContent]).toEqual([expect.stringContaining("Ask every time"), expect.stringContaining("Always allow")]);
  expect(document.body.textContent).toContain("Attic server");
  expect(button("Attic server")).toBeUndefined();

  await press("Travel laptop");
  expect(button("Always allow")!.getAttribute("aria-checked")).toBe("true");
  await press("Never allow");
  expect(sent).toEqual([{ path: "/api/computer-use/laptop", body: { may: "never" } }]);
  expect(button("Never allow")!.getAttribute("aria-checked")).toBe("true");
});

it.each(["/api/devices", "/api/computer-use/studio"])("says that the computers could not be loaded when %s fails, and loads them with Try again", async (path) => {
  down = [path];
  await show(initialState);
  expect(document.body.textContent).toContain("Couldn't load this.");
  down = [];
  await press("Try again");
  expect(document.body.textContent).not.toContain("Couldn't load this.");
  expect(button("Studio PC")?.textContent).toContain("Ask every time");
});

it("says that a computer's choice could not be read anew, and shows the new one with Try again", async () => {
  await show(initialState);
  expect(button("Travel laptop")?.textContent).toContain("Always allow");
  may.laptop = "never";
  down = ["/api/computer-use/laptop"];
  await act(async () => publishLiveFrame({ kind: "list.changed", list: "computer-permissions" }));
  await vi.waitFor(async () => { await settle(); expect(document.body.textContent).toContain("Couldn't load this."); });
  expect(document.body.textContent).not.toContain("Always allow");
  expect(button("Studio PC")?.textContent).toContain("Ask every time");
  down = [];
  await press("Try again");
  expect(document.body.textContent).not.toContain("Couldn't load this.");
  expect(button("Travel laptop")?.textContent).toContain("Never allow");
});
