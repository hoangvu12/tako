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
  { who: "a session with chat and approvals only", scopes: ["client"], offered: "", readsTasks: false },
  { who: "an admin", scopes: ["admin", "client"], offered: "Tasks", readsTasks: true },
])("once it is known who asks, offers Tasks to $who: \"$offered\"", async ({ scopes, offered, readsTasks }) => {
  const answers: Record<string, object> = { "/api/auth/session": { kind: "session", id: "s1", scopes }, "/api/tracked-tasks": { tasks: [] } };
  const asked: string[] = [];
  let answerSession = () => {};
  const sessionAnswered = new Promise<void>((resolve) => { answerSession = resolve; });
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    asked.push(String(input));
    if (String(input) === "/api/auth/session") await sessionAnswered;
    return new Response(JSON.stringify(answers[String(input)] ?? {}), { headers: { "content-type": "application/json" } });
  });
  const { TasksOffer } = await import("./TasksOffer");
  const { BotEditorStore, initialState } = await import("@/state/store");
  const value = { state: initialState, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(TasksOffer) })));
  await vi.waitFor(() => expect(asked).toContain("/api/auth/session"));
  expect(screen.textContent).toBe("");
  expect(asked).not.toContain("/api/tracked-tasks");
  answerSession();
  if (readsTasks) await vi.waitFor(() => expect(asked).toContain("/api/tracked-tasks"), { timeout: 10_000 });
  else await new Promise((resolve) => setTimeout(resolve, 50));
  expect(screen.textContent).toBe(offered);
  expect(asked.includes("/api/tracked-tasks")).toBe(readsTasks);
});
