// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { PreviewImage } from "@/components/organisms/attachments/AttachmentPreview";
import { AttachmentPreviewDialog } from "./ImagePreviewDialog";

const pictures: PreviewImage[] = [
  { src: "/a.png", name: "a.png", path: "/files/a.png" },
  { src: "/b.png", name: "b.png" },
  { src: "/c.png", name: "c.png" },
];

let host: HTMLDivElement;
let root: Root;
let opener: HTMLButtonElement;
const onClose = vi.fn();
const restore: Array<() => void> = [];

function stageSize(width: number, height: number) {
  for (const [name, value] of [["clientWidth", width], ["clientHeight", height]] as const) {
    const before = Object.getOwnPropertyDescriptor(HTMLElement.prototype, name);
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => value });
    restore.push(() => before ? Object.defineProperty(HTMLElement.prototype, name, before) : delete (HTMLElement.prototype as Partial<HTMLElement>)[name]);
  }
}

async function open(images: PreviewImage[], index = 0) {
  await act(async () => root.render(createElement(AttachmentPreviewDialog, { image: images[index]!, images, initialIndex: index, onClose })));
}

async function load(name: string, w: number, h: number) {
  const picture = document.querySelector<HTMLImageElement>(`[data-media-viewer] img[alt="${name}"]`)!;
  Object.defineProperty(picture, "naturalWidth", { value: w });
  Object.defineProperty(picture, "naturalHeight", { value: h });
  await act(async () => { picture.dispatchEvent(new Event("load")); });
  return picture;
}

async function press(key: string, mods: KeyboardEventInit = {}) {
  await act(async () => { (document.activeElement ?? window).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...mods })); });
}

const button = (label: string) => document.querySelector<HTMLButtonElement>(`[data-media-viewer] button[aria-label="${label}"]`)!;
const zoom = () => button("Switch between fit and actual size").textContent;
const position = () => button("Previous image").nextElementSibling!.textContent;
const copyStatus = () => document.querySelector("[data-viewer-controls] [role=status]")!.textContent;
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });

function clipboard(value: Partial<Clipboard>) {
  Object.defineProperty(navigator, "clipboard", { configurable: true, value });
  restore.push(() => delete (navigator as Partial<Navigator> & { clipboard?: Clipboard }).clipboard);
}

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  stageSize(1000, 800);
  opener = document.createElement("button");
  document.body.append(opener);
  opener.focus();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  onClose.mockReset();
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  opener.remove();
  restore.splice(0).reverse().forEach((undo) => undo());
  vi.unstubAllGlobals();
});

describe("the desktop image viewer", () => {
  it("fits a large picture, never enlarges a small one, and zooms with the keys", async () => {
    await open(pictures);
    await load("a.png", 3000, 2000);
    expect(zoom()).toBe("29%");
    await press("=", { ctrlKey: true });
    expect(zoom()).toBe("33%");
    await press("=", { metaKey: true });
    expect(zoom()).toBe("50%");
    await press("-", { ctrlKey: true });
    expect(zoom()).toBe("33%");
    await press("1", { ctrlKey: true });
    expect(zoom()).toBe("100%");
    await press("0", { ctrlKey: true });
    expect(zoom()).toBe("29%");
    await press("ArrowRight");
    await load("b.png", 200, 100);
    expect(zoom()).toBe("100%");
  });

  it("keeps every key and wheel from reaching the app behind it", async () => {
    const reachedApp: string[] = [];
    const appKey = (event: KeyboardEvent) => reachedApp.push(event.key);
    const appWheel = () => reachedApp.push("wheel");
    window.addEventListener("keydown", appKey);
    window.addEventListener("wheel", appWheel);
    restore.push(() => { window.removeEventListener("keydown", appKey); window.removeEventListener("wheel", appWheel); });
    await open(pictures);
    await load("a.png", 3000, 2000);
    await press("1", { ctrlKey: true });
    await press("=", { ctrlKey: true });
    await press("0", { ctrlKey: true });
    await press("f", { ctrlKey: true });
    await press("k", { metaKey: true });
    expect(zoom()).toBe("29%");
    const wheel = new WheelEvent("wheel", { deltaY: -100, bubbles: true, cancelable: true });
    Object.defineProperty(wheel, "ctrlKey", { value: true });
    await act(async () => { document.querySelector("[data-viewer-controls]")!.dispatchEvent(wheel); });
    expect(wheel.defaultPrevented).toBe(true);
    expect(zoom()).not.toBe("29%");
    expect(reachedApp).toEqual([]);
  });

  it("takes focus back when something behind it grabs it", async () => {
    await open(pictures);
    await act(async () => opener.focus());
    expect(document.activeElement).toBe(document.querySelector("[data-media-viewer]"));
  });

  it("zooms a very wide picture no further out than its fit, and Zoom out there changes nothing", async () => {
    await open(pictures);
    await load("a.png", 20000, 1000);
    expect(zoom()).toBe("4%");
    await press("-", { ctrlKey: true });
    expect(zoom()).toBe("4%");
    await act(async () => button("Zoom out").click());
    expect(zoom()).toBe("4%");
    const wheel = new WheelEvent("wheel", { deltaY: 100, bubbles: true, cancelable: true });
    Object.defineProperty(wheel, "ctrlKey", { value: true });
    await act(async () => { document.querySelector("[data-viewer-controls]")!.dispatchEvent(wheel); });
    expect(zoom()).toBe("4%");
    await act(async () => button("Switch between fit and actual size").click());
    expect(zoom()).toBe("100%");
    await act(async () => button("Switch between fit and actual size").click());
    expect(zoom()).toBe("4%");
    await press("=", { ctrlKey: true });
    expect(zoom()).toBe("10%");
  });

  it("drops a drag left over from the previous picture", async () => {
    await open(pictures);
    const first = await load("a.png", 3000, 2000);
    await press("1", { ctrlKey: true });
    await act(async () => { first.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerId: 7, clientX: 500, clientY: 400 })); });
    await press("ArrowRight");
    const second = await load("b.png", 3000, 2000);
    await act(async () => { second.dispatchEvent(new PointerEvent("pointermove", { bubbles: true, pointerId: 7, clientX: 300, clientY: 300 })); });
    expect(zoom()).toBe("29%");
    await act(async () => button("Switch between fit and actual size").click());
    expect(zoom()).toBe("100%");
  });

  it("toggles fit and actual size from the zoom percentage", async () => {
    await open(pictures);
    await load("a.png", 3000, 2000);
    await act(async () => button("Switch between fit and actual size").click());
    expect(zoom()).toBe("100%");
    await act(async () => button("Switch between fit and actual size").click());
    expect(zoom()).toBe("29%");
  });

  it("zooms no further out than 10% and no further in than 1600%", async () => {
    await open(pictures);
    await load("a.png", 3000, 2000);
    for (let step = 0; step < 6; step += 1) await act(async () => button("Zoom out").click());
    expect(zoom()).toBe("10%");
    for (let step = 0; step < 20; step += 1) await press("+", { ctrlKey: true });
    expect(zoom()).toBe("1600%");
  });

  it("moves between pictures with the arrows and stops at the first and the last", async () => {
    await open(pictures);
    expect(position()).toBe("1 of 3");
    expect(button("Previous image").disabled).toBe(true);
    await press("ArrowLeft");
    expect(position()).toBe("1 of 3");
    for (let step = 0; step < 4; step += 1) await press("ArrowRight");
    expect(position()).toBe("3 of 3");
    expect(button("Next image").disabled).toBe(true);
    await act(async () => button("Previous image").click());
    expect(position()).toBe("2 of 3");
  });

  it("closes on Escape and gives focus back to what opened it", async () => {
    await open(pictures);
    expect(document.activeElement).not.toBe(opener);
    await press("Escape");
    expect(onClose).toHaveBeenCalledOnce();
    await act(async () => root.unmount());
    root = createRoot(host);
    expect(document.activeElement).toBe(opener);
  });

  it("copies the picture to the clipboard as a PNG, and says so when the browser refuses", async () => {
    const written: Array<Record<string, Promise<Blob>>> = [];
    let refuse = false;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Blob(["png"], { type: "image/png" }))));
    vi.stubGlobal("ClipboardItem", class { constructor(readonly items: Record<string, Promise<Blob>>) { written.push(items); } });
    clipboard({ write: async () => { if (refuse) throw new DOMException("denied", "NotAllowedError"); } });
    await open(pictures);
    await load("a.png", 300, 200);
    await press("c", { ctrlKey: true });
    await settle();
    expect(Object.keys(written[0]!)).toEqual(["image/png"]);
    expect((await written[0]!["image/png"]).type).toBe("image/png");
    expect(copyStatus()).toBe("Image copied");
    refuse = true;
    await act(async () => button("Copy image").click());
    await settle();
    expect(copyStatus()).toBe("Couldn't copy the image. Try download instead.");
  });

  it("drops a copy that finishes after moving to the next picture", async () => {
    let finish = () => {};
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new Blob(["png"], { type: "image/png" }))));
    vi.stubGlobal("ClipboardItem", class { constructor(readonly items: Record<string, Promise<Blob>>) {} });
    clipboard({ write: () => new Promise<void>((resolve) => { finish = resolve; }) });
    await open(pictures);
    await load("a.png", 300, 200);
    await press("c", { ctrlKey: true });
    await press("ArrowRight");
    await act(async () => finish());
    await settle();
    expect(copyStatus()).toBe("");
  });

  it("says so when the path can't be copied", async () => {
    clipboard({ writeText: async () => { throw new DOMException("denied", "NotAllowedError"); } });
    await open(pictures);
    const picture = await load("a.png", 300, 200);
    await act(async () => { picture.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); });
    await act(async () => document.querySelector<HTMLButtonElement>("[role=group] button:last-child")!.click());
    await settle();
    expect(copyStatus()).toBe("Couldn't copy the path.");
  });

  it("offers Copy image and Copy path on a right click, and Copy path only where the picture has one", async () => {
    const texts: string[] = [];
    clipboard({ writeText: async (text: string) => { texts.push(text); } });
    await open(pictures);
    const picture = await load("a.png", 300, 200);
    await act(async () => { picture.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, clientX: 40, clientY: 40 })); });
    const menu = () => [...document.querySelectorAll("[role=group] button")].map((item) => item.textContent);
    expect(menu()).toEqual(["Copy image", "Copy path"]);
    await act(async () => document.querySelector<HTMLButtonElement>("[role=group] button:last-child")!.click());
    await settle();
    expect(texts).toEqual(["/files/a.png"]);
    expect(menu()).toEqual([]);
    await press("ArrowRight");
    const next = await load("b.png", 300, 200);
    await act(async () => { next.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })); });
    expect(menu()).toEqual(["Copy image"]);
  });
});
