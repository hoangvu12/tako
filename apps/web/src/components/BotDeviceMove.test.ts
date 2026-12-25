// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, expect, it, vi } from "vite-plus/test";

import type { DeviceMovePlan } from "../../../../packages/shared/device-move";
import { changeHome, moveBotToDevice } from "./BotDeviceMove";
import { askConfirm } from "./ConfirmDialog";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DESK = { id: "desk", name: "desktop-f", online: true, alwaysOn: false, self: false };
const KESTREL = { id: "kestrel", name: "Kestrel" };
const plan = (confirm: string, names: string[]): DeviceMovePlan => ({ confirm, staysBehind: [{ kind: "webhook", names }] });

function server(...answers: Array<[status: number, body: unknown]>) {
  const sent: unknown[] = [];
  vi.stubGlobal("fetch", async (url: string, init?: RequestInit) => {
    sent.push(init?.body ? JSON.parse(String(init.body)) : url);
    const [status, body] = answers.shift()!;
    return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  });
  return sent;
}
const dialog = () => [...document.querySelectorAll<HTMLElement>("[role=alertdialog]")].at(-1);
const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 400)); });
const press = async (label: string) => {
  await act(async () => { [...dialog()!.querySelectorAll("button")].find((button) => button.textContent === label)!.click(); });
  await settle();
};

afterEach(() => {
  vi.unstubAllGlobals();
  document.body.innerHTML = "";
});

it("moves at once when nothing stays behind", async () => {
  const sent = server([202, { move: null }]);
  await moveBotToDevice(KESTREL, DESK, askConfirm);
  expect(sent).toEqual([{ deviceId: "desk" }]);
});

it("names what stays, asks again when that changed, and confirms only the list the person saw last", async () => {
  const sent = server([409, { error: "x", ...plan("one", ["Sales form"]) }], [409, { error: "x", ...plan("two", ["Sales form", "Orders"]) }], [202, { move: null }]);
  const moving = moveBotToDevice(KESTREL, DESK, askConfirm);
  await settle();
  expect(dialog()!.textContent).toContain("Move Kestrel to desktop-f?");
  expect(dialog()!.textContent).toContain("Sales form");
  await press("Move bot");
  expect(dialog()!.textContent).toContain("Orders");
  await press("Move bot");
  await moving;
  expect(sent).toEqual([{ deviceId: "desk" }, { deviceId: "desk", confirm: "one" }, { deviceId: "desk", confirm: "two" }]);
});

it("does not move when the person cancels, and passes on any other refusal", async () => {
  const sent = server([409, { error: "x", ...plan("one", ["Sales form"]) }]);
  const moving = moveBotToDevice(KESTREL, DESK, askConfirm);
  await settle();
  await press("Cancel");
  await moving;
  expect(sent).toHaveLength(1);

  server([409, { error: "Kestrel is moving to laptop-c." }]);
  await expect(moveBotToDevice(KESTREL, DESK, askConfirm)).rejects.toThrow("Kestrel is moving to laptop-c.");
});

it("puts what stops working before what is set up again on the new device, and counts commands instead of listing them", async () => {
  server([409, { error: "x", confirm: "one", staysBehind: [{ kind: "webhook", names: ["Sales form"] }, { kind: "folder", names: ["/srv/kites"] }, { kind: "command", names: ["make deploy", "make test"] }] }]);
  const moving = moveBotToDevice(KESTREL, DESK, askConfirm);
  await settle();
  const shown = dialog()!.textContent!;
  const order = ["Stops working", "Sales form", "Set up again on desktop-f", "/srv/kites", "Allowed commands2"].map((text) => shown.indexOf(text));
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(order).not.toContain(-1);
  expect(shown).not.toContain("make deploy");
  await press("Cancel");
  await moving;
});

it("changes Home only with a yes to the list on screen, asks again when that changed, and says who moves or who takes over", async () => {
  const home = { home: "desk", reachable: true, devices: [] };
  const sent = server([409, { error: "x", moves: "Tako", ...plan("one", ["Sales form"]) }], [409, { error: "x", moves: null, ...plan("two", ["Sales form", "Orders"]) }], [200, home]);
  const changing = changeHome(DESK);
  await settle();
  expect(dialog()!.textContent).toContain("Make desktop-f the home device?");
  expect(dialog()!.textContent).toContain("Tako moves there too.");
  expect(dialog()!.textContent).toContain("Sales form");
  await press("Change home");
  expect(dialog()!.textContent).toContain("The main bot there takes over");
  expect(dialog()!.textContent).toContain("Orders");
  await press("Change home");
  expect(await changing).toEqual(home);
  expect(sent).toEqual([{ home: "desk" }, { home: "desk", confirm: "one" }, { home: "desk", confirm: "two" }]);
});

it("leaves Home as it is when the person says no, and changes it without asking when nothing stays behind", async () => {
  const sent = server([409, { error: "x", moves: "Tako", ...plan("one", ["Sales form"]) }]);
  const changing = changeHome(DESK);
  await settle();
  await press("Cancel");
  expect(await changing).toBeNull();
  expect(sent).toHaveLength(1);

  const home = { home: "desk", reachable: true, devices: [] };
  server([200, home]);
  expect(await changeHome(DESK)).toEqual(home);
  expect(dialog()).toBeUndefined();
});
