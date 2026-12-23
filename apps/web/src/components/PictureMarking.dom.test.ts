// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, type Bot, type InstanceInfo } from "@/state/store";
import { AttachmentPreviewDialog } from "./ImagePreviewDialog";
import type { ViewerImage } from "./MessageImages";
import { PictureMarking } from "./PictureMarking";

const engine = (images: boolean): InstanceInfo => ({
  instanceId: "here", driverKind: "claudeAgent", displayName: "Desk AI", access: "subscription",
  snapshot: { state: "available", version: "2.1.300", authenticated: true },
  models: { default: "desk-model", options: [{ id: "desk-model", label: "desk-model" }] }, capabilities: { effortLevels: [], images },
});
const juniper: Bot = { id: "juniper", threadId: "thread", name: "Juniper", title: "", description: "", color: "green",
  modelSelection: { instanceId: "here", model: "desk-model" }, notifications: true, unread: false, messages: [] };
const page: ViewerImage = { src: "/api/attachments/page.png", name: "page.png", path: "/files/page.png" };

let root: Root;
const onClose = vi.fn();

async function show({ canWrite = true, seesPictures = true, image = page as ViewerImage | null } = {}) {
  const value = { state: { ...initialState, connected: true, instances: [engine(seesPictures)], bots: [juniper] },
    dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  const viewer = image && createElement(AttachmentPreviewDialog, { image, onClose });
  await act(async () => root.render(createElement(BotEditorStore, { value, children: createElement(PictureMarking, { bot: juniper, canWrite, children: viewer }) })));
  const picture = document.querySelector<HTMLImageElement>("[data-media-viewer] img");
  if (!picture) return;
  Object.defineProperty(picture, "naturalWidth", { value: 400 });
  Object.defineProperty(picture, "naturalHeight", { value: 300 });
  await act(async () => { picture.dispatchEvent(new Event("load")); });
}

const button = (label: string) => document.querySelector<HTMLButtonElement>(`[data-media-viewer] button[aria-label="${label}"]`);
const badges = () => [...document.querySelectorAll('[data-media-viewer] button[aria-label^="Edit "]')].map((badge) => badge.getAttribute("aria-label"));
const field = () => document.querySelector<HTMLTextAreaElement>("[data-media-viewer] textarea");
const press = (key: string, mods: KeyboardEventInit = {}) => act(async () => { document.activeElement!.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...mods })); });

async function clickAt(clientX: number, clientY: number) {
  const surface = document.querySelector("[data-picture-marks]")!;
  for (const type of ["pointerdown", "pointerup"]) await act(async () => { surface.dispatchEvent(new PointerEvent(type, { bubbles: true, pointerId: 1, button: 0, clientX, clientY })); });
}

async function write(note: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field(), note);
    field()!.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  setLocale("en");
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async () => new Response("{}")));
  vi.spyOn(Element.prototype, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 400, 300));
  Element.prototype.setPointerCapture ??= () => {};
  onClose.mockReset();
  root = createRoot(document.body.appendChild(document.createElement("div")));
});

afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("marking up a picture in the viewer", () => {
  it("offers the pencil only where the person can write to a bot that sees pictures", async () => {
    await show();
    expect(button("Mark up image")).not.toBeNull();
    await show({ canWrite: false });
    expect(button("Mark up image")).toBeNull();
    await show({ seesPictures: false });
    expect(button("Mark up image")).toBeNull();
    await show({ image: { src: "https://example.com/page.png", name: "page.png" } });
    expect(button("Mark up image")).toBeNull();
  });

  it("keeps a note on Enter, drops an empty mark on Esc and takes back a changed note on Esc, without closing", async () => {
    await show();
    await act(async () => button("Mark up image")!.click());
    await clickAt(100, 100);
    await press("Escape");
    expect(field()).toBeNull();
    expect(badges()).toEqual([]);

    await clickAt(100, 100);
    await write("greener");
    await press("Enter");
    expect(field()).toBeNull();
    expect(badges()).toEqual(["Edit 1: greener"]);

    await act(async () => button("Edit 1: greener")!.click());
    await write("redder");
    await press("Escape");
    expect(badges()).toEqual(["Edit 1: greener"]);
    expect(onClose).not.toHaveBeenCalled();

    await press("Escape");
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it("still has the unsent marks when the picture is opened again", async () => {
    await show();
    await act(async () => button("Mark up image")!.click());
    await clickAt(200, 200);
    await write("bigger");
    await press("Enter");
    await show({ image: null });
    expect(document.querySelector("[data-media-viewer]")).toBeNull();
    await show();
    expect(badges()).toEqual(["Edit 1: bigger"]);
  });
});
