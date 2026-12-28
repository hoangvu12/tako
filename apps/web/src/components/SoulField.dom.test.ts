// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { BotEditorStore, initialState, type Bot } from "@/state/store";
import { SoulField } from "./SoulField";

const bot = (soulDrift: boolean) => ({ id: "nova", threadId: "main", name: "Nova", description: "", color: "blue", soul: "Be brief.", soulDrift, messages: [] }) as unknown as Bot;

let onDisk: { soul: string; revision: string; file: string; drift: boolean; fileText?: string };
let reads: number;
let sent: Array<{ path: string; body: unknown }>;
let root: Root;
const button = (at: number) => document.querySelectorAll<HTMLButtonElement>("button")[at]!;
const shownText = () => document.querySelector("pre")?.textContent;
const settle = () => new Promise((resolve) => setTimeout(resolve, 80));
function open(soulDrift: boolean) {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  const value = { state: { ...initialState, bots: [bot(soulDrift)] }, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(SoulField, { bot: bot(soulDrift), onPatch: vi.fn(), simple: { label: "Instructions", placeholder: "" } }) })));
}
function close() {
  flushSync(() => root.unmount());
  document.body.innerHTML = "";
}

beforeEach(() => {
  forgetAnswers();
  reads = 0;
  sent = [];
  onDisk = { soul: "Be brief.", revision: "r1", file: "/bots/nova/SOUL.md", drift: true, fileText: "Be kind." };
  vi.stubGlobal("fetch", async (path: string, init?: RequestInit) => {
    if (init?.method === "POST") {
      sent.push({ path, body: JSON.parse(String(init.body)) });
      onDisk = { soul: "Be kind.", revision: "r3", file: onDisk.file, drift: false };
      return Response.json({});
    }
    reads++;
    return Response.json(onDisk);
  });
});
afterEach(() => {
  close();
  vi.unstubAllGlobals();
});

it("shows the text changed on disk at once when opened again, and asks nothing", async () => {
  open(true);
  expect(shownText()).toBe("");
  await vi.waitFor(() => expect(shownText()).toBe("Be kind."));
  close();
  open(true);
  expect(shownText()).toBe("Be kind.");
  await settle();
  expect(reads).toBe(1);
});

it("finds a change on disk that the bot has not come across yet", async () => {
  open(false);
  expect(shownText()).toBeUndefined();
  await vi.waitFor(() => expect(shownText()).toBe("Be kind."));
});

it("takes the text from disk, also after something else about the bot was changed since the page opened", async () => {
  open(true);
  await vi.waitFor(() => expect(shownText()).toBe("Be kind."));
  onDisk = { ...onDisk, revision: "r2" };
  flushSync(() => button(0).click());
  await vi.waitFor(() => expect(sent).toEqual([{ path: "/api/bots/nova/soul/apply-file", body: { fileText: "Be kind.", expectedRevision: "r2" } }]));
  await vi.waitFor(() => expect(shownText()).toBeUndefined());
});

it("leaves it to the server to refuse when the saved text is no longer the one on screen", async () => {
  open(true);
  await vi.waitFor(() => expect(shownText()).toBe("Be kind."));
  onDisk = { ...onDisk, soul: "Written elsewhere.", revision: "r2" };
  flushSync(() => button(0).click());
  await vi.waitFor(() => expect(sent).toEqual([{ path: "/api/bots/nova/soul/apply-file", body: { fileText: "Be kind.", expectedRevision: "r1" } }]));
});
