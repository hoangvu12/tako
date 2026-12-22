// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, expect, it, vi } from "vite-plus/test";

import type { DeviceMovePlan } from "../../../../packages/shared/device-move";
import { moveBotToDevice } from "./BotDeviceMove";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DESK = { id: "desk", name: "desktop-f", online: true, alwaysOn: false, self: false };
const KESTREL = { id: "kestrel", name: "Kestrel" };
const plan = (confirm: string, names: string[]): DeviceMovePlan => ({ confirm, staysBehind: [{ kind: "webhook", names }] });

/** A server that answers each POST in turn and keeps what it was sent. */
function server(...answers: Array<[status: number, body: unknown]>) {
  const sent: unknown[] = [];
  vi.stubGlobal("fetch", async (_url: string, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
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
  await expect(moveBotToDevice(KESTREL, DESK)).resolves.toBe(true);
  expect(sent).toEqual([{ deviceId: "desk" }]);
});

it("names what stays, asks again when that changed, and confirms only the list the person saw last", async () => {
  const sent = server([409, { error: "x", ...plan("one", ["Sales form"]) }], [409, { error: "x", ...plan("two", ["Sales form", "Orders"]) }], [202, { move: null }]);
  const moving = moveBotToDevice(KESTREL, DESK);
  await settle();
  expect(dialog()!.textContent).toContain("Move Kestrel to desktop-f?");
  expect(dialog()!.textContent).toContain("Sales form");
  await press("Move bot");
  expect(dialog()!.textContent).toContain("Orders");
  await press("Move bot");
  await expect(moving).resolves.toBe(true);
  expect(sent).toEqual([{ deviceId: "desk" }, { deviceId: "desk", confirm: "one" }, { deviceId: "desk", confirm: "two" }]);
});

it("does not move when the person cancels, and passes on any other refusal", async () => {
  const sent = server([409, { error: "x", ...plan("one", ["Sales form"]) }]);
  const moving = moveBotToDevice(KESTREL, DESK);
  await settle();
  await press("Cancel");
  await expect(moving).resolves.toBe(false);
  expect(sent).toHaveLength(1);

  server([409, { error: "Kestrel is moving to laptop-c." }]);
  await expect(moveBotToDevice(KESTREL, DESK)).rejects.toThrow("Kestrel is moving to laptop-c.");
});
