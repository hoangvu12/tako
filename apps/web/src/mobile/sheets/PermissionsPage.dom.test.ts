// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { noteDevices } from "@/lib/devices";
import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState } from "@/state/store";
import { PlatformContext, webPlatform } from "../platform";
import { PermissionsPage } from "./PermissionsPage";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const devices = [["studio", "Studio PC", true, true], ["laptop", "Travel laptop", false, true], ["attic", "Attic server", false, false]] as const;
const listed = devices.map(([id, name, self, online]) => ({ id, name, self, online, alwaysOn: false, platform: "win32" as const }));

let root: Root;
let may: Record<string, string>;
let sent: unknown[];
beforeEach(() => {
  setLocale("en");
  [may, sent] = [{ studio: "ask", laptop: "always" }, []];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (path === "/api/devices") return Response.json({ tailnet: true, devices: listed });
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
afterEach(() => { act(() => root.unmount()); document.body.replaceChildren(); noteDevices({ tailnet: true, devices: [] }); vi.unstubAllGlobals(); });

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 20)); });
const button = (words: string) => [...document.querySelectorAll("button")].find((one) => one.textContent?.includes(words));
const press = async (words: string) => {
  await act(async () => button(words)!.click());
  await settle();
};

it("lists each computer with its choice, saves a new one from the computer's own page, and offers none for a computer that is off", async () => {
  const value = { state: initialState, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  const page = createElement(PermissionsPage, { onClose: () => {} });
  await act(async () => root.render(createElement(PlatformContext, { value: { ...webPlatform(), native: false, kind: "web" } }, createElement(BotEditorStore, { value, children: page }))));
  await settle();
  expect([button("Studio PC")?.textContent, button("Travel laptop")?.textContent]).toEqual([expect.stringContaining("Ask every time"), expect.stringContaining("Always allow")]);
  expect(document.body.textContent).toContain("Attic server");
  expect(button("Attic server")).toBeUndefined();

  await press("Travel laptop");
  expect(button("Always allow")!.getAttribute("aria-pressed")).toBe("true");
  await press("Never allow");
  expect(sent).toEqual([{ path: "/api/computer-use/laptop", body: { may: "never" } }]);
  expect(button("Never allow")!.getAttribute("aria-pressed")).toBe("true");
});
