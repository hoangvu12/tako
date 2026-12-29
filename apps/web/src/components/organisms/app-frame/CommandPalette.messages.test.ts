// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { typeInto } from "@/testing/type-into";
import type { Bot } from "@/state/store";
import type { SearchHit } from "@/lib/search-hit";
import "@/testing/quiet-canceled-animations";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn(), api: vi.fn() }));
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, api: fixture.api, useStore: () => ({ state: { ...original.initialState, bots: [ada] }, dispatch: fixture.dispatch }) };
});

import { CommandPalette, openCommandPalette } from "./CommandPalette";

const ada = { id: "ada", threadId: "t-new", name: "Ada", title: "", description: "", color: "blue", notifications: false, unread: false, busy: false, messages: [],
  section: "", tasks: [{ threadId: "t-tax", title: "Quarterly tax papers", createdAt: 1, updatedAt: 1, project: "p1" }], modelSelection: { instanceId: "claude", model: "fake" } } as unknown as Bot;
const hit = (threadId: string, task: string, snippet = "The Kestrel invoice code is KX-4471."): SearchHit => ({ botId: "ada", name: "Ada", threadId, task, messageId: `m-${threadId}`, role: "user", kind: "text",
  at: 1, snippet, matchStart: snippet.indexOf("KX-4471"), matchLength: 7, onActivePath: true });

let root: Root;
let host: HTMLDivElement;
beforeEach(() => {
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  fixture.api.mockImplementation(async (path: string) => (path === "/api/projects" ? { projects: [{ id: "p1", name: "lighthouse-site", copies: [] }] } : path.startsWith("/api/search")
    ? { hits: [hit("t-invoices", "Invoices for November"), hit("t-kestrel", "Kestrel renewal prep"),
      hit("t-code", "Kestrel code is KX-4471, keep it…", "Kestrel code is KX-4471, keep it handy for the proposal.")] } : {}));
});
afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
  vi.clearAllMocks();
  delete window.takoDesktop;
});

function search(words: string) {
  const input = document.querySelector<HTMLInputElement>('[role="dialog"] input')!;
  typeInto(input, words);
}

it("finds a bot by one of its thread titles and by a project it works in, as the bot list's search does", async () => {
  flushSync(() => root.render(createElement(CommandPalette)));
  flushSync(() => openCommandPalette());
  const finds = (words: string) => { search(words); return document.querySelector("[data-palette-row='bot:ada']") !== null; };
  await vi.waitFor(() => expect(finds("lighthouse")).toBe(true));
  expect(["tax papers", "nowhere to be found"].map(finds)).toEqual([true, false]);
});

it("reads out the key that opens a bot, by its name on this kind of computer", () => {
  const readOutOn = (platform: string) => {
    window.takoDesktop = { platform } as typeof window.takoDesktop;
    flushSync(() => root.render(createElement(CommandPalette, { key: platform })));
    flushSync(() => openCommandPalette());
    return document.querySelector("[data-palette-row='bot:ada']")!.textContent;
  };
  expect(readOutOn("darwin")).toContain("Command 1");
  expect(readOutOn("win32")).toContain("Ctrl 1");
});

it("says messages couldn't be searched though a bot matched, and Try again searches them", async () => {
  flushSync(() => root.render(createElement(CommandPalette)));
  flushSync(() => openCommandPalette());
  fixture.api.mockRejectedValueOnce(new Error("Server unreachable"));
  search("ada");
  await vi.waitFor(() => expect(document.body.textContent).toContain("Couldn't search your messages."));
  expect(document.querySelector("[data-palette-row='bot:ada']")).not.toBeNull();
  flushSync(() => [...document.querySelectorAll("button")].find((button) => button.textContent === "Try again")!.click());
  await vi.waitFor(() => expect(document.querySelectorAll("[data-palette-row^='msg:']")).toHaveLength(3));
  expect(document.body.textContent).not.toContain("Couldn't search your messages.");
});

it("names the conversation each message result is in, so two of a bot's chats with the same words can be told apart", async () => {
  flushSync(() => root.render(createElement(CommandPalette)));
  flushSync(() => openCommandPalette());
  search("KX-4471");
  await vi.waitFor(() => expect(document.querySelectorAll("[data-palette-row^='msg:']")).toHaveLength(3));
  const rows = [...document.querySelectorAll("[data-palette-row^='msg:']")].map((row) => row.textContent);
  expect(rows[0]).toContain("Ada · Invoices for November");
  expect(rows[1]).toContain("Ada · Kestrel renewal prep");
  expect(rows[2], "the message that titled its conversation is not named twice").not.toContain("·");
});
