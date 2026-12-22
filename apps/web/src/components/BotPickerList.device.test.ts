// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, expect, it, vi } from "vite-plus/test";

import type { Bot } from "@/state/store";
import { BotPickerList } from "./BotPickerList";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root | undefined;
afterEach(() => { act(() => root?.unmount()); document.body.innerHTML = ""; });

const laptop = { id: "laptop-c", name: "laptop-c" };
const bot = (id: string, name: string, device?: Bot["device"]) => ({ id, threadId: `t-${id}`, name, title: "", description: "", notifications: true, color: "green", unread: false,
  messages: [], modelSelection: { instanceId: "x", model: "x" }, device }) as unknown as Bot;

function pick(device?: Bot["device"]) {
  const onToggle = vi.fn();
  const host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  act(() => root!.render(createElement(BotPickerList, { bots: [bot("here", "Atlas"), bot("away", "Juniper", laptop)], picked: new Set<string>(), onToggle, emptyHint: "", ...(device ? { roomDevice: device } : {}) })));
  for (const row of host.querySelectorAll<HTMLElement>("[role=checkbox]")) act(() => row.click());
  return { picked: onToggle.mock.calls.map(([id]) => id), text: host.textContent };
}

it("only lets a room on this device take this device's bots, and says where the others live", () => {
  const { picked, text } = pick();
  expect(picked).toEqual(["here"]);
  expect(text).toContain("Lives on laptop-c");
  expect(text).toContain("A group chat can only have bots from one device.");
});

it("only lets a room on another device take that device's bots", () => {
  const { picked, text } = pick(laptop);
  expect(picked).toEqual(["away"]);
  expect(text).toContain("Lives on this device");
});
