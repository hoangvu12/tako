// @vitest-environment happy-dom
import { createElement, type Dispatch } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { StoreProvider, useStore, type Action, type AppState } from "./store";

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubGlobal("EventSource", class { close() {} });
  vi.stubGlobal("fetch", () => new Promise(() => {}));
});
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); });

it("keeps a newer notice up for its own time when an older one's time ends", () => {
  let state!: AppState;
  let dispatch!: Dispatch<Action>;
  const Probe = () => { ({ state, dispatch } = useStore()); return null; };
  const root = createRoot(document.createElement("div"));
  flushSync(() => root.render(createElement(StoreProvider, null, createElement(Probe))));
  const show = (text: string) => flushSync(() => dispatch({ type: "notice", notice: { kind: "note", botName: null, text } }));
  show("older");
  vi.advanceTimersByTime(19_000);
  show("newer");
  flushSync(() => vi.advanceTimersByTime(2_000));
  expect(state.notice?.text).toBe("newer");
  flushSync(() => vi.advanceTimersByTime(60_000));
  expect(state.notice).toBeNull();
  root.unmount();
});
