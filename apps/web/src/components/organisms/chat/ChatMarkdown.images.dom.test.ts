// @vitest-environment happy-dom
import { act, createElement, createRef, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { AttachmentGallery } from "@/components/organisms/attachments/AttachmentGallery";
import { ChatMarkdown } from "./ChatMarkdown";
import { AttachmentPreviewDialog } from "@/components/organisms/picture-viewer/ImagePreviewDialog";
import { splitReplyBlocks } from "../../../../../../packages/shared/formatted-reply";
import { splitConversationalReply } from "../../../../../../packages/shared/reply-style";
import { messageImageTargetAt } from "../../../../../server/message-file";
import { ConversationImageViewer, MessageImageViewer } from "@/components/organisms/attachments/MessageImages";
import { setPhoneBridge } from "@/lib/phone-bridge";
import { PlatformContext, type MobilePlatform } from "@/mobile/platform";
import { ViewerHost } from "@/mobile/viewers/ViewerHost";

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

const visible = (element: Element) => !element.closest("[hidden], [inert]");
const buttons = () => [...host.querySelectorAll<HTMLElement>("[role=button], button")].filter(visible);
const tiles = () => buttons().map((button) => button.getAttribute("aria-label") ?? button.textContent);

async function click(name: string, messageId?: string) {
  const target = buttons().find((button) => (!messageId || button.closest(`[data-mid=${messageId}]`)) && (button.getAttribute("aria-label") ?? button.textContent) === name);
  if (!target) throw new Error(`no button "${name}" among ${JSON.stringify(tiles())}`);
  await act(async () => target.click());
}

async function press(key: string) {
  await act(async () => { (document.activeElement ?? window).dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true })); });
}

const viewers = () => document.querySelectorAll("[role=dialog]");
const shown = () => viewers()[0]?.getAttribute("aria-label") ?? document.getElementById(viewers()[0]?.getAttribute("aria-labelledby") ?? "")?.textContent;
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

  it("open from +N at the first picture past the third that can be shown, even when the fourth cannot", async () => {
    await reply(pictures(5, (index) => (index === 4 ? "ftp://example.com/four.png" : `/workspace/pic-${index}.png`)));
    await click("Open the remaining 2 images full screen");
    expect(shown()).toContain("pic 5");
    expect(counter()).toBe("4 of 4");
  });

  it("open from +N at the first picture past the third that loaded", async () => {
    await reply(pictures(5));
    await act(async () => { host.querySelector("img[alt='pic 4']")!.dispatchEvent(new Event("error")); });
    await click("Open the remaining 2 images full screen");
    expect(shown()).toContain("pic 5");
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
      createElement(AttachmentGallery, { images: [{ path: "/workspace/beta.png", name: "beta.png", private: true }], message }),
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

  it("asks for each picture by its place in the whole message when the reply is drawn in blocks", async () => {
    const text = "![first](/workspace/first.png)\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n![second](/workspace/second.png)";
    await show(createElement(MessageImageViewer, null, ...splitReplyBlocks(text).map((block) =>
      createElement(ChatMarkdown, { key: block.start, text: block.text, sourceStart: block.start, message }))));
    const asked = [...host.querySelectorAll("img")].map((picture) => new URL(picture.src, "http://app.test").searchParams.get("ref"));
    expect(asked.map((ref) => messageImageTargetAt(text, Number(ref)))).toEqual(["/workspace/first.png", "/workspace/second.png"]);
  });

  it("draws a conversational reply's run of pictures as one album, each asked for by its place in the message", async () => {
    const text = `Here they are:\n\n${pictures(4)}\n\nWhich one?`;
    await show(createElement(MessageImageViewer, null, ...splitConversationalReply(text).map((part) =>
      createElement(ChatMarkdown, { key: part.start, text: part.text, sourceStart: part.start, message }))));
    expect(tiles()).toEqual(["Preview pic 1", "Preview pic 2", "Preview pic 3", "Preview pic 4"]);
    const asked = [...host.querySelectorAll("img")].map((picture) => new URL(picture.src, "http://app.test").searchParams.get("ref"));
    expect(asked.map((ref) => messageImageTargetAt(text, Number(ref)))).toEqual([1, 2, 3, 4].map((index) => `/workspace/pic-${index}.png`));
  });

  it("keeps the first picture in place when a second one streams in", async () => {
    await reply("![pic 1](/workspace/pic-1.png)");
    buttons()[0]!.focus();
    await reply(`${pictures(2)}`);
    expect(document.activeElement?.getAttribute("aria-label")).toBe("Preview pic 1");
  });
});

describe("one viewer for the whole conversation", () => {
  const picture = (name: string) => `![${name}](/workspace/${name}.png)`;
  const conversation = (messages: Record<string, string>, id = "chat-1", loaded = Object.keys(messages)) => {
    const transcript = createRef<HTMLDivElement>();
    return createElement("div", { ref: transcript }, createElement(ConversationImageViewer, { conversation: id, transcript, messages: loaded.map((messageId) => ({ id: messageId })), children: Object.entries(messages).map(([messageId, text]) =>
      createElement("div", { key: messageId, "data-mid": messageId }, createElement(MessageImageViewer, null, createElement(ChatMarkdown, { text, message: { threadId: "thread-1", messageId } })))) }));
  };
  const strip = () => [...document.querySelectorAll<HTMLImageElement>("[role=dialog] button[aria-label^='View media'] img")].map((image) => /messages\/(\w+)\//.exec(image.src)?.[1]);
  const thumbs = () => strip().length;

  it("moves across messages in chat order and counts within the message on screen", async () => {
    await show(conversation({ one: picture("a"), two: `${picture("b")}\n\n${picture("c")}`, three: picture("d") }));
    await click("Preview b");
    expect(thumbs()).toBe(4);
    expect(counter()).toBe("1 of 2");
    await press("ArrowRight");
    expect(counter()).toBe("2 of 2");
    await press("ArrowRight");
    expect(shown()).toContain("d");
    expect(counter()).toBeUndefined();
    for (let step = 0; step < 5; step++) await press("ArrowLeft");
    expect(shown()).toBe("Preview a");
  });

  it("leaves out other messages' pictures that wait for consent, were refused or sit under a spoiler", async () => {
    const waiting = "https://example.com/conversation/waiting.png";
    await show(conversation({ one: picture("a"), two: `![waiting](${waiting})`, three: "![refused](ftp://example.com/refused.png)", four: `~~${picture("secret")}~~`, five: picture("b") }));
    await act(async () => buttons()[0]!.click());
    expect(thumbs()).toBe(2);
    expect([...document.querySelectorAll("img")].some((image) => image.src === waiting)).toBe(false);
    await press("ArrowRight");
    expect(shown()).toBe("Preview b");
  });

  it("leaves out another message's picture that failed until a retry loads it", async () => {
    await show(conversation({ one: picture("a"), two: picture("b") }));
    const failing = host.querySelector<HTMLImageElement>("[data-mid=two] img")!;
    const source = failing.src;
    await act(async () => { failing.dispatchEvent(new Event("error")); });
    await act(async () => buttons()[0]!.click());
    expect([...viewers()[0]!.querySelectorAll("img")].map((image) => image.src)).not.toContain(source);
    await press("ArrowRight");
    expect(shown()).toBe("Preview a");
    await press("Escape");
    await click("Try again to load b");
    await loaded();
    await act(async () => buttons()[0]!.click());
    await press("ArrowRight");
    expect(shown()).toBe("Preview b");
  });

  it("keeps a deleted message's picture in its place until the person moves off it", async () => {
    const chat = { one: picture("a"), two: picture("b"), three: picture("c") };
    for (const [key, next] of [["ArrowLeft", "Preview a"], ["ArrowRight", "Preview c"]] as const) {
      await show(conversation(chat));
      await act(async () => buttons()[1]!.click());
      await show(conversation({ one: chat.one, three: chat.three }));
      expect(shown()).toBe("Preview b");
      expect(thumbs()).toBe(3);
      await press(key);
      expect(shown()).toBe(next);
      expect(thumbs()).toBe(2);
      await press("Escape");
    }
  });

  it("keeps the pictures it opened with, in their order, while other messages are drawn, sent or streamed", async () => {
    const chat = { one: picture("a"), two: picture("b"), three: picture("c"), four: picture("d") };
    const all = Object.keys(chat);
    await show(conversation({ three: chat.three, four: chat.four }, "chat-1", all));
    await click("Open image full screen", "three");
    await show(conversation({ ...chat, four: `${chat.four}\n\n${picture("e")}`, five: picture("f") }));
    expect(shown()).toBe("Preview c");
    expect(strip()).toEqual(["three", "four"]);
    await press("ArrowLeft");
    expect(shown()).toBe("Preview c");
    await press("ArrowRight");
    expect(shown()).toBe("Preview d");
    await press("ArrowRight");
    expect(shown()).toBe("Preview d");
    await press("Escape");
    await click("Open image full screen", "three");
    expect(strip()).toEqual(["one", "two", "three", "four", "four", "five"]);
  });

  it("keeps pictures of loaded messages whose rows leave the screen", async () => {
    const chat = { one: picture("a"), two: picture("b"), three: picture("c") };
    await show(conversation(chat));
    await click("Open image full screen", "three");
    await show(conversation({ three: chat.three }, "chat-1", Object.keys(chat)));
    await press("ArrowLeft");
    expect(shown()).toBe("Preview b");
    expect(strip()).toEqual(["one", "two", "three"]);
  });

  it("keeps a loaded message's picture when another chat on the page draws a row with the same id", async () => {
    const other = conversation({ two: "Only words." }, "chat-2");
    await show(createElement("div", null, conversation({ one: picture("a"), two: picture("b") }), other));
    await click("Open image full screen", "one");
    await show(createElement("div", null, conversation({ one: picture("a") }, "chat-1", ["one", "two"]), other));
    expect(strip()).toEqual(["one", "two"]);
  });

  it.each([["was revealed", `~~${picture("b")}~~`], ["was plain", picture("b")]])("drops a picture that %s once its row is drawn again as a spoiler, for good", async (_, first) => {
    const chat = { one: picture("a"), two: first, three: picture("c") };
    const all = Object.keys(chat);
    const withoutTwo = { one: chat.one, three: chat.three };
    await show(conversation(chat));
    if (first.startsWith("~~")) await click("Reveal spoiler", "two");
    await click("Open image full screen", "one");
    await show(conversation(withoutTwo, "chat-1", all));
    expect(strip()).toEqual(all);
    await show(conversation({ ...chat, two: `~~${picture("b")}~~` }));
    expect(strip()).toEqual(["one", "three"]);
    await show(conversation(withoutTwo, "chat-1", all));
    expect(strip()).toEqual(["one", "three"]);
    await press("ArrowRight");
    expect(shown()).toBe("Preview c");
  });

  it("drops the picture on screen that failed once the person moves off it, though its row is no longer drawn", async () => {
    const chat = { one: picture("a"), two: picture("b"), three: picture("c") };
    await show(conversation(chat));
    await click("Open image full screen", "two");
    await act(async () => { host.querySelector("[data-mid=two] img")!.dispatchEvent(new Event("error")); });
    await show(conversation({ three: chat.three }, "chat-1", Object.keys(chat)));
    expect(shown()).toBe("Preview b");
    expect(strip()).toEqual(["one", "two", "three"]);
    await press("ArrowRight");
    expect(shown()).toBe("Preview c");
    expect(strip()).toEqual(["one", "three"]);
  });

  it("stays on its picture when the message before it is deleted", async () => {
    await show(conversation({ one: picture("a"), two: picture("b"), three: picture("c") }));
    await click("Open image full screen", "two");
    await show(conversation({ two: picture("b"), three: picture("c") }));
    expect(shown()).toBe("Preview b");
    expect(strip()).toEqual(["two", "three"]);
  });

  it("closes when another conversation opens", async () => {
    await show(conversation({ one: picture("a"), two: picture("b") }));
    await act(async () => buttons()[0]!.click());
    expect(viewers()).toHaveLength(1);
    await show(conversation({ three: picture("c") }, "chat-2"));
    expect(viewers()).toHaveLength(0);
  });

  it("moves across messages in the phone's viewer, by arrow and by thumbnail", async () => {
    const platform = { openExternal: async () => {} } as unknown as MobilePlatform;
    await show(createElement(PlatformContext.Provider, { value: platform },
      createElement(ViewerHost, { rootRef: createRef<HTMLElement>() }),
      conversation({ one: picture("a"), two: picture("b"), three: picture("c") })));
    await act(async () => host.querySelector<HTMLElement>("[data-mid=two] button")!.click());
    expect(shown()).toBe("Preview b");
    await press("ArrowRight");
    expect(shown()).toBe("Preview c");
    await act(async () => document.querySelector<HTMLElement>("[aria-label='View media 1 of 3']")!.click());
    expect(shown()).toBe("Preview a");
  });

  it("keeps a deleted message's picture in its place in the phone's viewer until the person moves off it", async () => {
    const platform = { openExternal: async () => {} } as unknown as MobilePlatform;
    const phone = (messages: Record<string, string>) => show(createElement(PlatformContext.Provider, { value: platform },
      createElement(ViewerHost, { rootRef: createRef<HTMLElement>() }), conversation(messages)));
    await phone({ one: picture("a"), two: picture("b"), three: picture("c"), four: picture("d") });
    await act(async () => host.querySelector<HTMLElement>("[data-mid=two] button")!.click());
    await phone({ one: picture("a"), three: picture("c"), four: picture("d") });
    expect(shown()).toBe("Preview b");
    await press("ArrowRight");
    expect(shown()).toBe("Preview c");
    expect(strip()).toEqual(["one", "three", "four"]);
    await phone({ three: picture("c"), four: picture("d") });
    expect(shown()).toBe("Preview c");
    expect(strip()).toEqual(["three", "four"]);
  });

  it("tells the phone where the picture on screen is each time its list changes", async () => {
    const sent: string[] = [];
    const release = setPhoneBridge({ haptic: () => {}, openLink: () => {}, view: (view) => { if (view.kind === "images") sent.push(`${view.images[view.index]?.name} of ${view.images.length}`); } });
    try {
      await show(conversation({ one: picture("a"), two: picture("b"), three: picture("c") }));
      await click("Open image full screen", "three");
      await show(conversation({ three: picture("c") }));
      expect(sent).toEqual(["c of 3", "c of 1"]);
    } finally {
      release();
    }
  });

  it("settles the next picture in the phone's viewer when a thumbnail is tapped as a pulled one springs back", async () => {
    const platform = { openExternal: async () => {} } as unknown as MobilePlatform;
    await show(createElement(PlatformContext.Provider, { value: platform },
      createElement(ViewerHost, { rootRef: createRef<HTMLElement>() }),
      conversation({ one: picture("a"), two: picture("b") })));
    await act(async () => host.querySelector<HTMLElement>("[data-mid=one] button")!.click());
    const pause = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
    const displaced = () => {
      const offsets: string[] = [];
      for (let element = viewers()[0]!.querySelector<HTMLElement>("img[alt=b]"); element; element = element.parentElement) {
        const y = /translate3d\([^,]+, ([-\d.]+)px/.exec(element.style.transform)?.[1];
        if (y && Math.abs(Number(y)) > 0.5) offsets.push(y);
      }
      return offsets;
    };
    const picturePointer = async (type: string, y: number) => act(async () => { viewers()[0]!.querySelector("img[alt=a]")!.dispatchEvent(new PointerEvent(type, { pointerId: 5, pointerType: "touch", clientX: 200, clientY: y, bubbles: true })); });
    await pause(400);
    await picturePointer("pointerdown", 300);
    await picturePointer("pointermove", 340);
    await picturePointer("pointermove", 380);
    await pause(150);
    await picturePointer("pointermove", 380);
    await picturePointer("pointerup", 380);
    await pause(30);
    expect(displaced()).not.toEqual([]);
    await act(async () => document.querySelector<HTMLElement>("[aria-label='View media 2 of 2']")!.click());
    await pause(700);
    expect(shown()).toBe("Preview b");
    expect(displaced()).toEqual([]);
  });
});

describe("attached pictures under a reply's text", () => {
  it("form the same album with +N instead of a row of thumbnails", async () => {
    const images = Array.from({ length: 10 }, (_, index) => ({ path: `/workspace/pic-${index + 1}.png`, name: `pic-${index + 1}.png`, private: true }));
    await show(createElement(AttachmentGallery, { images, message }));
    expect(tiles()).toEqual(["Preview pic-1.png", "Preview pic-2.png", "Preview pic-3.png", "Open the remaining 7 images full screen"]);
    expect(host.textContent).toContain("+6");
    await click("Open the remaining 7 images full screen");
    expect(counter()).toBe("4 of 10");
  });
});

describe("pictures from other sites", () => {
  const external = (tag: string) => (index: number) => `https://example.com/${tag}/${index}.png`;

  it("load together from the album, folded ones included, and stay loaded as the reply grows", async () => {
    await reply(pictures(6, external("album")));
    expect(tiles()).toEqual(["Open the remaining 3 images full screen", "Load images"]);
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
