// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState, type Bot } from "@/state/store";
import type { WireDevice } from "../../../../../../packages/shared/device-link";
import { DevicePage } from "./DevicesSettings";
import { SubPageContext } from "@/components/molecules/sub-page";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const bot = (id: string, name: string): Bot => ({ id, threadId: `${id}-main`, name, title: "", description: "", color: "green",
  modelSelection: { instanceId: "claude", model: "claude-sonnet-5" }, notifications: true, unread: false, messages: [] });

let root: Root;
let studio: WireDevice;
let screenShared: boolean, sharingSaved: boolean, refused: boolean;
let sent: { path: string; body: unknown }[];
let opened: string[];
let sharingIsSilent: boolean;
beforeEach(() => {
  setLocale("en");
  forgetAnswers();
  studio = { id: "studio", name: "Studio", self: false, online: true, alwaysOn: false, platform: "win32" };
  [screenShared, sharingSaved, refused] = [true, true, false];
  [sent, opened, sharingIsSilent] = [[], [], false];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (path === "/api/devices") return Response.json({ tailnet: true, devices: [studio] });
    if (Object.keys(body).length) {
      if (refused) return Response.json({ error: "Studio didn't answer." }, { status: 503 });
      sent.push({ path, body });
    }
    if (path === "/api/screens/studio/sharing") {
      if (sharingIsSilent) return new Promise<Response>(() => {});
      screenShared = body.on ?? screenShared;
      return Response.json({ on: screenShared, saved: "on" in body ? sharingSaved : true });
    }
    return Response.json(studio = { ...studio, ...body });
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => { act(() => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); });

const settle = () => act(async () => { for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0)); });
async function showPage() {
  const value = { state: { ...initialState, bots: [bot("nova", "Nova"), bot("quill", "Quill")] }, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  const nav = { at: "device:studio", open: (_id: string, title: string) => { opened.push(title); }, back: () => {} };
  const page = createElement(SubPageContext.Provider, { value: nav }, createElement(DevicePage, { deviceId: "studio" }));
  await act(async () => root.render(createElement(BotEditorStore, { value, children: page })));
  await settle();
}
const row = (name: string) => document.querySelector<HTMLElement>(`[data-panel-row="${name}"]`);
const press = async (button: HTMLElement) => { act(() => button.click()); await settle(); };
const shareSwitch = () => row("device-share")!.querySelector<HTMLElement>("[role=switch]") ?? row("device-share")!;

describe("a device's own settings", () => {
  it("takes a new name and leaves everything else as it is there", async () => {
    screenShared = false;
    await showPage();
    await press(row("device-name")!);
    const dialog = document.querySelector<HTMLElement>("[data-panel-modal=device]")!;
    act(() => {
      const field = dialog.querySelector("input")!;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, "Desk");
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await press([...dialog.querySelectorAll("button")].find((one) => one.textContent === "Save")!);
    expect(sent).toEqual([{ path: "/api/devices/studio", body: { name: "Desk" } }]);
    expect(row("device-name")!.textContent).toContain("Desk");
    expect(opened).toEqual(["Desk"]);
    expect(shareSwitch().getAttribute("aria-checked")).toBe("false");
  });

  it("says so when hiding its screen holds only until that device's app restarts", async () => {
    sharingSaved = false;
    await showPage();
    await press(shareSwitch());
    expect(screenShared).toBe(false);
    expect(shareSwitch().getAttribute("aria-checked")).toBe("false");
    expect(document.querySelector("[role=alert]")?.textContent).toBe("Off for now. Studio couldn't save this, so it turns on again when Tako restarts there.");
  });

  it("shows whether its screen is shared at once when the page is opened again", async () => {
    await showPage();
    expect(shareSwitch().getAttribute("aria-checked")).toBe("true");
    act(() => root.unmount());
    root = createRoot(document.body.appendChild(document.createElement("div")));
    sharingIsSilent = true;
    await showPage();
    expect(shareSwitch().getAttribute("aria-checked")).toBe("true");
  });

  it("says why its screen could not be hidden, and the switch goes back", async () => {
    await showPage();
    refused = true;
    await press(shareSwitch());
    expect(shareSwitch().getAttribute("aria-checked")).toBe("true");
    expect(document.querySelector("[role=alert]")?.textContent).toContain("Studio didn't answer");
  });
});
