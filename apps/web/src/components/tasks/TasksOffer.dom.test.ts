// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

let root: Root;
let screen: HTMLElement;
beforeEach(() => {
  vi.resetModules();
  screen = document.createElement("div");
  root = createRoot(screen);
});
afterEach(() => {
  root.unmount();
  vi.unstubAllGlobals();
});

it.each([
  { who: "a session with chat and approvals only", scopes: ["client"], offered: "" },
  { who: "an admin", scopes: ["admin", "client"], offered: "Tasks" },
])("offers Tasks to $who: \"$offered\"", async ({ scopes, offered }) => {
  const answers: Record<string, object> = { "/api/auth/session": { kind: "session", id: "s1", scopes }, "/api/tracked-tasks": { tasks: [] } };
  const asked: string[] = [];
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    asked.push(String(input));
    return new Response(JSON.stringify(answers[String(input)] ?? {}), { headers: { "content-type": "application/json" } });
  });
  const { TasksOffer } = await import("./TasksOffer");
  const { BotEditorStore, initialState } = await import("@/state/store");
  const value = { state: initialState, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(TasksOffer) })));
  await vi.waitFor(() => expect(asked).toContain("/api/auth/session"));
  await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.textContent).toBe(offered);
});
