// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import { initialState, StoreProvider, type Bot, type Message, type OptionCardData } from "@/state/store";
import { prependComposerDraft, restoreComposerDraft } from "@/lib/drafts";
import { setLocale } from "@/lib/i18n";
import { addPointedChip, forgetPointedChips } from "@/lib/pointed-chips";
import { Composer } from "./Composer";

const DRAFT = "bot:atlas:chat";
const request = (requestId: string, card: Partial<OptionCardData> = {}): Message => ({
  id: `m-${requestId}`, at: 1, role: "bot", kind: "options",
  card: { title: "Approval needed", subtitle: "ls", options: ["Allow", "Deny"], requestId, tool: "Bash", ...card },
});

let root: Root;
let posts: Array<{ path: string; body: any }>;

const open = async (...messages: Message[]) => {
  const bot = { id: "atlas", threadId: "chat", mainThreadId: "chat", tasks: [{ threadId: "chat", title: "Main", createdAt: 1 }], name: "Atlas", title: "", description: "",
    color: "blue", notifications: false, unread: false, busy: false, messages, modelSelection: { instanceId: "fake", model: "fake" } } as Bot;
  initialState.bots = [bot];
  await act(async () => root.render(createElement(StoreProvider, null, createElement(Composer, { bot }))));
};
const field = () => document.querySelector("textarea")!;
const enters = (value: string, inputType: string) => act(async () => {
  Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(field(), value);
  field().dispatchEvent(new InputEvent("input", { bubbles: true, inputType }));
});
const type = async (words: string) => { for (const letter of words) await enters(field().value + letter, "insertText"); };
const erase = async () => { while (field().value) await enters(field().value.slice(0, -1), "deleteContentBackward"); };
const send = () => act(async () => {
  field().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }));
  await new Promise((resolve) => setTimeout(resolve, 0));
});
const button = (name: string) => [...document.querySelectorAll("button")].find((one) => one.textContent === name || one.getAttribute("aria-label") === name)!;
const press = (one: HTMLElement) => act(async () => { one.click(); await new Promise((resolve) => setTimeout(resolve, 0)); });
const allowed = () => posts.filter(({ path }) => path.endsWith("/respond")).map(({ body }) => body.requestId);
const said = () => posts.filter(({ path }) => path === "/api/bots/atlas/messages").map(({ body }) => body.text);

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  posts = [];
  vi.stubGlobal("fetch", (path: string, init?: RequestInit) => {
    if (init?.method !== "POST") return new Promise(() => {});
    posts.push({ path, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined });
    return Promise.resolve(Response.json({ ok: true }));
  });
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  root = createRoot(document.body.appendChild(document.createElement("div")));
});
afterEach(() => {
  act(() => root.unmount());
  document.body.innerHTML = "";
  restoreComposerDraft(DRAFT, { text: "", attachments: [] });
  forgetPointedChips();
  initialState.bots = [];
  vi.unstubAllGlobals();
});

describe("a yes in the message box", () => {
  it("allows the request on show when it is typed, also after a slip of the keys", async () => {
    await open(request("first"), request("second"));
    await press(button("Next request"));
    await type("yess");
    await enters("yes", "deleteContentBackward");
    await send();
    expect(allowed()).toEqual(["second"]);
    expect(said()).toEqual([]);
    expect(field().value).toBe("");
  });

  it.each([
    ["pasted", () => enters("yes", "insertFromPaste")],
    ["dropped in", () => enters("yes", "insertFromDrop")],
    ["left over from pasted words", async () => { await enters("yes?", "insertFromPaste"); await enters("yes", "deleteContentBackward"); }],
    ["put there by the app", () => act(async () => restoreComposerDraft(DRAFT, { text: "yes", attachments: [] }))],
    ["put back after the same word was typed and cleared", async () => { await type("yes"); for (const text of ["", "yes"]) await act(async () => restoreComposerDraft(DRAFT, { text, attachments: [] })); }],
    ["put back after something typed was erased", async () => { await type("no"); await erase(); await act(async () => prependComposerDraft(DRAFT, "yes")); }],
    ["put back after something typed was sent", async () => { await type("wait"); await send(); await act(async () => prependComposerDraft(DRAFT, "yes")); }],
  ])("is an ordinary message when it is %s", async (_, fill) => {
    await open(request("first"));
    await fill();
    await send();
    expect(allowed()).toEqual([]);
    expect(said().at(-1)).toBe("yes");
  });

  it("is an ordinary message when a picked part of a page goes with it", async () => {
    await open(request("first"));
    addPointedChip("chat", { appId: "page", rev: 1, title: "Prices", selector: "h1", tag: "h1", text: "Prices" } as Parameters<typeof addPointedChip>[1]);
    await type("yes");
    await send();
    expect(allowed()).toEqual([]);
    expect(said()).toEqual(["yes"]);
  });

  it("is an ordinary message under a question, also one a tool asks", async () => {
    await open(request("x", { title: "Search X with your X account?", options: ["Use my X account", "Not now"], fixedOptions: true, requestType: "question", tool: "x_search" }));
    await type("yes");
    await send();
    expect(allowed()).toEqual([]);
    expect(said()).toEqual(["yes"]);
  });
});

it("lets a press answer only the request it began on, and leaves the arrows where they are", async () => {
  await open(request("first"), request("second"), request("third"));
  const allow = button("Allow once"), next = button("Next request");
  await press(next);
  await press(allow);
  expect(allowed()).toEqual([]);
  expect(button("Next request")).toBe(next);
  await press(button("Allow once"));
  expect(allowed()).toEqual(["second"]);
});
