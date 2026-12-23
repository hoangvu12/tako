// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { WireDevice } from "../../../../packages/shared/device-link";
import { DevicesGroup } from "./DevicesSettings";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const studio = { id: "studio", name: "Studio", self: false, online: true, alwaysOn: false, platform: "win32" } as WireDevice;
let shared: boolean, written: boolean, sharingAsked: object[];
let root: Root;

beforeEach(async () => {
  shared = true;
  written = true;
  sharingAsked = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    const body = init?.body ? JSON.parse(init.body as string) : {};
    if (url === "/api/devices") return Response.json({ devices: [studio], tailnet: true });
    if (url === "/api/screens/studio/sharing") {
      sharingAsked.push(body);
      if ("on" in body) shared = body.on;
      return Response.json({ on: shared, saved: "on" in body ? written : true });
    }
    return Response.json({ ...studio, ...body });
  });
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => root.render(createElement(DevicesGroup)));
  await openStudio();
});
afterEach(() => { act(() => root.unmount()); document.body.replaceChildren(); vi.unstubAllGlobals(); });

const settle = () => act(async () => { for (let i = 0; i < 5; i += 1) await new Promise((resolve) => setTimeout(resolve, 0)); });
const openStudio = async () => { act(() => document.querySelector<HTMLElement>("[data-device-row=studio]")!.click()); await settle(); };
const dialog = () => document.querySelector<HTMLElement>("[data-panel-modal=device]")!;
const shareSwitch = () => [...dialog().querySelectorAll<HTMLButtonElement>("[role=switch]")].at(-1)!;
const press = async (label: string) => {
  const button = [...dialog().querySelectorAll("button")].find((one) => one.textContent === label)!;
  act(() => button.click());
  await settle();
};
const rename = (name: string) => act(() => {
  const field = dialog().querySelector("input")!;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, name);
  field.dispatchEvent(new Event("input", { bubbles: true }));
});

describe("letting other devices see a device's screen", () => {
  it("stays off when someone turned it off there while its name was being changed here", async () => {
    shared = false;
    rename("Desk");
    await press("Save");
    expect(shared).toBe(false);
    expect(sharingAsked).toEqual([{}]);
  });

  it("forgets a switch that was changed but not saved", async () => {
    act(() => shareSwitch().click());
    await press("Cancel");
    await openStudio();
    expect(shareSwitch().getAttribute("aria-checked")).toBe("true");
    await press("Save");
    expect(shared).toBe(true);
  });

  it("says so when Off holds only until that device's app restarts", async () => {
    written = false;
    act(() => shareSwitch().click());
    await press("Save");
    expect(shared).toBe(false);
    expect(dialog().querySelector("[role=alert]")?.textContent).toMatch(/Studio/);
    expect(shareSwitch().getAttribute("aria-checked")).toBe("false");
    await press("Save");
    expect(sharingAsked).toEqual([{}, { on: false }, { on: false }]);
  });
});
