// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { Toasts } from "@/components/molecules/Toasts";
import { publishLiveFrame } from "@/lib/live-events";
import type { LibraryFactView, LibraryView } from "@/lib/memory-library";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { initialState, StoreContext, type Bot } from "@/state/store";
import { MemoryModal } from "./MemoryModal";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const bot = { id: "scout", threadId: "t1", name: "Scout", title: "", description: "", notifications: true, color: "green", unread: false, messages: [],
  modelSelection: { instanceId: "x", model: "x" } } as unknown as Bot;
const HOUR = 60 * 60 * 1_000;
const fact = (id: string, text: string, hoursAgo: number, over: Partial<LibraryFactView> = {}): LibraryFactView => ({
  id, path: "/bot/behavior", type: "behavior", kind: null, name: null, text, learnedAt: Date.now() - hoursAgo * HOUR, writerName: null, state: "live", ...over,
});
const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
let view: LibraryView;
let removed: Map<string, LibraryFactView>;
let sent: Array<{ method: string; path: string; body?: unknown }>;
let refusal: string | null;
let asked: number;
let isDown: boolean;
let held: Promise<void> | null;
let heldWrite: Promise<void> | null;
let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  forgetAnswers();
  asked = 0;
  isDown = false;
  held = null;
  heldWrite = null;
  sent = [];
  refusal = null;
  removed = new Map();
  view = {
    facts: [
      fact("train", "The train to Porto leaves Friday at 9:10.", 0),
      fact("asha", "Asha moved to Lisbon", 24 * 40, { path: "/bot/person/asha", type: "world", kind: "person", name: "Asha" }),
      fact("old", "An old note from a file", 24 * 400, { path: "/bot/profile", type: "profile" }),
    ],
    shared: [fact("porto", "Lives in Porto", 24 * 90, { path: "/user/profile", type: "user_profile", writerName: "Nova" })],
    review: [{ ...fact("held", "Call Asha on Sundays", 1, { state: "quarantine" }), from: "import" }],
    approved: [],
  };
  vi.stubGlobal("fetch", vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, "http://x");
    const method = init?.method ?? "GET";
    const body = init?.body ? JSON.parse(String(init.body)) as Record<string, unknown> : undefined;
    if (method !== "GET") {
      sent.push({ method, path: url.pathname, body });
      await heldWrite;
    }
    if (method !== "GET" && refusal) return reply(400, { error: refusal });
    const id = /\/facts\/([\w-]+)$/.exec(url.pathname)?.[1];
    const without = (ids: readonly string[]) => ({ ...view, facts: view.facts.filter((one) => !ids.includes(one.id)), shared: view.shared.filter((one) => !ids.includes(one.id)) });
    if (method === "DELETE" && id) {
      const gone = [...view.facts, ...view.shared].find((one) => one.id === id)!;
      view = without([id]);
      removed.set(`undo-${id}`, gone);
      return reply(200, { fact: gone, undo: `undo-${id}` });
    }
    if (method === "PATCH" && id) {
      const change = (one: LibraryFactView) => (one.id === id ? { ...one, text: String(body!.text) } : one);
      view = { ...view, facts: view.facts.map(change), shared: view.shared.map(change) };
      return reply(200, { fact: [...view.facts, ...view.shared].find((one) => one.id === id) });
    }
    if (url.pathname.endsWith("/library/forget")) {
      const ids = body!.ids as string[];
      view = without(ids);
      return reply(200, { forgotten: ids.length });
    }
    const undone = /\/library\/undo\/([\w-]+)$/.exec(url.pathname);
    if (undone) {
      const back = removed.get(undone[1]!);
      if (!back) return reply(404, { error: "It is too late to undo that." });
      removed.delete(undone[1]!);
      view = { ...view, facts: [...view.facts, back] };
      return reply(200, { fact: back });
    }
    if (url.pathname.endsWith("/library/facts")) {
      const added = fact("added", String(body!.fact), 0, body!.type === "user_profile" ? { type: "user_profile", path: "/user/profile" } : {});
      view = body!.type === "user_profile" ? { ...view, shared: [...view.shared, added] } : { ...view, facts: [...view.facts, added] };
      return reply(200, { ok: true, status: "saved" });
    }
    asked++;
    await held;
    return isDown ? reply(500, {}) : reply(200, view);
  }));
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  await vi.waitFor(async () => {
    await settle();
    if (document.querySelector("[role=alertdialog]")) throw new Error("The question is still on screen");
  });
  document.body.innerHTML = "";
});

const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 80)); });
const memoryChanged = async () => { publishLiveFrame({ kind: "list.changed", list: "memory" }); await settle(); };
const leave = () => act(async () => root.render(null));
function hold(): () => Promise<void> {
  let release = () => {};
  held = new Promise((done) => { release = done; });
  return async () => { release(); held = null; await settle(); };
}
const render = async (over: Partial<Bot> = {}) => {
  const store = { state: { ...initialState, config: {} }, dispatch: vi.fn() } as never;
  await act(async () => { root.render(createElement(StoreContext.Provider, { value: store }, createElement(MemoryModal, { bot: { ...bot, ...over }, derived: {} as never }), createElement(Toasts))); });
  await settle();
};
const button = (name: string) => [...document.body.querySelectorAll("button")].find((one) => one.textContent === name || one.getAttribute("aria-label") === name);
const press = async (name: string) => { await act(async () => button(name)!.click()); await settle(); };
const type = async (field: HTMLInputElement | HTMLTextAreaElement, text: string) => {
  const proto = field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(proto, "value")!.set!.call(field, text);
    field.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await settle();
};
const key = async (field: Element, name: string) => { await act(async () => { field.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true, cancelable: true })); }); await settle(); };
const sentences = () => [...host.querySelectorAll("[data-memory-fact] [data-selectable]")].filter((one) => !one.closest("[inert]")).map((one) => one.textContent);
const heading = () => host.querySelector("[data-memory-heading]")?.textContent;
const writing = () => host.querySelector("textarea")!;
const sharedRow = () => [...host.querySelectorAll("button")].find((one) => one.textContent?.startsWith("Shared with all your bots"))!;
const search = () => host.querySelector<HTMLInputElement>("input[type=search]")!;

it("lists the bot's own memories newest first with a day each, and counts the shared ones on their own row", async () => {
  await render();
  expect(heading()).toBe("3 memories");
  expect(sentences()).toEqual(["The train to Porto leaves Friday at 9:10.", "Asha moved to Lisbon", "An old note from a file"]);
  expect(host.textContent).toContain("Today");
  expect(host.textContent).not.toContain("Lives in Porto");
  expect(host.textContent).not.toContain("Call Asha on Sundays");
  expect(sharedRow().textContent).toBe("Shared with all your botsWhat every bot knows about you1");
});

it("shows only the switch while memory is off", async () => {
  await render({ memoryEnabled: false });
  expect(host.querySelector("[role=switch]")!.getAttribute("aria-checked")).toBe("false");
  expect(heading()).toBeUndefined();
  expect(host.textContent).not.toContain("Shared with all your bots");
  expect(host.textContent).not.toContain("Checking");
});

it("says what shows up here while nothing is remembered, and offers only Add", async () => {
  view = { ...view, facts: [] };
  await render();
  expect(heading()).toBe("Memories");
  expect(host.textContent).toContain("What Scout learns about you shows up here");
  expect(button("Select")).toBeUndefined();
  expect(button("Add")).toBeTruthy();
});

it("counts the matches of a search, and offers to clear one that finds nothing", async () => {
  await render();
  await type(search(), "lisbon");
  expect(heading()).toBe("1 of 3 match");
  expect(sentences()).toEqual(["Asha moved to Lisbon"]);
  await type(search(), "zebra");
  expect(heading()).toBe("No matches");
  expect(host.textContent).toContain("Nothing matches “zebra”");
  expect(button("Select")!.disabled).toBe(true);
  await act(async () => host.querySelector<HTMLButtonElement>("[data-memory-none] button")!.click());
  await settle();
  expect(heading()).toBe("3 memories");
});

it("adds what is typed in the field at the top when Enter is pressed, for this bot only", async () => {
  await render();
  await press("Add");
  await type(writing(), "Mira prefers calls after 3 PM");
  await key(writing(), "Enter");
  expect(sent).toEqual([{ method: "POST", path: "/api/bots/scout/library/facts", body: { type: "behavior", fact: "Mira prefers calls after 3 PM" } }]);
  expect(sentences()[0]).toBe("Mira prefers calls after 3 PM");
  expect(host.querySelector("textarea")).toBeNull();
});

it("says why an entry was refused right at the field it was typed in, and keeps the typed words", async () => {
  await render();
  refusal = "That one could not be saved.";
  await press("Add");
  await type(writing(), "Mira prefers calls after 3 PM");
  await key(writing(), "Enter");
  expect(host.querySelector("[data-memory-adding]")!.textContent).toContain("That one could not be saved.");
  expect(writing().value).toBe("Mira prefers calls after 3 PM");
  await key(writing(), "Escape");
  await press("Change “The train to Porto leaves Friday at 9:10.”");
  expect(host.textContent).not.toContain("That one could not be saved.");
  await type(writing(), "The train to Porto leaves Friday at 9:40.");
  await press("Save");
  expect(writing().closest("[data-memory-day]")!.textContent).toContain("That one could not be saved.");
});

it("clears a search when Add is pressed, so the new entry is seen first", async () => {
  await render();
  await type(search(), "lisbon");
  await press("Add");
  await type(writing(), "Mira prefers calls after 3 PM");
  await key(writing(), "Enter");
  expect(search().value).toBe("");
  expect(sentences()[0]).toBe("Mira prefers calls after 3 PM");
});

it("leaves the list as it was when Escape is pressed in the field", async () => {
  await render();
  await press("Add");
  await type(writing(), "Never mind");
  await key(writing(), "Escape");
  expect(sent).toEqual([]);
  expect(host.querySelector("textarea")).toBeNull();
});

it("changes a memory in place with the pencil", async () => {
  await render();
  await press("Change “The train to Porto leaves Friday at 9:10.”");
  expect(writing().value).toBe("The train to Porto leaves Friday at 9:10.");
  await type(writing(), "The train to Porto leaves Friday at 9:40.");
  await press("Save");
  expect(sent).toEqual([{ method: "PATCH", path: "/api/bots/scout/library/facts/train", body: { text: "The train to Porto leaves Friday at 9:40." } }]);
  expect(sentences()[0]).toBe("The train to Porto leaves Friday at 9:40.");
});

it("keeps the words being typed when that memory is forgotten elsewhere meanwhile, and saves them as a new one", async () => {
  await render();
  await press("Change “Asha moved to Lisbon”");
  await type(writing(), "Asha moved to Porto");
  view = { ...view, facts: view.facts.filter((one) => one.id !== "asha") };
  await memoryChanged();
  expect(heading()).toBe("2 memories");
  expect(writing().value).toBe("Asha moved to Porto");
  await press("Save");
  expect(sent).toEqual([{ method: "POST", path: "/api/bots/scout/library/facts", body: { type: "behavior", fact: "Asha moved to Porto" } }]);
  expect(host.querySelector("textarea")).toBeNull();
  expect(sentences()).toContain("Asha moved to Porto");
});

it("keeps the words being typed when another memory comes in above", async () => {
  await render();
  await press("Change “The train to Porto leaves Friday at 9:10.”");
  await type(writing(), "The train to Porto leaves Friday at 9:40.");
  view = { ...view, facts: [...view.facts, fact("newer", "Works Monday to Thursday", -0.001)] };
  await memoryChanged();
  expect(sentences()[0]).toBe("Works Monday to Thursday");
  expect(writing().value).toBe("The train to Porto leaves Friday at 9:40.");
});

it("forgets one memory at once and Undo brings it back", async () => {
  await render();
  await press("Forget “Asha moved to Lisbon”");
  expect(sent).toEqual([{ method: "DELETE", path: "/api/bots/scout/library/facts/asha", body: undefined }]);
  expect(sentences()).not.toContain("Asha moved to Lisbon");
  expect(document.body.textContent).toContain("Memory forgotten");
  await press("Undo");
  expect(sent.at(-1)).toEqual({ method: "POST", path: "/api/bots/scout/library/undo/undo-asha", body: undefined });
  expect(sentences()).toContain("Asha moved to Lisbon");
});

it("says so when it is too late to undo", async () => {
  await render();
  await press("Forget “Asha moved to Lisbon”");
  removed.clear();
  await press("Undo");
  expect(document.body.textContent).toContain("Memory changed since, so it couldn't come back.");
  expect(sentences()).not.toContain("Asha moved to Lisbon");
});

it("forgets the ticked memories after one question, also one that came from an old file", async () => {
  await render();
  await press("Select");
  expect(heading()).toBe("0 selected");
  expect(button("Forget")!.disabled).toBe(true);
  await act(async () => host.querySelector<HTMLElement>("[data-memory-fact=asha]")!.click());
  await act(async () => host.querySelector<HTMLElement>("[data-memory-fact=old]")!.click());
  expect(heading()).toBe("2 selected");
  await press("Forget");
  expect(document.body.textContent).toContain("Forget 2 memories?");
  expect(document.body.textContent).toContain("Scout will no longer know any of this. This can't be undone.");
  expect(sent).toEqual([]);
  await press("Forget 2 memories");
  expect(sent).toEqual([{ method: "POST", path: "/api/bots/scout/library/forget", body: { ids: ["asha", "old"] } }]);
  expect(sentences()).toEqual(["The train to Porto leaves Friday at 9:10."]);
  expect(button("Select")).toBeTruthy();
});

it("keeps everything when the question is answered with Cancel", async () => {
  await render();
  await press("Select");
  await press("Select all");
  expect(heading()).toBe("3 selected");
  await press("Forget");
  await act(async () => [...document.body.querySelectorAll("[role=alertdialog] button, [role=dialog] button")].find((one) => one.textContent === "Cancel")!.dispatchEvent(new MouseEvent("click", { bubbles: true })));
  await settle();
  expect(sent).toEqual([]);
  expect(sentences()).toHaveLength(3);
});

it("ticks only what a search shows when Select all is pressed", async () => {
  await render();
  await type(search(), "lisbon");
  await press("Select");
  await press("Select all");
  await type(search(), "");
  expect(heading()).toBe("1 selected");
  await press("Forget");
  await press("Forget 1 memory");
  expect(sent).toEqual([{ method: "POST", path: "/api/bots/scout/library/forget", body: { ids: ["asha"] } }]);
});

it("opens what every bot shares on its own page, where adding and forgetting count for all of them", async () => {
  await render();
  await act(async () => sharedRow().click());
  await settle();
  expect(host.textContent).toContain("What every bot knows about you. Forgetting one here forgets it for all of them.");
  expect(sentences()).toEqual(["Lives in Porto"]);
  await press("Add");
  await type(writing(), "Works Monday to Thursday");
  await press("Save");
  expect(sent).toEqual([{ method: "POST", path: "/api/bots/scout/library/facts", body: { type: "user_profile", fact: "Works Monday to Thursday" } }]);
  await press("Select");
  await press("Select all");
  await press("Forget");
  expect(document.body.textContent).toContain("None of your bots will know this any more. This can't be undone.");
  await press("Forget 2 memories");
  expect(sent.at(-1)).toEqual({ method: "POST", path: "/api/bots/scout/library/forget", body: { ids: ["added", "porto"] } });
  expect(sentences()).toEqual([]);
});

it("opened a second time it shows its memories at once and asks nothing", async () => {
  await render();
  await leave();
  const release = hold();
  await render();
  expect(sentences()).toHaveLength(3);
  await release();
  expect(asked).toBe(1);
});

it("a memory learned while the page was closed is asked for at the next opening, with the old ones on screen meanwhile", async () => {
  await render();
  await leave();
  view = { ...view, facts: [...view.facts, fact("newer", "Works Monday to Thursday", 0)] };
  await memoryChanged();
  expect(asked, "nobody looks at it").toBe(1);
  const release = hold();
  await render();
  expect(sentences()).toHaveLength(3);
  await release();
  expect(sentences()).toContain("Works Monday to Thursday");
  expect(asked).toBe(2);
});

it("keeps the memories when a refresh fails, says so, and Try again clears that", async () => {
  await render();
  isDown = true;
  await memoryChanged();
  expect(sentences()).toHaveLength(3);
  isDown = false;
  await press("Couldn't refresh. Try again");
  expect(button("Couldn't refresh. Try again")).toBeUndefined();
  expect(sentences()).toHaveLength(3);
});

it("offers its search and Add from the start, Add only once the memories are there", async () => {
  const release = hold();
  await render();
  expect([Boolean(search()), button("Add")!.disabled]).toEqual([true, true]);
  expect(host.textContent).not.toContain("shows up here");
  await release();
  expect(button("Add")!.disabled).toBe(false);
});

it("shows no wait on Save while a memory other than the one being typed is forgotten", async () => {
  await render();
  await press("Add");
  await type(writing(), "Mira prefers calls after 3 PM");
  let release = () => {};
  heldWrite = new Promise((done) => { release = done; });
  await press("Forget “The train to Porto leaves Friday at 9:10.”");
  expect(sent.map(({ method }) => method)).toEqual(["DELETE"]);
  expect(button("Save")!.getAttribute("aria-busy")).toBeNull();
  release();
  await settle();
});

it("says when the memories did not load, and tries again there", async () => {
  isDown = true;
  await render();
  expect(host.textContent).toContain("Couldn't read this just now.");
  isDown = false;
  await press("Try again");
  expect(sentences()).toHaveLength(3);
});
