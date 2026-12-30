// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { openLiveEvents } from "@/lib/live-events";
import { FixtureEventSource } from "@/testing/fixture-event-source";
import { forgetAnswers } from "./kept-answers";
import { useOpenWaits } from "./open-waits";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root, host: HTMLElement, isDown: boolean, timesAsked: number, stopLive: () => void;

function Waits() {
  const { value, failed } = useOpenWaits();
  return createElement("p", null, failed ? "couldn't load" : value ? `${value.waits.length} waits` : "loading");
}
const lineIsBack = () => act(async () => FixtureEventSource.opened.at(-1)!.onopen!());

beforeEach(async () => {
  forgetAnswers();
  [isDown, timesAsked] = [true, 0];
  vi.stubGlobal("EventSource", FixtureEventSource);
  vi.stubGlobal("fetch", async () => {
    timesAsked += 1;
    if (isDown) throw new TypeError("Failed to fetch");
    return Response.json({ waits: [] });
  });
  stopLive = openLiveEvents({ onFrame: () => {}, onSnapshotRequired: async () => true });
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
  await act(async () => root.render(createElement(Waits)));
});
afterEach(async () => {
  await act(async () => root.unmount());
  stopLive();
  host.remove();
  vi.unstubAllGlobals();
});

it("asks again by itself for what couldn't load, once the line is back, and leaves alone what did", async () => {
  await vi.waitFor(() => expect(host.textContent).toBe("couldn't load"));
  isDown = false;
  await lineIsBack();
  await vi.waitFor(() => expect(host.textContent).toBe("0 waits"));
  expect(timesAsked).toBe(2);
  await lineIsBack();
  await act(async () => { await new Promise((done) => setTimeout(done, 100)); });
  expect(timesAsked).toBe(2);
});
