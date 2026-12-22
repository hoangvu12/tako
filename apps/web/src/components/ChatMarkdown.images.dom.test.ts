// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { ChatMarkdown } from "./ChatMarkdown";
import { AttachmentPreviewDialog } from "./ImagePreviewDialog";

const message = { threadId: "thread-1", messageId: "message-1" };
const FOUR = "Here are the screens:\n\n![one](/workspace/one.png)\n\n![two](/workspace/two.png)\n![three](/workspace/three.png)\n\n![four](/workspace/four.png)";

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  for (const name of ["clientWidth", "clientHeight"] as const) {
    Object.defineProperty(HTMLElement.prototype, name, { configurable: true, get: () => (name === "clientWidth" ? 1000 : 800) });
  }
  vi.stubGlobal("IntersectionObserver", undefined);
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  for (const name of ["clientWidth", "clientHeight"] as const) delete (HTMLElement.prototype as Partial<HTMLElement>)[name];
});

async function reply(text: string) {
  await act(async () => root.render(createElement(ChatMarkdown, { text, message })));
  await act(async () => {
    for (const picture of host.querySelectorAll("img")) picture.dispatchEvent(new Event("load"));
  });
}

async function openPicture(name: string) {
  const thumbnail = [...host.querySelectorAll<HTMLElement>("[role=button]")].find((button) => button.querySelector(`img[alt="${name}"]`))!;
  await act(async () => thumbnail.click());
}

async function press(key: string) {
  await act(async () => { (document.activeElement ?? window).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
}

const viewer = () => document.querySelector<HTMLElement>("[role=dialog]");
const shown = () => viewer()?.getAttribute("aria-label");
const position = () => viewer()?.querySelector('button[aria-label="Previous image"]')?.nextElementSibling?.textContent;

const rows = () => [...host.querySelectorAll("[data-image-row]")].map((row) => [...row.querySelectorAll("img")].map((picture) => picture.alt));

describe("pictures in a reply", () => {
  it("sit in one row when nothing but pictures stands between them", async () => {
    await reply(FOUR);
    expect(rows()).toEqual([["one", "two", "three", "four"]]);
  });

  it("stay in their text when a paragraph holds words too", async () => {
    await reply("Before ![first](/workspace/first.png) and after\n\n![second](/workspace/second.png)\n\nThen ![third](/workspace/third.png)");
    expect(rows()).toEqual([]);
  });

  it("open in one viewer that the arrow keys move through, with its counter", async () => {
    await reply(FOUR);
    await openPicture("two");
    expect(shown()).toContain("two");
    expect(position()).toBe("2 of 4");
    await press("ArrowRight");
    expect(shown()).toContain("three");
    expect(position()).toBe("3 of 4");
    await press("ArrowLeft");
    await press("ArrowLeft");
    expect(position()).toBe("1 of 4");
    await press("ArrowLeft");
    expect(position()).toBe("1 of 4");
  });

  it("close on Escape", async () => {
    await reply(FOUR);
    await openPicture("four");
    expect(position()).toBe("4 of 4");
    await press("Escape");
    expect(viewer()).toBeNull();
  });

  it("keep a picture beside text in the reply's set", async () => {
    await reply("Before ![first](/workspace/first.png) and after\n\n![second](/workspace/second.png)");
    await openPicture("second");
    expect(position()).toBe("2 of 2");
  });

  it("open a single picture without arrows or a counter", async () => {
    await reply("Done:\n\n![only](/workspace/only.png)");
    await openPicture("only");
    expect(shown()).toContain("only");
    expect(viewer()?.querySelector('button[aria-label="Previous image"]')).toBeNull();
    await press("ArrowRight");
    expect(shown()).toContain("only");
  });
});

describe("the viewer on a touch screen", () => {
  const pictures = [{ src: "/a.png", name: "a.png" }, { src: "/b.png", name: "b.png" }, { src: "/c.png", name: "c.png" }];

  async function swipe(from: number, to: number, pause = 0) {
    const picture = viewer()!.querySelector<HTMLImageElement>("img")!;
    const at = (type: string, x: number) => picture.dispatchEvent(new PointerEvent(type, { pointerId: 7, pointerType: "touch", clientX: x, clientY: 400, bubbles: true }));
    const wait = () => new Promise((resolve) => setTimeout(resolve, pause));
    await act(async () => {
      at("pointerdown", from);
      at("pointermove", (from + to) / 2);
      at("pointermove", to);
      await wait();
      at("pointerup", to);
    });
  }

  it("goes to the next picture on a swipe left and back on a swipe right, and stops at the ends", async () => {
    await act(async () => root.render(createElement(AttachmentPreviewDialog, { image: pictures[0]!, images: pictures, initialIndex: 0, onClose: () => {} })));
    await swipe(700, 300);
    expect(position()).toBe("2 of 3");
    await swipe(300, 700);
    expect(position()).toBe("1 of 3");
    await swipe(300, 700);
    expect(position()).toBe("1 of 3");
  });

  it("stays on the picture after a short drag", async () => {
    await act(async () => root.render(createElement(AttachmentPreviewDialog, { image: pictures[0]!, images: pictures, initialIndex: 0, onClose: () => {} })));
    await swipe(500, 470, 150);
    expect(position()).toBe("1 of 3");
  });
});
