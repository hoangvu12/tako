// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, type Bot } from "@/state/store";
import type { ComputerUseView } from "../../../../packages/shared/computer-use";
import { DeviceBotsPage, OwnComputerRow } from "./DeviceBots";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const bot = (id: string, name: string): Bot => ({ id, threadId: `${id}-main`, name, title: "", description: "", color: "green",
  modelSelection: { instanceId: "claude", model: "claude-sonnet-5" }, notifications: true, unread: false, messages: [] });
const workshop = { id: "d1", name: "Workshop", self: false, online: true, alwaysOn: true, platform: "win32" };

let root: Root;
let view: ComputerUseView;
let changes: { path: string; body: unknown }[];
let refused: boolean;
beforeEach(() => {
  setLocale("en");
  view = { unavailable: null, bots: [{ botId: "nova", may: "always" }] };
  changes = [];
  refused = false;
  workshop.online = true;
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (path === "/api/devices") return Response.json({ tailnet: true, devices: [workshop] });
    if (init?.method === "PUT") {
      if (refused) return Response.json({ error: "Workshop didn't answer." }, { status: 503 });
      const { may } = JSON.parse(String(init.body));
      changes.push({ path, body: { may } });
      view = { ...view, bots: [...view.bots, { botId: path.split("/").at(-1)!, may }] };
    }
    return Response.json(view);
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => { act(() => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); });

const settle = () => act(async () => { for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0)); });
async function show(element: ReturnType<typeof createElement>) {
  const value = { state: { ...initialState, bots: [bot("nova", "Nova"), bot("quill", "Quill")] }, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root.render(createElement(BotEditorStore, { value, children: element })));
  await settle();
}
const rowOf = (name: string) => document.querySelector<HTMLElement>(`[data-panel-row="bot:${name}"]`);
const pick = async (name: string, choice: string) => {
  act(() => rowOf(name)!.querySelector("button")!.click());
  await settle();
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"], [role="menuitemradio"], [role="menuitem"]')].find((one) => one.textContent === choice)!;
  act(() => option.click());
  await settle();
};

describe("which bots may use one of the person's computers", () => {
  it("lists every bot with what it may do, asking being the start", async () => {
    await show(createElement(DeviceBotsPage, { deviceId: "d1" }));
    expect(rowOf("Nova")!.textContent).toBe("NovaAlways");
    expect(rowOf("Quill")!.textContent).toBe("QuillAsk every time");
  });

  it("keeps a change on that computer", async () => {
    await show(createElement(DeviceBotsPage, { deviceId: "d1" }));
    await pick("Quill", "Never");
    expect(changes).toEqual([{ path: "/api/computer-use/d1/bots/quill", body: { may: "never" } }]);
    expect(rowOf("Quill")!.textContent).toBe("QuillNever");
  });

  it("goes back to what it was, with the reason, when the computer didn't take the change", async () => {
    refused = true;
    await show(createElement(DeviceBotsPage, { deviceId: "d1" }));
    await pick("Quill", "Never");
    expect(rowOf("Quill")!.textContent).toBe("QuillAsk every time");
    expect(document.body.textContent).toContain("Workshop didn't answer.");
  });

  it("says why there is no list while the computer is off", async () => {
    workshop.online = false;
    await show(createElement(DeviceBotsPage, { deviceId: "d1" }));
    expect(rowOf("Nova")).toBeNull();
    expect(document.body.textContent).toContain("Workshop is off or asleep. Turn it on to change this.");
  });

  it.each([["locked", "Locked"], ["no-app", "Tako isn't open there"], ["unsupported", "Not supported on this system"]] as const)("says in the computer's row why bots can't use it: %s", async (unavailable, words) => {
    view = { unavailable, bots: [] };
    await show(createElement(OwnComputerRow, { device: workshop }));
    expect(document.body.textContent).toBe(`Workshop${words}`);
  });
});
