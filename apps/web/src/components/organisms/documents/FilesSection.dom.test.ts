// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { publishLiveFrame } from "@/lib/live-events";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { initialState, StoreContext, type Bot } from "@/state/store";
import type { DocumentMeta } from "../../../../../../packages/shared/documents";
import { FilesPage, FilesSection, useFiles } from "./FilesSection";

let docs: DocumentMeta[], asked: string[], isDown: boolean;
const DOCS: DocumentMeta[] = [
  { id: "d_spec", title: "X engagement hub: build spec + builder prompt", kind: "markdown", bytes: 19, createdAt: 3, updatedAt: 3, version: 1, by: "bot" } as DocumentMeta,
  { id: "d_list", title: "Q4 outreach list", kind: "sheet", bytes: 40, rows: 2, columns: 2, createdAt: 1, updatedAt: 1, version: 1, by: "bot" } as DocumentMeta,
];

const store = { state: initialState, dispatch: vi.fn() } as never;
const moss = { id: "b1", name: "Moss", threadId: "t1", messages: [{ id: "m1", role: "bot", kind: "text", text: "", at: 1, document: { botId: "b1", id: "d_spec" } }] } as unknown as Bot;

function answer(method: string, path: string, body: { title?: string }): { status?: number; body: object } {
  if (isDown) return { status: 500, body: {} };
  const id = path.split("/documents/")[1];
  if (method === "DELETE") docs = docs.filter((one) => one.id !== id);
  if (method === "PATCH") docs = docs.map((one) => (one.id === id ? { ...one, title: body.title! } : one));
  return { body: id ? {} : { documents: docs } };
}
beforeEach(() => {
  forgetAnswers();
  [docs, asked, isDown] = [DOCS, [], false];
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    const method = init?.method ?? "GET";
    asked.push(`${method} ${path}`);
    const { status = 200, body } = answer(method, path, init?.body ? JSON.parse(String(init.body)) : {});
    return new Response(JSON.stringify(body), { status });
  });
});

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
const settle = () => act(async () => { await new Promise((done) => setTimeout(done, 80)); });
function Section() {
  return createElement(FilesSection, { bot: moss, files: useFiles(moss, vi.fn()), onOpen: vi.fn() });
}
async function mount(page = createElement(FilesPage, { bot: moss, onOpen: vi.fn() })) {
  const host = draw(page);
  await settle();
  return host;
}
function draw(page: ReturnType<typeof createElement>) {
  const host = document.createElement("div");
  document.body.append(host);
  act(() => { root = createRoot(host); root.render(createElement(StoreContext.Provider, { value: store }, page)); });
  return host;
}
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ""; vi.unstubAllGlobals(); });

const menu = () => document.querySelector<HTMLElement>("[role=menu]");
const rowButton = (host: HTMLElement, id: string) => host.querySelector<HTMLButtonElement>(`[data-files-row="${id}"] > button`)!;
const rightClick = async (el: Element) => {
  await act(async () => el.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })));
  await act(async () => {});
};
const choose = async (key: string) => {
  await act(async () => menu()!.querySelector<HTMLElement>(`[data-menu-key=${key}]`)!.click());
  await act(async () => {});
};

describe("a file row's menu", () => {
  it("opens on a right click with Rename, Download and Delete", async () => {
    const host = await mount();
    await rightClick(rowButton(host, "d_list"));
    expect([...menu()!.querySelectorAll("[role=menuitem]")].map((item) => item.textContent)).toEqual(["Rename", "Download", "Delete"]);
  });

  it("Rename from the menu turns the row into its name field", async () => {
    const host = await mount();
    await rightClick(rowButton(host, "d_spec"));
    await choose("rename");
    expect(host.querySelector<HTMLInputElement>('[data-files-row="rename"] input')!.value).toBe("X engagement hub: build spec + builder prompt");
  });
});

describe("a bot's files in the Advanced tab", () => {
  const names = (host: HTMLElement) => [...host.querySelectorAll("[data-tip-clipped]")].map((one) => one.textContent);
  const button = (name: string) => [...document.body.querySelectorAll("button")].find((one) => one.textContent === name);
  const LIST = "GET /api/bots/b1/documents";
  const lists = () => asked.filter((one) => one === LIST).length;
  const filesChanged = async () => { publishLiveFrame({ kind: "list.changed", list: "files" }); await settle(); };
  const leave = () => act(() => root!.unmount());

  it("keeps a row free for each file the chat shows until the list is there", async () => {
    const host = draw(createElement(Section));
    expect(host.querySelectorAll("[aria-busy]")).toHaveLength(1);
    await settle();
    expect(host.querySelectorAll("[aria-busy]")).toHaveLength(0);
    expect(names(host)).toHaveLength(2);
  });

  it("opened a second time it shows its files at once and asks nothing", async () => {
    await mount(createElement(Section));
    leave();
    expect(names(draw(createElement(Section)))).toHaveLength(2);
    await settle();
    expect(lists()).toBe(1);
  });

  it("a file made while it was closed is asked for at the next opening, with the old list on screen meanwhile", async () => {
    await mount(createElement(Section));
    leave();
    docs = [{ ...DOCS[0]!, id: "d_new", title: "New plan" }, ...docs];
    await filesChanged();
    expect(lists(), "nobody looks at it").toBe(1);
    const host = draw(createElement(Section));
    expect(names(host)).toHaveLength(2);
    await settle();
    expect(names(host)).toContain("New plan");
  });

  it("keeps the files when a refresh fails, says so, and Try again clears that", async () => {
    const host = await mount(createElement(Section));
    isDown = true;
    await filesChanged();
    expect(names(host)).toHaveLength(2);
    isDown = false;
    act(() => button("Couldn't refresh. Try again")!.click());
    await settle();
    expect(button("Couldn't refresh. Try again")).toBeUndefined();
  });

  it("a deleted file leaves the list, and one that could not be deleted stays with the reason", async () => {
    const host = await mount(createElement(Section));
    const askToDelete = async (id: string) => {
      await rightClick(rowButton(host, id));
      await choose("delete");
      act(() => button("Delete")!.click());
    };
    await askToDelete("d_list");
    await settle();
    expect(names(host)).toEqual([DOCS[0]!.title]);
    isDown = true;
    await askToDelete("d_spec");
    await settle();
    expect(host.querySelector("[role=alert]")!.textContent).not.toBe("");
    expect(host.textContent).toContain(DOCS[0]!.title);
  });
});
