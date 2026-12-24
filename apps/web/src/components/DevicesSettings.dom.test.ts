// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, type Bot } from "@/state/store";
import type { ComputerUseView } from "../../../../packages/shared/computer-use";
import type { WireDevice } from "../../../../packages/shared/device-link";
import { DevicePage } from "./DevicesSettings";
import { SubPageContext } from "./ListRows";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const bot = (id: string, name: string): Bot => ({ id, threadId: `${id}-main`, name, title: "", description: "", color: "green",
  modelSelection: { instanceId: "claude", model: "claude-sonnet-5" }, notifications: true, unread: false, messages: [] });

let root: Root;
let studio: WireDevice;
let view: ComputerUseView;
let screenShared: boolean, sharingSaved: boolean, refused: boolean;
let sent: { path: string; body: unknown }[];
let opened: string[];
beforeEach(() => {
  setLocale("en");
  studio = { id: "studio", name: "Studio", self: false, online: true, alwaysOn: false, platform: "win32" };
  view = { unavailable: null, bots: [{ botId: "nova", may: "always" }] };
  [screenShared, sharingSaved, refused] = [true, true, false];
  [sent, opened] = [[], []];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(String(init.body)) : {};
    if (path === "/api/devices") return Response.json({ tailnet: true, devices: [studio] });
    if (path === "/api/computer-use/studio") return Response.json(view);
    if (Object.keys(body).length) {
      if (refused) return Response.json({ error: "Studio didn't answer." }, { status: 503 });
      sent.push({ path, body });
    }
    if (path === "/api/screens/studio/sharing") {
      screenShared = body.on ?? screenShared;
      return Response.json({ on: screenShared, saved: "on" in body ? sharingSaved : true });
    }
    if (path === "/api/devices/studio") return Response.json(studio = { ...studio, ...body });
    view = { ...view, bots: [...view.bots, { botId: path.split("/").at(-1)!, may: body.may }] };
    return Response.json(view);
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
const pick = async (name: string, choice: string) => {
  await press(row(`bot:${name}`)!.querySelector("button")!);
  await press([...document.querySelectorAll<HTMLElement>('[role="option"], [role="menuitemradio"], [role="menuitem"]')].find((one) => one.textContent === choice)!);
};
const shareSwitch = () => row("device-share")!.querySelector<HTMLElement>("[role=switch]") ?? row("device-share")!;

describe("which bots may use one of the person's computers", () => {
  it("lists every bot with what it may do, asking being the start, and keeps a change on that computer", async () => {
    await showPage();
    expect(row("bot:Nova")!.textContent).toBe("NovaAlways");
    expect(row("bot:Quill")!.textContent).toBe("QuillAsk in each chat");
    await pick("Quill", "Never");
    expect(sent).toEqual([{ path: "/api/computer-use/studio/bots/quill", body: { may: "never" } }]);
    expect(row("bot:Quill")!.textContent).toBe("QuillNever");
  });

  it("goes back to what it was, with the reason, when the computer didn't take the change", async () => {
    refused = true;
    await showPage();
    await pick("Quill", "Never");
    expect(row("bot:Quill")!.textContent).toBe("QuillAsk in each chat");
    expect(document.body.textContent).toContain("Studio didn't answer.");
  });

  it.each([
    ["offline", "Studio is off or asleep. Turn it on to change this."],
    ["no-app", "Open Tako on Studio to change this."],
    ["older-version", "Update Tako on Studio to change this."],
    ["unsupported", "Bots can't control Studio yet, only Windows PCs so far. They can run commands and work with files there."],
  ] as const)("says why there is no list: %s", async (unavailable, words) => {
    view = { unavailable, bots: [] };
    studio.online = unavailable !== "offline";
    await showPage();
    expect(row("bot:Nova")).toBeNull();
    expect(document.body.textContent).toContain(words);
  });

  it("still lists them while the computer is locked", async () => {
    view = { ...view, unavailable: "locked" };
    await showPage();
    expect(row("bot:Nova")?.textContent).toBe("NovaAlways");
  });
});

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
});
