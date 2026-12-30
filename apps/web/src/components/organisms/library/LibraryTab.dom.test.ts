// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { handoffAttachmentImagePreview, releaseAttachmentImagePreview } from "@/lib/composer-attachments";
import { loadLocale } from "@/lib/i18n";
import { publishLiveFrame } from "@/lib/live-events";
import { OtherDeviceContext } from "@/lib/other-device";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState, type Bot } from "@/state/store";
import type { SentThing, SentThings } from "../../../../../../packages/shared/sent-things";
import { LibraryTab } from "./LibraryTab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const START = new Date(2026, 5, 10, 12).getTime(), MINUTE = 60_000;
const at = (messageId: string) => ({ threadId: "t1", messageId, part: 0 });
const photo = (id: string, minutesAgo: number): SentThing => ({ kind: "picture", id, name: `${id}.jpg`, path: `/a/${id}.jpg`, at: START - minutesAgo * MINUTE, by: "bot", place: at(id) });
const link: SentThing = { kind: "link", id: "link", url: "https://ferry.example/times", at: START - 30 * MINUTE, by: "person", place: at("link") };

let root: Root, sent: SentThing[], asked: string[], pinRefused: string | null, botId = 0, shownBot: string, isOffline: boolean;

function answer(path: string, init?: RequestInit): Response {
  asked.push(path);
  if (init?.method === "PUT") {
    if (pinRefused) return Response.json({ error: pinRefused }, { status: 500 });
    const { pinned, messageId } = JSON.parse(String(init.body)) as { pinned: boolean; messageId: string };
    sent = sent.map(({ pinned: before, ...thing }) => ({ ...thing, ...((thing.id === messageId ? pinned : before) ? { pinned: true as const } : {}) }) as SentThing);
    return Response.json({ ok: true });
  }
  if (!path.includes("/sent?")) return Response.json({});
  return Response.json({ pinned: sent.filter((thing) => thing.pinned), things: sent.filter((thing) => !thing.pinned), hasMore: false, isEmpty: false } satisfies SentThings);
}

const settle = () => act(async () => { for (let turn = 0; turn < 20; turn += 1) await new Promise((done) => setTimeout(done, 0)); });
async function show() {
  const bot = { id: `b${botId}`, name: shownBot } as Bot;
  const store = { state: { ...initialState, bots: [bot, { id: "other", name: "Sage" } as Bot] }, dispatch() {} } as never;
  await act(async () => root.render(createElement(BotEditorStore, { value: store, children: createElement(OtherDeviceContext, { value: { id: "d1", name: "Laptop", offline: isOffline } }, createElement(LibraryTab, { bot })) })));
  await settle();
}
const arrives = async (change: () => void) => {
  change();
  const askedBefore = asked.length;
  await act(async () => publishLiveFrame({ kind: "list.changed", list: "sent-things" }));
  while (asked.length === askedBefore) await settle();
  await settle();
};
const rows = () => [...document.querySelectorAll<HTMLElement>("[data-library-thing]")];
const row = (id: string) => rows().find((one) => one.dataset.libraryThing === id)!;
const order = () => rows().map((one) => one.dataset.libraryThing);
const groupOf = (id: string) => row(id).closest("section")!.querySelector("h3")!.textContent;
const click = (element: Element) => act(async () => {
  for (const type of ["pointerdown", "pointerup"]) element.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, pointerType: "mouse", button: 0 }));
  element.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true, detail: 1 }));
});
const halfAMinutePasses = () => act(async () => vi.advanceTimersByTime(MINUTE / 2));
async function filterBy(label: string) {
  await click([...document.querySelectorAll("button, [role=radio], [role=tab]")].find(({ textContent }) => textContent === label)!);
  await settle();
}
async function openMenuOf(id: string) {
  await click(row(id).querySelector('button[aria-label^="More for"]')!);
  return [...document.querySelectorAll<HTMLElement>("[role=menuitem]")];
}
async function choose(id: string, label: string) {
  await click((await openMenuOf(id)).find(({ textContent }) => textContent === label)!);
  await settle();
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date", "setInterval", "clearInterval"], now: START });
  forgetAnswers();
  sent = [photo("newest", 0), photo("middle", 10), link, photo("oldest", 50)];
  asked = [];
  pinRefused = null;
  botId += 1;
  shownBot = "Pepper";
  isOffline = false;
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => answer(path, init));
  root = createRoot(document.body.appendChild(document.createElement("div")));
  await show();
});
afterEach(async () => {
  await act(async () => root.unmount());
  await loadLocale("en");
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it("keeps each thing's age right while nothing else happens", async () => {
  expect(row("newest").textContent).toContain("Now");
  await act(async () => vi.advanceTimersByTime(MINUTE));
  expect(row("newest").textContent).toContain("1m");
  expect(row("middle").textContent).toContain("11m");
  await filterBy("Links");
  expect(row("link").textContent).toContain("31m");
  await act(async () => vi.advanceTimersByTime(MINUTE));
  expect(row("link").textContent).toContain("32m");
});

it("puts a thing under This week once its day is over", async () => {
  expect(groupOf("newest")).toBe("Today");
  await act(async () => vi.advanceTimersByTime(13 * 60 * MINUTE));
  expect(groupOf("newest")).toBe("This week");
  expect(row("newest").textContent).toContain("13h");
});

it("follows the app's language", async () => {
  await loadLocale("de");
  await show();
  expect(row("middle").textContent).toContain("Von Pepper");
});

it("downloads a photo that was just sent, also once its first address is gone", async () => {
  const justSent = { kind: "image" as const, id: "a1", path: "/a/newest.jpg", name: "newest.jpg", size: 1, mime: "image/jpeg", previewUrl: "blob:just-sent" };
  handoffAttachmentImagePreview(justSent.path, justSent.previewUrl);
  await filterBy("Media");
  await halfAMinutePasses();
  releaseAttachmentImagePreview(justSent);
  await halfAMinutePasses();
  await choose("newest", "Download");
  expect(asked.at(-1)).toBe("/api/attachments/newest.jpg");
});

it("lists the files of a folder that is pressed, and folds them again", async () => {
  sent = [{ kind: "file", id: "plans", name: "plans", path: "/a/plans", at: START, by: "bot", place: at("plans") }];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => path.endsWith("/messages/plans/file")
    ? Response.json({ name: "plans", entries: [{ name: "route.md", bytes: 12, mime: "text/markdown" }], truncated: false }, { headers: { "x-tako-folder": "1" } })
    : answer(path, init));
  await arrives(() => {});
  await click(row("plans").querySelector("button")!);
  await settle();
  expect(document.querySelector('ul[aria-label="Files in plans"]')?.textContent).toContain("route.md");
  await click(row("plans").querySelector("button")!);
  expect(document.querySelector('ul[aria-label="Files in plans"]')).toBeNull();
  await click(row("plans").querySelector("button")!);
  await settle();
  expect(document.querySelector('ul[aria-label="Files in plans"]')?.textContent).toContain("route.md");
});

it("marks the words searched for, and stops marking them", async () => {
  const marked = () => [...document.querySelectorAll("mark")].map(({ textContent }) => textContent);
  const search = async (words: string) => {
    const field = document.querySelector<HTMLInputElement>("input")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(field, words);
      field.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await settle();
  };
  await search("midd");
  expect(marked()).toEqual(["midd"]);
  await search("middle.j");
  expect(marked()).toEqual(["middle.j"]);
  await search("");
  expect(marked()).toEqual([]);
});

it("says the bot's new name in the rows", async () => {
  expect(row("middle").textContent).toContain("From Pepper");
  shownBot = "Paprika";
  await show();
  expect(row("middle").textContent).toContain("From Paprika");
});

it("says why a pin was not kept, and stops saying it once the pin is kept", async () => {
  pinRefused = "The disk is full.";
  await choose("middle", "Pin");
  expect(document.querySelector("[role=alert]")?.textContent).toBe("The disk is full.");
  expect(groupOf("middle")).toBe("Today");
  pinRefused = null;
  await choose("middle", "Pin");
  expect(document.querySelector("[role=alert]")).toBeNull();
  expect(groupOf("middle")).toBe("Pinned");
  await choose("middle", "Unpin");
  expect(groupOf("middle")).toBe("Today");
});

it("shows a link's title when it is found later", async () => {
  expect(row("link").textContent).not.toContain("Ferry times");
  await arrives(() => { sent = sent.map((thing) => (thing.kind === "link" ? { ...thing, title: "Ferry times" } : thing)); });
  expect(row("link").textContent).toContain("Ferry times");
});

it("keeps the pinned things in the order they were sent", async () => {
  await choose("oldest", "Pin");
  await choose("newest", "Pin");
  await choose("middle", "Pin");
  expect(order()).toEqual(["newest", "middle", "oldest", "link"]);
});

it("follows what was removed and what moved to the top", async () => {
  await arrives(() => { sent = sent.filter(({ id }) => id !== "middle"); });
  expect(order()).toEqual(["newest", "link", "oldest"]);
  await arrives(() => { sent = [{ ...photo("oldest", 0), name: "Again.jpg" } as SentThing, ...sent.filter(({ id }) => id !== "oldest")]; });
  expect(order()).toEqual(["oldest", "newest", "link"]);
  expect(row("oldest").textContent).toContain("Again.jpg");
  expect(row("oldest").textContent).toContain("Now");
});

it("offers to forward only while the bot's computer can be reached", async () => {
  const offers = async () => {
    const labels = (await openMenuOf("middle")).map(({ textContent }) => textContent);
    await click(row("middle").querySelector('button[aria-label^="More for"]')!);
    await settle();
    return labels;
  };
  expect(await offers()).toContain("Forward");
  isOffline = true;
  await show();
  const whileOffline = await offers();
  expect(whileOffline).toContain("Pin");
  expect(whileOffline).not.toContain("Forward");
  isOffline = false;
  await show();
  expect(await offers()).toContain("Forward");
});
