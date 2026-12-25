// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import type { PreviewStreamControl, PreviewStreamEvents, PreviewStreamInput } from "@/lib/browser-stream-client";
import { letterbox, mapToPage, StreamSurface } from "./StreamSurface";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const box = { width: 1600, height: 1000 };
let frame = { width: 3200, height: 2000 };
let host: HTMLDivElement;
let root: Root;
let observers: Array<() => void> = [];

class FakeResizeObserver {
  constructor(readonly callback: () => void) { observers.push(callback); }
  observe() { queueMicrotask(this.callback); }
  disconnect() { observers = observers.filter((callback) => callback !== this.callback); }
}

beforeEach(() => {
  frame = { width: 3200, height: 2000 };
  observers = [];
  vi.stubGlobal("ResizeObserver", FakeResizeObserver);
  vi.stubGlobal("createImageBitmap", async () => ({ ...frame, close() {} }));
  vi.stubGlobal("devicePixelRatio", 2);
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({ drawImage() {} } as never);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue({ left: 0, top: 0, x: 0, y: 0, right: box.width, bottom: box.height, ...box, toJSON() {} } as DOMRect);
  vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(box.width);
  vi.spyOn(HTMLElement.prototype, "clientHeight", "get").mockReturnValue(box.height);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const control = (controller: PreviewStreamControl["controller"], more: Partial<PreviewStreamControl> = {}): PreviewStreamControl => ({ canOperate: true, controller, generation: 1, dialog: null, ...more });
const flush = () => act(async () => { for (let i = 0; i < 10; i++) await new Promise((resolve) => setTimeout(resolve, 0)); });

async function mount(props: Partial<Parameters<typeof StreamSurface>[0]> = {}) {
  const input = vi.fn<(message: PreviewStreamInput) => void>();
  const client = { send: vi.fn<(message: PreviewStreamInput) => boolean>(() => true), stop: vi.fn(), transport: { send() {}, drain: async () => {}, settle: async () => {}, size: () => 0, stopped: () => false, take: async () => {}, release: async () => {} } };
  let events!: PreviewStreamEvents;
  const connect = vi.fn((_target: unknown, handlers: PreviewStreamEvents) => { events = handlers; return client; });
  await act(async () => root.render(createElement(StreamSurface, { connect, input, ...props })));
  await flush();
  const canvas = host.querySelector("canvas")!;
  const page = host.querySelector("textarea")!;
  const show = async (next: PreviewStreamControl | null, viewport = { width: 1600, height: 1000 }) => {
    await act(async () => {
      events.onViewport(viewport);
      events.onConnectedChange(true);
      events.onControl?.(next as PreviewStreamControl);
      events.onFrame(new ArrayBuffer(8));
    });
    await flush();
  };
  return { input, client, connect, canvas, page, show, events: () => events };
}

const pointer = (canvas: HTMLCanvasElement, type: string, x: number, y: number) => act(async () => {
  canvas.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: 0, buttons: type === "pointerup" ? 0 : 1, pointerId: 1, pointerType: "mouse", bubbles: true }));
});
const button = (label: string) => [...host.querySelectorAll("button")].find((candidate) => (candidate.getAttribute("aria-label") ?? candidate.textContent) === label)!;

describe("the picture and the page", () => {
  it("maps a point through the letterbox, and refuses one outside the picture", () => {
    expect(letterbox({ width: 1600, height: 1200 }, { width: 3200, height: 2000 })).toEqual({ width: 1600, height: 1000, left: 0, top: 100 });
    const rect = { left: 10, top: 20, width: 1600, height: 1200 };
    const viewport = { width: 1600, height: 1000 };
    expect(mapToPage(rect, { width: 3200, height: 2000 }, viewport, 10 + 800, 20 + 100 + 500, false)).toEqual({ x: 800, y: 500, scale: 1 });
    expect(mapToPage(rect, { width: 3200, height: 2000 }, viewport, 400, 20 + 50, false)).toBeNull();
    expect(mapToPage(rect, { width: 3200, height: 2000 }, viewport, 400, 20 + 50, true)).toMatchObject({ y: 0 });
    expect(mapToPage({ left: 0, top: 0, width: 800, height: 500 }, { width: 2560, height: 1600 }, { width: 1280, height: 800 }, 400, 250, false)).toEqual({ x: 640, y: 400, scale: 1.6 });
  });

  it("fills the panel: it connects with the panel's size", async () => {
    const { connect } = await mount();
    expect(connect).toHaveBeenCalledOnce();
    expect(connect.mock.calls[0]![0]).toEqual({ width: 1600, height: 1000 });
  });

  it("sends a resize while it only watches, so the page keeps filling the panel", async () => {
    const { client, show } = await mount();
    await show(control("agent"));
    vi.mocked(HTMLElement.prototype.getBoundingClientRect).mockReturnValue({ left: 0, top: 0, x: 0, y: 0, right: 1200, bottom: 900, width: 1200, height: 900, toJSON() {} } as DOMRect);
    await act(async () => { for (const observer of observers) observer(); });
    await act(async () => { await new Promise((resolve) => setTimeout(resolve, 200)); });
    expect(client.send).toHaveBeenCalledWith({ type: "resize", width: 1200, height: 900 });
  });

  it("sizes the page to this panel again when it takes control, so the page fits the view in use", async () => {
    const { client, show } = await mount();
    await show(control("agent"));
    client.send.mockClear();
    await show(control("you"));
    expect(client.send).toHaveBeenCalledWith({ type: "resize", width: 1600, height: 1000 });
  });

  it("sends a watcher's press in page pixels to the panel's control rules, but nothing while another viewer holds the browser", async () => {
    const { input, canvas, page, show } = await mount();
    await show(control("agent"));
    await pointer(canvas, "pointerdown", 400, 250);
    expect(input).toHaveBeenCalledWith(expect.objectContaining({ type: "mouse", action: "down", x: 400, y: 250, button: "left" }));
    expect(page.disabled).toBe(false);
    input.mockClear();
    await show(control("another-viewer"));
    await pointer(canvas, "pointerdown", 400, 250);
    expect(input).not.toHaveBeenCalled();
    expect(page.disabled).toBe(true);
  });

  it("returns to the app's controls on Shift+Escape, and keeps Escape alone in the page", async () => {
    const { input, page, show } = await mount();
    await show(control("you"));
    page.focus();
    await act(async () => { page.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true })); });
    expect(input).toHaveBeenCalledWith(expect.objectContaining({ type: "key", action: "down", key: "Escape" }));
    expect(document.activeElement).toBe(page);
    input.mockClear();
    await act(async () => { page.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", shiftKey: true, bubbles: true })); });
    expect(input).not.toHaveBeenCalled();
    expect(document.activeElement).not.toBe(page);
  });
});

describe("what the page asks of the person", () => {
  it("copies what the page copied to this device, and offers a Copy button when the device refuses", async () => {
    const writeText = vi.fn(async (_text: string) => {});
    vi.stubGlobal("navigator", { ...navigator, clipboard: { writeText } });
    const { show, events } = await mount();
    await show(control("you"));
    await act(async () => events().onClipboard?.("copied words"));
    await flush();
    expect(writeText).toHaveBeenCalledWith("copied words");
    expect(host.textContent).not.toContain("The page copied text");
    writeText.mockRejectedValueOnce(new Error("not allowed"));
    await act(async () => events().onClipboard?.("second"));
    await flush();
    expect(host.textContent).toContain("The page copied text");
    await act(async () => button("Copy").click());
    expect(writeText).toHaveBeenLastCalledWith("second");
  });

  it("answers a page's dialog only from the person in control, and shows none of it while another viewer holds the browser", async () => {
    const { client, show } = await mount();
    const dialog = { type: "confirm", message: "Leave this page?", defaultValue: "" };
    await show(control("agent", { dialog }));
    expect(host.textContent).toContain("Leave this page?");
    expect(host.textContent).toContain("Take control to respond.");
    await show(control("you", { dialog }));
    await act(async () => button("Accept").click());
    expect(client.send).toHaveBeenCalledWith({ type: "dialog", accept: true });
    await show(control("another-viewer", { dialog }));
    expect(host.textContent).not.toContain("Leave this page?");
  });
});

const typed = (input: ReturnType<typeof vi.fn>) => input.mock.calls.map(([m]) => m as PreviewStreamInput)
  .map((m) => m.type === "text" ? m.text : m.type === "key" && m.action === "down" && "text" in m && m.text ? m.text : "").join("");

/** Chrome on Windows reports AltGr as Ctrl+Alt: the key's character still arrives through the textarea's input event */
async function windowsKey(page: HTMLTextAreaElement, key: string, code: string, mods: { ctrlKey?: boolean; altKey?: boolean } = {}) {
  await act(async () => {
    const down = new KeyboardEvent("keydown", { key, code, bubbles: true, cancelable: true, ...mods });
    page.dispatchEvent(down);
    if (!down.defaultPrevented && [...key].length === 1) {
      page.value += key;
      page.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: key }));
    }
    page.dispatchEvent(new KeyboardEvent("keyup", { key, code, bubbles: true, cancelable: true, ...mods }));
  });
}

it("types a password with AltGr characters on a Windows German keyboard exactly once each", async () => {
  const { input, page, show } = await mount();
  await show(control("you"));
  page.focus();
  for (const ch of "Pa") await windowsKey(page, ch, `Key${ch.toUpperCase()}`);
  await windowsKey(page, "@", "KeyQ", { ctrlKey: true, altKey: true });
  await windowsKey(page, "€", "KeyE", { ctrlKey: true, altKey: true });
  await windowsKey(page, "{", "Digit7", { ctrlKey: true, altKey: true });
  await windowsKey(page, "1", "Digit1");
  expect(typed(input)).toBe("Pa@€{1");
  const chords = input.mock.calls.map(([m]) => m as PreviewStreamInput).filter((m) => m.type === "key" && m.action === "down" && (m.key === "@" || m.key === "€" || m.key === "{"));
  expect(chords.map((m) => m.type === "key" ? m.modifiers : null), "an AltGr character is not sent as a Ctrl+Alt shortcut").toEqual([0, 0, 0]);
});

it("still sends a real Ctrl+Alt shortcut on a letter as that shortcut", async () => {
  const { input, page, show } = await mount();
  await show(control("you"));
  page.focus();
  await windowsKey(page, "t", "KeyT", { ctrlKey: true, altKey: true });
  const down = input.mock.calls.map(([m]) => m as PreviewStreamInput).find((m) => m.type === "key" && m.action === "down");
  expect(down).toMatchObject({ key: "t", modifiers: 3 });
  expect(down && "text" in down ? down.text : undefined).toBeUndefined();
});
