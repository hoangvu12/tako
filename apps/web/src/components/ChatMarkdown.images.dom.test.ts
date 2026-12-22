// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { AttachmentGallery } from "./AttachmentGallery";
import { ChatMarkdown } from "./ChatMarkdown";
import { AttachmentPreviewDialog } from "./ImagePreviewDialog";
import { MessageImageViewer } from "./MessageImages";

const message = { threadId: "thread-1", messageId: "message-1" };
const pictures = (count: number, at = (index: number) => `/workspace/pic-${index}.png`) =>
  Array.from({ length: count }, (_, index) => `![pic ${index + 1}](${at(index + 1)})`).join("\n\n");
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

async function loaded() {
  await act(async () => {
    for (const picture of host.querySelectorAll("img")) picture.dispatchEvent(new Event("load"));
  });
}

async function show(element: ReactNode) {
  await act(async () => root.render(element));
  await loaded();
}

const reply = (text: string) => show(createElement(ChatMarkdown, { text, message }));

const visible = (element: Element) => !element.closest("[hidden]");
const buttons = () => [...host.querySelectorAll<HTMLElement>("[role=button], button")].filter(visible);
const tiles = () => buttons().map((button) => button.getAttribute("aria-label") ?? button.textContent);

async function click(name: string) {
  const target = buttons().find((button) => (button.getAttribute("aria-label") ?? button.textContent) === name);
  if (!target) throw new Error(`no button "${name}" among ${JSON.stringify(tiles())}`);
  await act(async () => target.click());
}

async function press(key: string) {
  await act(async () => { (document.activeElement ?? window).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
}

const viewers = () => document.querySelectorAll("[role=dialog]");
const shown = () => viewers()[0]?.getAttribute("aria-label");
const counter = () => [...document.querySelectorAll("[role=dialog] [role=toolbar] span")].map((span) => span.textContent).find((text) => /^\d+ of \d+$/.test(text ?? ""));
const alerts = () => [...host.querySelectorAll("[role=alert]")].map((alert) => alert.textContent);

describe("pictures in a reply", () => {
  it.each([
    [1, ["Open image full screen"]],
    [2, ["Preview pic 1", "Preview pic 2"]],
    [3, ["Preview pic 1", "Preview pic 2", "Preview pic 3"]],
    [4, ["Preview pic 1", "Preview pic 2", "Preview pic 3", "Preview pic 4"]],
    [10, ["Preview pic 1", "Preview pic 2", "Preview pic 3", "Open the remaining 7 images full screen"]],
  ])("show %i pictures as an album of at most four tiles", async (count, expected) => {
    await reply(`Here:\n\n${pictures(count)}`);
    expect(tiles()).toEqual(expected);
  });

  it("count the pictures past the fourth tile on it", async () => {
    await reply(pictures(10));
    expect(host.textContent).toContain("+6");
    await reply(pictures(4));
    expect(host.textContent).not.toMatch(/\+\d/);
  });

  it("open at the fourth picture from the +N tile, and reach every picture from there", async () => {
    await reply(pictures(10));
    await click("Open the remaining 7 images full screen");
    expect(counter()).toBe("4 of 10");
    for (let step = 0; step < 6; step++) await press("ArrowRight");
    expect(counter()).toBe("10 of 10");
    expect(shown()).toContain("pic 10");
  });

  it("stay in their text when a paragraph holds words too, and join the reply's set", async () => {
    await reply("Before ![first](/workspace/first.png) and after\n\n![second](/workspace/second.png)");
    expect(host.querySelector("p")?.textContent).toBe("Before  and after");
    await click("Open image full screen");
    expect(counter()).toBe("1 of 2");
  });

  it("move with the arrow keys, stop at the ends and close on Escape", async () => {
    await reply(FOUR);
    await click("Preview two");
    expect(shown()).toContain("two");
    expect(counter()).toBe("2 of 4");
    await press("ArrowRight");
    expect(shown()).toContain("three");
    await press("ArrowLeft");
    await press("ArrowLeft");
    await press("ArrowLeft");
    expect(counter()).toBe("1 of 4");
    await press("Escape");
    expect(viewers()).toHaveLength(0);
  });

  it("open a single picture without arrows or a counter", async () => {
    await reply("Done:\n\n![only](/workspace/only.png)");
    await click("Open image full screen");
    expect(shown()).toContain("only");
    expect(counter()).toBeUndefined();
    await press("ArrowRight");
    expect(shown()).toContain("only");
  });

  it("say a picture is unavailable inside the album when its address is refused", async () => {
    await reply(pictures(3, (index) => (index === 2 ? "ftp://example.com/two.png" : `/workspace/pic-${index}.png`)));
    expect(alerts()).toEqual(["Image unavailable"]);
    expect(tiles()).toEqual(["Preview pic 1", "Preview pic 3"]);
  });
});

describe("one viewer for a whole message", () => {
  it("walks every reply block and the attached pictures in reading order", async () => {
    await show(createElement(MessageImageViewer, null,
      createElement(ChatMarkdown, { text: "First:\n\n![alpha](/workspace/alpha.png)", message }),
      createElement(AttachmentGallery, { images: ["/workspace/beta.png"], message }),
      createElement(ChatMarkdown, { text: pictures(2), message }),
    ));
    await click("Preview pic 2");
    expect(viewers()).toHaveLength(1);
    expect(counter()).toBe("4 of 4");
    await press("ArrowLeft");
    await press("ArrowLeft");
    expect(shown()).toContain("beta.png");
    await press("ArrowLeft");
    expect(shown()).toContain("alpha");
  });

  it("takes in pictures that stream in while it is open and lets go of ones an edit removes", async () => {
    await reply(pictures(2));
    await click("Preview pic 1");
    expect(counter()).toBe("1 of 2");
    await reply(pictures(3));
    expect(counter()).toBe("1 of 3");
    expect(shown()).toContain("pic 1");
    await reply(pictures(1));
    expect(viewers()).toHaveLength(1);
    expect(counter()).toBeUndefined();
    expect(shown()).toContain("pic 1");
  });

  it("keeps the first picture in place when a second one streams in", async () => {
    await reply("![pic 1](/workspace/pic-1.png)");
    buttons()[0]!.focus();
    await reply(`${pictures(2)}`);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Preview pic 1");
  });
});

describe("pictures from other sites", () => {
  const external = (tag: string) => (index: number) => `https://example.com/${tag}/${index}.png`;

  it("load together from the album, folded ones included, and stay loaded as the reply grows", async () => {
    await reply(pictures(6, external("album")));
    expect(tiles()).toEqual(["Load images"]);
    await click("Load images");
    await loaded();
    expect(tiles()).toEqual(["Preview pic 1", "Preview pic 2", "Preview pic 3", "Open the remaining 3 images full screen"]);
    await click("Open the remaining 3 images full screen");
    await press("ArrowRight");
    await press("ArrowRight");
    expect(counter()).toBe("6 of 6");
    await press("Escape");
    await reply(pictures(7, external("album")));
    expect(tiles()).toEqual(["Preview pic 1", "Preview pic 2", "Preview pic 3", "Open the remaining 4 images full screen", "Load images"]);
  });
});

describe("the viewer on a touch screen", () => {
  const images = [{ src: "/a.png", name: "a.png" }, { src: "/b.png", name: "b.png" }, { src: "/c.png", name: "c.png" }];

  async function swipe(from: number, to: number, pause = 0) {
    const picture = viewers()[0]!.querySelector<HTMLImageElement>("img")!;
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
    await act(async () => root.render(createElement(AttachmentPreviewDialog, { image: images[0]!, images, initialIndex: 0, onClose: () => {} })));
    await swipe(700, 300);
    expect(counter()).toBe("2 of 3");
    await swipe(300, 700);
    expect(counter()).toBe("1 of 3");
    await swipe(300, 700);
    expect(counter()).toBe("1 of 3");
  });

  it("stays on the picture after a short drag", async () => {
    await act(async () => root.render(createElement(AttachmentPreviewDialog, { image: images[0]!, images, initialIndex: 0, onClose: () => {} })));
    await swipe(500, 470, 150);
    expect(counter()).toBe("1 of 3");
  });
});
