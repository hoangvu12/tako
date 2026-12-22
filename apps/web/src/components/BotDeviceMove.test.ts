// @vitest-environment happy-dom
import { act } from "react";
import { afterEach, expect, it, vi } from "vite-plus/test";

import type { DeviceMovePlan } from "../../../../packages/shared/device-move";
import type { Bot } from "@/state/store";
import { confirmMainBotMove, moveBotToDevice } from "./BotDeviceMove";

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
  await moveBotToDevice(KESTREL, DESK);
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
  await moving;
  expect(sent).toEqual([{ deviceId: "desk" }, { deviceId: "desk", confirm: "one" }, { deviceId: "desk", confirm: "two" }]);
});

it("does not move when the person cancels, and passes on any other refusal", async () => {
  const sent = server([409, { error: "x", ...plan("one", ["Sales form"]) }]);
  const moving = moveBotToDevice(KESTREL, DESK);
  await settle();
  await press("Cancel");
  await moving;
  expect(sent).toHaveLength(1);

  server([409, { error: "Kestrel is moving to laptop-c." }]);
  await expect(moveBotToDevice(KESTREL, DESK)).rejects.toThrow("Kestrel is moving to laptop-c.");
});

it("puts what stops working before what is set up again on the new device, and counts commands instead of listing them", async () => {
  server([409, { error: "x", confirm: "one", staysBehind: [{ kind: "webhook", names: ["Sales form"] }, { kind: "botApi", names: [] }, { kind: "command", names: ["make deploy", "make test"] }] }]);
  const moving = moveBotToDevice(KESTREL, DESK);
  await settle();
  const shown = dialog()!.textContent!;
  const order = ["Stops working", "Sales form", "Set up again on desktop-f", "API, with a new key", "Allowed commands 2"].map((text) => shown.indexOf(text));
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(order).not.toContain(-1);
  expect(shown).not.toContain("make deploy");
  await press("Cancel");
  await moving;
});

const MAIN = { id: "tako", name: "Tako", defaultBot: {} } as Bot;

it("shows what the main bot leaves behind before Home changes, and passes on the person's answer", async () => {
  for (const [label, answer] of [["Cancel", false], ["Change home", true]] as const) {
    const sent = server([200, plan("one", ["Sales form"])]);
    const asked = confirmMainBotMove([MAIN], DESK);
    await settle();
    expect(dialog()!.textContent).toContain("Make desktop-f the home device?");
    expect(dialog()!.textContent).toContain("Sales form");
    await press(label);
    expect(await asked).toBe(answer);
    expect(sent).toEqual(["/api/device-moves/tako/plan?deviceId=desk"]);
  }
});

it("lets Home change without asking when the main bot leaves nothing behind, already lives there, or can't be reached", async () => {
  server([200, { staysBehind: [], confirm: "none" }]);
  expect(await confirmMainBotMove([MAIN], DESK)).toBe(true);
  expect(await confirmMainBotMove([{ ...MAIN, deviceId: "desk", deviceOffline: false } as Bot], DESK)).toBe(true);
  expect(await confirmMainBotMove([{ ...MAIN, deviceId: "laptop", deviceOffline: true } as Bot], DESK)).toBe(true);
  expect(dialog()).toBeUndefined();
});
