// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";
import type { Bot } from "@/state/store";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { useMainThreadLine } from "./main-thread-line";

const awayFromMain = (changedAt: number) => ({
  id: "nova", threadId: "side", mainThreadId: "main", name: "Nova", color: "blue", messages: [],
  tasks: [{ threadId: "main", title: "Main", createdAt: 1, updatedAt: changedAt }, { threadId: "side", title: "Side", createdAt: 2 }],
}) as unknown as Bot;

let asked: string[];
let line: string;
let host: HTMLElement;
let root: Root;
const Line = ({ bot }: { bot: Bot }) => useMainThreadLine(bot, true, []);
const show = (bot: Bot | null) => flushSync(() => root.render(bot && createElement(Line, { bot })));
const settle = () => new Promise((resolve) => setTimeout(resolve, 80));

beforeEach(() => {
  forgetAnswers();
  asked = [];
  line = "The list is ready.";
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    asked.push(String(input));
    return new Response(JSON.stringify({ messages: [{ id: "m1", role: "bot", kind: "text", text: line, at: 1 }], activeLeafId: null }), { status: 200, headers: { "content-type": "application/json" } });
  });
  host = document.createElement("div");
  root = createRoot(host);
});
afterEach(() => {
  flushSync(() => root.unmount());
  vi.unstubAllGlobals();
});

it("shows the main chat's last line at once the second time, and asks again only when that chat went on", async () => {
  show(awayFromMain(1));
  await settle();
  expect(host.textContent).toBe("The list is ready.");
  expect(asked).toHaveLength(1);

  show(null);
  show(awayFromMain(1));
  expect(host.textContent).toBe("The list is ready.");
  await settle();
  expect(asked).toHaveLength(1);

  line = "Two things were added.";
  show(awayFromMain(2));
  expect(host.textContent).toBe("The list is ready.");
  await settle();
  expect(host.textContent).toBe("Two things were added.");
  expect(asked).toHaveLength(2);
});
