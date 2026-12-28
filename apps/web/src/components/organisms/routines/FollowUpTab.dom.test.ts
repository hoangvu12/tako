// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { publishLiveFrame } from "@/lib/live-events";
import { BotEditorStore, initialState, type Bot } from "@/state/store";
import type { BotWaitView } from "../../../../../../packages/shared/waits";
import { forgetAnswers } from "@/state/server-data/kept-answers";
import { FollowUpTab } from "./FollowUpTab";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const scout = { id: "scout", threadId: "main", mainThreadId: "main", name: "Scout", title: "", description: "", color: "green", modelSelection: { instanceId: "claude", model: "claude-sonnet-5" },
  notifications: true, unread: false, messages: [], tasks: [{ threadId: "main", title: "Scout" }, { threadId: "launch", title: "Launch week" }] } as unknown as Bot;
const until = Date.now() + 3_600_000;
const wait: BotWaitView = { id: "w1", botId: "scout", threadId: "launch", label: "Build is green", waitsFor: { kind: "url_contains", url: "https://ci.example/42", text: "Passed" }, followUp: "Post the release note.", until };

let root: Root;
let waits: BotWaitView[];
let sent: string[];
const dispatch = vi.fn();
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 80)); });
const text = () => document.body.textContent ?? "";
const action = (name: string) => document.querySelector<HTMLButtonElement>(`[data-follow-up-action="${name}"]`)!;

async function open(bot: Bot = scout) {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  const value = { state: { ...initialState, hydrated: true as const, connected: true, bots: [bot] }, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  await act(async () => root.render(createElement(BotEditorStore, { value, children: createElement(FollowUpTab, { tab: { kind: "followUp", botId: "scout", waitId: "w1", name: "Build is green" } }) })));
  await settle();
}

beforeEach(() => {
  forgetAnswers();
  setLocale("en");
  waits = [wait];
  sent = [];
  dispatch.mockReset();
  vi.stubGlobal("fetch", vi.fn<typeof fetch>(async (path, init) => {
    if (init?.method === "POST") {
      sent.push(String(path));
      waits = [];
    }
    return new Response(JSON.stringify(path === "/api/waits" ? { waits } : path === "/api/devices" ? { devices: [] } : {}));
  }));
});
afterEach(() => { act(() => root.unmount()); vi.unstubAllGlobals(); document.body.innerHTML = ""; });

it("says it couldn't load when the first read fails, and reads again on Try again", async () => {
  const answers = vi.mocked(fetch).getMockImplementation()!;
  vi.mocked(fetch).mockImplementation(async (path, init) => path === "/api/waits" ? new Response("{}", { status: 503 }) : answers(path, init));
  await open();
  expect(document.querySelector("[role=alert]")?.textContent).toBe("Couldn't load this.");
  vi.mocked(fetch).mockImplementation(answers);
  await act(async () => document.querySelector<HTMLButtonElement>("[role=alert] + button")!.click());
  await settle();
  expect(text()).toContain("https://ci.example/42 to say “Passed”");
});

it("says what it waits for, the chat it was set in and what happens then, and opens that chat", async () => {
  await open();
  for (const words of ["Build is green", "https://ci.example/42 to say “Passed”", "Launch week", "Post the release note."]) expect(text()).toContain(words);
  await act(async () => action("open-chat").click());
  expect(dispatch).toHaveBeenCalledWith({ type: "switchTask", botId: "scout", threadId: "launch" });
});

it("is cancelled from its page, which then says it is over", async () => {
  await open();
  await act(async () => action("cancel").click());
  await settle();
  expect(sent).toEqual(["/api/waits/w1/cancel"]);
  expect(text()).toBe("This follow-up is over.");
});

it("shows at once when opened again without asking, and is over once it fired while closed", async () => {
  await open();
  const reads = () => vi.mocked(fetch).mock.calls.filter(([path]) => path === "/api/waits").length;
  expect(reads()).toBe(1);
  act(() => root.unmount());
  await open();
  expect(text()).toContain("https://ci.example/42 to say “Passed”");
  expect(reads()).toBe(1);

  act(() => root.unmount());
  waits = [];
  publishLiveFrame({ kind: "waits" });
  await open();
  expect(text()).toBe("This follow-up is over.");
  expect(reads()).toBe(2);
});

it("stays readable while its device is offline, and can't be cancelled", async () => {
  await open({ ...scout, device: { id: "laptop-c", name: "laptop-c" }, deviceOffline: true });
  expect(text()).toContain("https://ci.example/42 to say “Passed”");
  expect(action("cancel").closest("fieldset:disabled")).not.toBeNull();
  expect(action("open-chat").closest("fieldset:disabled")).toBeNull();
});
