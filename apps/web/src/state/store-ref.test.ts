// @vitest-environment happy-dom
import { createElement, startTransition, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { FixtureEventSource } from "@/testing/fixture-event-source";
import { BotEditorStore, StoreProvider, useStore } from "./store";
import { useStorePart } from "./store-part";
import { useStoreRef } from "./store-ref";
import type { StoreRef } from "./store-ref-context";

let store!: ReturnType<typeof useStore>;
let ref: StoreRef | null = null;
let shownError: string | null = null;
let storeRenders = 0, refRenders = 0;
function StoreReader() { store = useStore(); shownError = store.state.error; storeRenders++; return null; }
function RefReader() { ref = useStoreRef(); refRenders++; return null; }
let root: Root;

beforeEach(() => {
  storeRenders = 0;
  refRenders = 0;
  vi.stubGlobal("EventSource", FixtureEventSource);
  vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ bots: [], instances: [] })));
  root = createRoot(document.createElement("div"));
});
afterEach(() => {
  flushSync(() => root.unmount());
  vi.unstubAllGlobals();
});

const mount = (children: ReactNode) => flushSync(() => root.render(createElement(StoreProvider, null, createElement(StoreReader), children)));

describe("store ref", () => {
  it("reads the newest state without rendering again on a change", () => {
    mount(createElement(RefReader));
    const rendered = refRenders, first = ref;
    flushSync(() => store.dispatch({ type: "error", message: "Something broke" }));
    expect(shownError).toBe("Something broke");
    expect(refRenders).toBe(rendered);
    expect(ref).toBe(first);
    expect(ref?.state().error).toBe("Something broke");
  });

  it("draws a reader again only for the parts of the state it showed", () => {
    mount(null);
    const drawn = storeRenders;
    flushSync(() => store.dispatch({ type: "toggleShortcuts", open: true }));
    expect(storeRenders).toBe(drawn);
    flushSync(() => store.dispatch({ type: "error", message: "Something broke" }));
    expect(storeRenders).toBe(drawn + 1);
  });

  it("gives a click the newest value of a part the reader never showed", () => {
    mount(null);
    const openShortcuts = store;
    flushSync(() => openShortcuts.dispatch({ type: "toggleShortcuts", open: true }));
    expect(openShortcuts.state.shortcutsOpen).toBe(true);
  });

  it("draws a reader that starts showing another part from then on", () => {
    let showsShortcuts = false, isOpen: boolean | undefined;
    const Late = () => { const { state } = useStore(); if (showsShortcuts || state.error) isOpen = state.shortcutsOpen; return null; };
    mount(createElement(Late));
    showsShortcuts = true;
    flushSync(() => store.dispatch({ type: "error", message: "Something broke" }));
    expect(isOpen).toBe(false);
    flushSync(() => store.dispatch({ type: "toggleShortcuts", open: true }));
    expect(isOpen).toBe(true);
  });

  it("ends on the newest value when a reader first shows a part while a change to it still waits to be drawn", async () => {
    let show!: (on: boolean) => void, isOpen: boolean | undefined;
    const Late = () => { const { state } = useStore(), [shows, setShows] = useState(false); show = setShows; if (shows) isOpen = state.shortcutsOpen; return null; };
    mount(createElement(Late));
    startTransition(() => store.dispatch({ type: "toggleShortcuts", open: true }));
    flushSync(() => show(true));
    expect(isOpen).toBe(false);
    await vi.waitFor(() => expect(isOpen).toBe(true));
  });

  it("draws a reader of a worked-out part again only when that part comes out different", () => {
    const shown: string[] = [];
    const Length = () => { shown.push(useStorePart((state) => (state.error ? "long" : "none"))); return null; };
    mount(createElement(Length));
    const drawn = shown.length;
    flushSync(() => store.dispatch({ type: "error", message: "Something broke" }));
    expect(shown.slice(drawn)).toEqual(["long"]);
    flushSync(() => store.dispatch({ type: "error", message: "Something else broke" }));
    expect(shown.slice(drawn)).toEqual(["long"]);
  });

  it("follows a bot editor's own store inside it", () => {
    mount(null);
    const scoped = { ...store, state: { ...store.state, error: "scoped" }, dispatch: vi.fn() };
    flushSync(() => root.render(createElement(StoreProvider, null, createElement(StoreReader),
      createElement(BotEditorStore, { value: scoped, children: createElement(RefReader) }))));
    expect(ref?.state().error).toBe("scoped");
    ref?.dispatch({ type: "error", message: null });
    expect(scoped.dispatch).toHaveBeenCalledOnce();
  });
});
