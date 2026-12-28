// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { publishLiveFrame } from "@/lib/live-events";
import { setPhoneBridge } from "@/lib/phone-bridge";
import { emptyRightSide } from "@/state/right-side";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { initialState, StoreContext } from "@/state/store";
import { forgetClosedTabs } from "@/state/tab-memory";
import type { ChatDocumentCard, DocumentWithContent } from "../../../../../../packages/shared/documents";
import { tabId } from "@/components/organisms/right-side/tab-kinds";
import { DocumentCard } from "./DocumentCard";
import { DocumentPage } from "./DocumentPage";
import { SheetGrid } from "./SheetGrid";

const dispatch = vi.fn();
const calls: Array<{ path: string; init?: RequestInit }> = [];
let answer: (path: string, init?: RequestInit) => unknown = () => ({});

class Refusal extends Error {
  readonly status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}
const store = { state: { ...initialState, bots: [{ id: "b1", name: "Ada" }], rightSide: emptyRightSide }, dispatch } as never;

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let root: Root | null = null;
function mount(element: ReturnType<typeof createElement>) {
  const host = document.createElement("div");
  document.body.append(host);
  act(() => { root = createRoot(host); root.render(createElement(StoreContext.Provider, { value: store }, element)); });
  return host;
}
const flush = () => act(async () => { await new Promise((done) => setTimeout(done, 80)); });

beforeEach(() => {
  forgetAnswers();
  calls.length = 0;
  dispatch.mockReset();
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    calls.push({ path, init });
    try { return new Response(JSON.stringify(await answer(path, init))); }
    catch (error) {
      if (error instanceof Refusal) return new Response(JSON.stringify({ error: error.message }), { status: error.status });
      throw error;
    }
  });
});
afterEach(() => { act(() => root?.unmount()); root = null; document.body.innerHTML = ""; vi.unstubAllGlobals(); });
const filesChanged = async () => { publishLiveFrame({ kind: "list.changed", list: "files" }); await flush(); };

const sheetCard: ChatDocumentCard = {
  botId: "b1", id: "d_0123456789ab", title: "Leads", kind: "sheet", bytes: 40, rows: 12, columns: 3,
  grid: [["Name", "Email", "Stage"], ["Ada", "ada@x.io", "Call"]], updatedAt: 1, version: 1, change: "created",
};

describe("the chat's file card", () => {
  it("names the file, peeks at its rows and opens it as a tab beside the chat", () => {
    const host = mount(createElement(DocumentCard, { message: { id: "m1", role: "bot", kind: "text", text: "", at: 1, document: sheetCard } as never }));
    const card = host.querySelector<HTMLButtonElement>("button[data-document-card]")!;
    expect(card.getAttribute("aria-label")).toBe("Open Leads");
    expect(card.textContent).toContain("Sheet · 12 rows · 3 columns");
    expect(host.querySelector("[data-document-peek=sheet]")!.textContent).toContain("ada@x.io");
    act(() => card.click());
    expect(dispatch).toHaveBeenCalledWith({ type: "openTab", tab: { kind: "document", botId: "b1", documentId: sheetCard.id, name: "Leads" } });
  });

  it("peeks at a Markdown file's first lines and says when it was updated", () => {
    const card: ChatDocumentCard = { ...sheetCard, kind: "markdown", grid: undefined, rows: undefined, columns: undefined, bytes: 2048, lines: ["Launch plan", "Ship on Monday"], change: "updated" };
    const host = mount(createElement(DocumentCard, { message: { id: "m1", role: "bot", kind: "text", text: "", at: 1, document: card } as never }));
    expect(host.textContent).toContain("Updated · Document · 2.0 KB");
    expect([...host.querySelectorAll("[data-document-peek=markdown] span")].map((line) => line.textContent)).toEqual(["Launch plan", "Ship on Monday"]);
  });
});

describe("the chat's file card download", () => {
  it("downloads the file from the card without opening it, and keeps Open", async () => {
    answer = () => ({ ...sheetCard, content: "Name,Email\nAda,ada@x.io", versions: [] });
    const clicked: string[] = [];
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) { clicked.push(this.download); });
    const host = mount(createElement(DocumentCard, { message: { id: "m1", role: "bot", kind: "text", text: "", at: 1, document: sheetCard } as never }));
    const download = host.querySelector<HTMLButtonElement>("button[data-document-download]")!;
    expect(download.getAttribute("aria-label")).toBe("Download Leads");
    expect(download.closest("button[data-document-card]")).toBeNull();
    expect(host.querySelector("button[data-document-card]")!.textContent).toContain("Open");
    act(() => download.click());
    await flush();
    expect(calls.map((call) => call.path)).toEqual(["/api/bots/b1/documents/d_0123456789ab"]);
    expect(clicked).toEqual(["Leads.csv"]);
    click.mockRestore();
  });

  it("says so on the button when the file cannot be fetched", async () => {
    answer = () => { throw new Refusal("gone", 404); };
    const host = mount(createElement(DocumentCard, { message: { id: "m1", role: "bot", kind: "text", text: "", at: 1, document: sheetCard } as never }));
    const download = host.querySelector<HTMLButtonElement>("button[data-document-download]")!;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    act(() => download.click());
    await flush();
    expect(download.getAttribute("aria-label")).toBe("Couldn't open this file.");
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
  });
});

describe("the chat's file card in the phone app", () => {
  const card = () => mount(createElement(DocumentCard, { message: { id: "m1", role: "bot", kind: "text", text: "", at: 1, document: sheetCard } as never }));

  it("opens the file full screen, since the phone has no bot panel", () => {
    const view = vi.fn();
    const release = setPhoneBridge({ haptic: vi.fn(), openLink: vi.fn(), view });
    const host = card();
    act(() => host.querySelector<HTMLButtonElement>("button[data-document-card]")!.click());
    expect(view.mock.calls.map(([shown]) => shown)).toEqual([expect.objectContaining({ kind: "page", title: "Leads" })]);
    release();
  });

  it("hands the download to the share sheet, since the web view ignores a link download", async () => {
    answer = () => ({ ...sheetCard, content: "Name,Email\nAda,ada@x.io", versions: [] });
    const shared: File[] = [];
    const release = setPhoneBridge({ haptic: vi.fn(), openLink: vi.fn(), view: vi.fn(), shareFile: async (file) => { shared.push(file); } });
    const click = vi.spyOn(HTMLAnchorElement.prototype, "click");
    const host = card();
    act(() => host.querySelector<HTMLButtonElement>("button[data-document-download]")!.click());
    await flush();
    expect(shared.map((file) => [file.name, file.type])).toEqual([["Leads.csv", "text/csv;charset=utf-8"]]);
    expect(click).not.toHaveBeenCalled();
    click.mockRestore();
    release();
  });

  it.each([
    ["a file that is gone", () => new Refusal("No such document. list_documents shows the ones this bot keeps.", 404), "Couldn't open this file."],
    ["a server it can't reach", () => new TypeError("Failed to fetch"), "Couldn't reach Tako. Check that it's running, then try again."],
  ])("names %s, not the phone, when the file never arrived on a phone without a share sheet", async (_cause, failure, says) => {
    answer = () => { throw failure(); };
    const release = setPhoneBridge({ haptic: vi.fn(), openLink: vi.fn(), view: vi.fn() });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const host = card();
    act(() => host.querySelector<HTMLButtonElement>("button[data-document-download]")!.click());
    await flush();
    expect(host.querySelector("[role=alert]")!.textContent).toBe(says);
    warn.mockRestore();
    release();
  });

  it.each([
    ["its own words", "There is no space left on this phone.", "There is no space left on this phone."],
    ["plain words for a technical one", "undefined is not a function", "Couldn't save. Try again."],
  ])("gives a failed save %s, not the line about opening", async (_words, raw, says) => {
    answer = () => ({ ...sheetCard, content: "Name,Email", versions: [] });
    const release = setPhoneBridge({ haptic: vi.fn(), openLink: vi.fn(), view: vi.fn(), shareFile: async () => { throw new Error(raw); } });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const host = card();
    act(() => host.querySelector<HTMLButtonElement>("button[data-document-download]")!.click());
    await flush();
    expect(host.querySelector("[role=alert]")!.textContent).toBe(says);
    warn.mockRestore();
    release();
  });

  it("says the phone can't save it when there is no share sheet", async () => {
    answer = () => ({ ...sheetCard, content: "Name,Email", versions: [] });
    const release = setPhoneBridge({ haptic: vi.fn(), openLink: vi.fn(), view: vi.fn() });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const host = card();
    const download = host.querySelector<HTMLButtonElement>("button[data-document-download]")!;
    act(() => download.click());
    await flush();
    expect(warn).toHaveBeenCalled();
    expect(host.querySelector("[role=alert]")!.textContent).toBe("This phone can't save files from the app yet. Open the chat on your computer to save it.");
    warn.mockRestore();
    release();
  });
});

const type = (field: HTMLInputElement | HTMLTextAreaElement, value: string) => act(() => {
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
});

describe("the sheet grid", () => {
  it("edits a cell, adds a row and a column, and moves down on Enter", () => {
    const onChange = vi.fn();
    const grid = [["Name", "Stage"], ["Ada", "Call"], ["Lin", "Won"]];
    const host = mount(createElement(SheetGrid, { grid, editing: true, title: "Leads", onChange }));
    const cell = host.querySelector<HTMLInputElement>('[data-cell="1:1"]')!;
    expect(cell.getAttribute("aria-label")).toBe("Cell B1");
    type(cell, "Lost");
    expect(onChange).toHaveBeenLastCalledWith([["Name", "Stage"], ["Ada", "Lost"], ["Lin", "Won"]]);
    act(() => host.querySelector<HTMLButtonElement>("[data-sheet-add=row]")!.click());
    expect(onChange).toHaveBeenLastCalledWith([...grid, ["", ""]]);
    act(() => host.querySelector<HTMLButtonElement>("[data-sheet-add=column]")!.click());
    expect(onChange).toHaveBeenLastCalledWith([["Name", "Stage", "C"], ["Ada", "Call", ""], ["Lin", "Won", ""]]);
    cell.focus();
    act(() => { cell.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); });
    expect(document.activeElement).toBe(host.querySelector('[data-cell="2:1"]'));
  });

  it("reads as plain cells when not editing", () => {
    const host = mount(createElement(SheetGrid, { grid: [["Name"], ["Ada"]], editing: false, title: "Leads", onChange: vi.fn() }));
    expect(host.querySelector("input")).toBeNull();
    expect(host.querySelector("table")!.getAttribute("aria-label")).toBe("Leads");
  });
});

describe("the file page", () => {
  const doc: DocumentWithContent = {
    id: "d_0123456789ab", botId: "b1", title: "Leads", kind: "sheet", bytes: 20, rows: 1, columns: 2, createdAt: 1, updatedAt: 1,
    version: 3, by: "bot", content: "Name,Stage\nAda,Call\n", versions: [{ version: 2, at: 1, by: "bot", bytes: 10 }],
  };
  const bot = { id: "b1", name: "Tally" } as never;

  it("saves an edited sheet as CSV against the version it opened", async () => {
    answer = (_path, init) => (init?.method === "PATCH" ? { ...doc, version: 4, content: JSON.parse(String(init.body)).content } : doc);
    const host = mount(createElement(DocumentPage, { bot, id: doc.id }));
    await flush();
    expect(host.querySelector("h2")!.textContent).toBe("Leads");
    act(() => host.querySelector<HTMLButtonElement>("[data-document-edit]")!.click());
    const save = host.querySelector<HTMLButtonElement>("[data-document-save]")!;
    expect(save.disabled).toBe(true);
    const cell = host.querySelector<HTMLInputElement>('[data-cell="1:1"]')!;
    type(cell, "Won");
    act(() => host.querySelector<HTMLButtonElement>("[data-document-save]")!.click());
    await flush();
    const patch = calls.find((call) => call.init?.method === "PATCH")!;
    expect(patch.path).toBe(`/api/bots/b1/documents/${doc.id}`);
    expect(JSON.parse(String(patch.init!.body))).toEqual({ content: "Name,Stage\nAda,Won", expectedVersion: 3 });
    expect(host.querySelector("[data-document-save]")).toBeNull();
  });

  it("says the bot changed the file meanwhile instead of overwriting it", async () => {
    answer = (_path, init) => { if (init?.method === "PATCH") throw new Refusal("changed", 409); return doc; };
    const host = mount(createElement(DocumentPage, { bot, id: doc.id }));
    await flush();
    act(() => host.querySelector<HTMLButtonElement>("[data-document-edit]")!.click());
    const cell = host.querySelector<HTMLInputElement>('[data-cell="1:0"]')!;
    type(cell, "Bea");
    act(() => host.querySelector<HTMLButtonElement>("[data-document-save]")!.click());
    await flush();
    expect(host.querySelector("[role=alert]")!.textContent).toContain("Tally changed this file while you were editing");
    expect(host.querySelector<HTMLInputElement>('[data-cell="1:0"]')!.value).toBe("Bea");
  });

  it("keeps an unfinished edit while its tab is open, saves it against the version it began on, and drops it with the tab", async () => {
    const tab = { kind: "document" as const, botId: "b1", documentId: sheetCard.id, name: "Notes" };
    const doc = { ...sheetCard, title: "Notes", kind: "markdown", content: "Old words", version: 1, versions: [] };
    answer = () => doc;
    const page = createElement(DocumentPage, { bot: { id: "b1", name: "Ada" } as never, id: sheetCard.id, keepEditsFor: tabId(tab) });
    const field = (host: HTMLElement) => host.querySelector<HTMLTextAreaElement>("[data-document-editor]");
    const host = mount(page);
    await flush();
    const edit = (shown: HTMLElement) => {
      act(() => shown.querySelector<HTMLButtonElement>("[data-document-edit]")!.click());
      type(field(shown)!, "New words");
    };
    edit(host);
    act(() => root!.unmount());

    answer = () => ({ ...doc, content: "The bot's words", version: 2 });
    forgetClosedTabs({ ...emptyRightSide, appTabs: [tab] });
    const back = mount(page);
    await flush();
    expect(field(back)!.value).toBe("New words");
    await act(async () => { back.querySelector<HTMLButtonElement>("[data-document-save]")!.click(); });
    await flush();
    expect(JSON.parse(String(calls.find((call) => call.init?.method === "PATCH")!.init!.body))).toEqual({ content: "New words", expectedVersion: 1 });
    edit(back);
    act(() => root!.unmount());

    forgetClosedTabs(emptyRightSide);
    const reopened = mount(page);
    await flush();
    expect(field(reopened)).toBeNull();
    expect(reopened.textContent).toContain("Notes");
  });

  it("says when the file is gone", async () => {
    answer = () => { throw new Refusal("gone", 404); };
    const host = mount(createElement(DocumentPage, { bot, id: doc.id }));
    await flush();
    expect(host.querySelector("[role=alert]")!.textContent).toBe("This file was deleted.");
  });

  const shown = (host: HTMLElement) => host.querySelector("h2")?.textContent;
  const reads = () => calls.filter((call) => call.path.endsWith(doc.id) && (call.init?.method ?? "GET") === "GET").length;
  const open = () => mount(createElement(DocumentPage, { bot, id: doc.id, name: "Leads" }));
  const leave = () => act(() => root!.unmount());

  it("opened a second time it shows the file at once and asks nothing", async () => {
    answer = () => doc;
    const host = open();
    expect([shown(host), host.querySelector("table")]).toEqual(["Leads", null]);
    await flush();
    leave();
    expect(open().querySelector("table")).not.toBeNull();
    await flush();
    expect(reads()).toBe(1);
  });

  it("a change made while it was closed is asked for at the next opening, with the old text on screen meanwhile", async () => {
    answer = () => doc;
    open();
    await flush();
    leave();
    answer = () => ({ ...doc, title: "Leads for May", version: 4, updatedAt: 2 });
    await filesChanged();
    expect(reads(), "nobody looks at it").toBe(1);
    const host = open();
    expect(shown(host)).toBe("Leads");
    await flush();
    expect([shown(host), reads()]).toEqual(["Leads for May", 2]);
  });

  it("keeps the file when a refresh fails, says so, and Try again clears that", async () => {
    answer = () => doc;
    const host = open();
    await flush();
    answer = (path) => { if (path.endsWith("/documents")) return { documents: [doc] }; throw new Refusal("no", 500); };
    await filesChanged();
    const again = () => [...host.querySelectorAll("button")].find((one) => one.textContent === "Couldn't refresh. Try again");
    expect([shown(host), Boolean(again())]).toEqual(["Leads", true]);
    answer = () => doc;
    act(() => again()!.click());
    await flush();
    expect([shown(host), again()]).toEqual(["Leads", undefined]);
  });

  it("shows what was saved also when the refresh after the save fails", async () => {
    answer = () => doc;
    const host = open();
    await flush();
    act(() => host.querySelector<HTMLButtonElement>("[data-document-edit]")!.click());
    type(host.querySelector<HTMLInputElement>('[data-cell="1:0"]')!, "Bea");
    answer = (_path, init) => {
      if (init?.method !== "PATCH") throw new Refusal("no", 500);
      return { ...doc, version: 4, updatedAt: 2, content: JSON.parse(String(init.body)).content };
    };
    act(() => host.querySelector<HTMLButtonElement>("[data-document-save]")!.click());
    await flush();
    expect(host.querySelector("table")!.textContent).toContain("Bea");
    expect(host.querySelector("[data-document-save]")).toBeNull();
  });
});
