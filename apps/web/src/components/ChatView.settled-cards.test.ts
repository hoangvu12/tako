// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import type { AppState, Bot, InstanceInfo, Message } from "@/state/store";

vi.mock("./DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("./DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: false }, host: { packaged: true, platform: "other" } }, ready: true }),
}));
vi.mock("./ModelPicker", () => ({ ModelPicker: () => null }));

const { ChatView } = await import("./ChatView");
const { BotEditorStore, initialState } = await import("@/state/store");
const { t } = await import("@/lib/i18n");

const at = (minute: number) => new Date(2026, 9, 21, 9, minute).getTime();
const transcript = (tail: Message[]): Message[] => [
  { id: "m1", parentId: null, role: "user", kind: "text", text: "Draft the weekly update.", at: at(1) },
  { id: "m2", parentId: "m1", role: "bot", kind: "text", text: "Here is the draft.", at: at(2), turnId: "t1", turnTerminal: true },
  ...tail,
];
const pepper = (messages: Message[]): Bot => ({
  id: "pepper", threadId: "main", name: "Pepper", title: "", description: "", color: "green",
  notifications: true, unread: false, busy: false, messages, activeLeafId: messages.at(-1)!.id, modelSelection: { instanceId: "test", model: "m" },
  tasks: [
    { threadId: "main", title: "Chat", createdAt: 1, busy: false, activity: "idle", modelSelection: { instanceId: "test", model: "m" }, approvalMode: "ask" },
  ],
});

const dispatch = vi.fn();
const request = vi.fn((_url: string, _init?: RequestInit) => new Promise<Response>(() => {}));
const shown = () => document.body.textContent ?? "";
const button = (name: string) => [...document.querySelectorAll("button")].find((one) => one.textContent?.includes(name));
const press = async (name: string) => { flushSync(() => button(name)!.click()); await settle(); };
let root: Root;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
async function draw(messages: Message[]) {
  const bot = pepper(messages);
  const state: AppState = {
    ...initialState, connected: true, selectedId: "pepper", bots: [bot],
    instances: [{ instanceId: "test", driverKind: "codex", displayName: "Test", snapshot: { state: "available" } } as InstanceInfo],
  };
  const value = { state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root.render(createElement(BotEditorStore, { value, children: createElement(ChatView, { bot }) })));
  await settle();
}
beforeAll(() => {
  vi.stubGlobal("fetch", request);
  const container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterAll(() => {
  root.unmount();
  vi.unstubAllGlobals();
});

const question = { title: "Your bot has a question", subtitle: "Which page?", options: ["Home", "Pricing"], requestId: "q1", requestType: "question" as const };
const permission = { title: "Approval needed", subtitle: "ls ~/Desktop", options: ["Allow", "Deny"], requestId: "p1", requestType: "permission" as const, tool: "Bash" };
const card = (id: string, fields: NonNullable<Message["card"]>): Message => ({ id, parentId: "m2", role: "bot", kind: "options", text: fields.subtitle, at: at(3), card: fields });

describe("a settled card in a simple chat", () => {
  it("keeps Tako's intro after the person has written, with only its chips gone", async () => {
    const intro: Message = { id: "i1", parentId: null, role: "bot", kind: "options", helperIntro: true, text: "Hey!", at: at(0),
      card: { title: "Hey!", subtitle: "", options: ["What are my bots up to?"], dismissed: true } };
    await draw([intro, { ...transcript([])[0]!, parentId: "i1" }, transcript([])[1]!]);
    expect(document.querySelector('[data-helper-intro="i1"]')).not.toBeNull();
    expect(document.querySelectorAll("[data-helper-line]").length).toBeGreaterThan(0);
    expect(document.querySelector("[data-helper-step]")).toBeNull();
  });

  it("keeps an answered question in place, its title grey and only the picked choice", async () => {
    await draw(transcript([card("c1", { ...question, answered: "answer", answeredText: "Pricing" })]));
    const answered = document.querySelector<HTMLElement>('[data-ask-card="answered"]');
    expect(answered).not.toBeNull();
    expect(answered!.textContent).toContain("Which page?");
    expect(answered!.textContent).toContain("Pricing");
    expect(answered!.textContent).not.toContain("Home");
  });

  it("folds a question nobody answered to one grey line that opens to the question and its choices", async () => {
    await draw(transcript([card("ranOut", { ...question, dismissed: true })]));
    expect(shown()).toContain("Pepper didn't get an answer");
    expect(shown()).not.toContain("Home");
    await press("Pepper didn't get an answer");
    expect(shown()).toContain("Which page?");
    expect(shown()).toContain("Home · Pricing");
  });

  it("folds an answered permission to one bar with the answer, which opens to what was asked", async () => {
    await draw(transcript([card("step", { ...permission, answered: "deny" })]));
    expect(shown()).toContain("CommandDenied · ls ~/Desktop");
    await draw(transcript([card("step", { ...permission, answered: "deny", dismissed: true, expired: true })]));
    expect(shown()).toContain("CommandExpired · ls ~/Desktop");
    await draw(transcript([card("step", { ...permission, answered: "allow" })]));
    expect(shown()).toContain("CommandAllowed once · ls ~/Desktop");
    expect(shown()).not.toContain("Run a command");
    await press("Allowed once");
    expect(shown()).toContain("Run a command");
  });

  it("leaves a bar for a message a bot sent through an app without asking, which says so when opened", async () => {
    await draw(transcript([card("sent", { title: "Approval needed", subtitle: JSON.stringify({ channel: "#launch", text: "Kettles land Friday." }), options: [], requestId: "s1", requestType: "permission", tool: "slack/send_channel_message",
      actionKind: "app-send", appAction: { app: "Slack", action: "Send channel message", target: "#launch" }, answered: "allow", autoApplied: true })]));
    expect(shown()).toContain("SlackSent · #launch");
    await press("Sent");
    for (const part of ["Send channel message", "Kettles land Friday.", "Sent without asking first, as your rules allow"]) expect(shown()).toContain(part);
  });

  it("says a setting a bot changed without asking in one grey line, which opens to old and new and takes it back with Undo", async () => {
    const change = { rows: [{ setting: "bot.replyStyle", owner: { id: "nova", name: "Nova" }, from: "default", to: "conversational" }], byBotId: "pepper", applied: true as const };
    const changed = { title: "", subtitle: "", options: [], requestId: "set1", requestType: "permission" as const, tool: "tako_settings", answered: "allow", dismissed: true, autoApplied: true, settingsChange: change };
    await draw(transcript([card("setting", changed)]));
    const words = t("chat.line.settingChangedFor", { setting: t("botSettings.replyStyle.title"), name: "Nova" });
    expect(shown()).toContain(words);
    expect(shown()).not.toContain(t("botSettings.replyStyle.conversational"));
    await press(words);
    expect(shown()).toContain(t("botSettings.replyStyle.conversational"));
    request.mockClear();
    await press("Undo");
    expect(request.mock.calls.map(([url, init]) => [url, init?.method, init?.body])).toEqual([[expect.stringContaining("/api/threads/main/undo"), "POST", JSON.stringify({ requestId: "set1" })]]);
    await draw(transcript([card("setting", { ...changed, undone: true })]));
    expect(button("Undo")).toBeUndefined();
    expect([...document.querySelectorAll("[data-undo-slot] > :not([aria-hidden])")].map((one) => one.textContent)).toEqual(["Undone"]);
  });

  it("says whether a bot turned the AI app's skills on or off", async () => {
    const said = async (to: boolean) => {
      const settingsChange = { rows: [{ setting: "bot.engineSkills", owner: { id: "nova", name: "Nova" }, from: !to, to }], byBotId: "pepper", applied: true as const };
      await draw(transcript([card("skills", { title: "", subtitle: "", options: [], requestId: "set3", requestType: "permission" as const, tool: "tako_settings", answered: "allow", dismissed: true, autoApplied: true, settingsChange })]));
      return shown();
    };
    expect(await said(false)).toContain("Turned off the AI app's skills for Nova");
    expect(await said(true)).toContain("Turned on the AI app's skills for Nova");
  });

  it("makes a setting that asked first a bar with the answer, and Undo only when it was allowed", async () => {
    const rows = ["Nova", "Quill"].map((name) => ({ setting: "bot.replyStyle", owner: { id: name, name }, from: "default", to: "conversational" }));
    const asked = { title: "", subtitle: "", options: [], requestId: "set2", requestType: "permission" as const, tool: "tako_settings" };
    await draw(transcript([card("askedSetting", { ...asked, answered: "allow", dismissed: true, settingsChange: { rows, byBotId: "pepper", applied: true } })]));
    expect(shown()).toContain(`SettingsAllowed · ${t("chat.line.settingChangedOn", { setting: t("botSettings.replyStyle.title"), count: 2 })}`);
    expect(button("Undo")).toBeDefined();
    await draw(transcript([card("askedSetting", { ...asked, answered: "deny", settingsChange: { rows, byBotId: "pepper" } })]));
    expect(shown()).toContain(`SettingsDenied · ${t("chat.line.settingChangeOn", { setting: t("botSettings.replyStyle.title"), count: 2 })}`);
    expect(button("Undo")).toBeUndefined();
  });

  it("leaves a bar for a deleted bot and for a suggested routine the person dismissed", async () => {
    await draw(transcript([card("left", { title: "", subtitle: "", options: [], requestId: "d1", tool: "delete_bot", answered: "allow", dismissed: true,
      teamSetupRequest: { version: 1, requestId: "d1", botId: "pepper", threadId: "main", reason: "", createdAt: 1, requesterRevision: "r", newTeams: [], operations: [], deletion: { botId: "old", name: "Draft helper", expectedRevision: "r" },
        result: { state: "applied", newTeams: [], bots: [{ id: "old", name: "Draft helper", action: "deleted" }] } } })]));
    expect(shown()).toContain("Draft helperDeleted");
    await draw(transcript([card("dismissed", { title: "", subtitle: "", options: [], requestId: "r1", tool: "schedule_routine", answered: "deny", dismissed: true,
      routineRequest: { version: 1, requestId: "r1", botId: "pepper", threadId: "main", createdAt: 1, suggested: true,
        operation: { action: "create", routine: { name: "Morning brief", instructions: "Tell me what needs me today.", schedule: { type: "daily", time: "09:00", weekdays: [1, 2, 3, 4, 5] }, runOn: "here", durationMinutes: 30 } } } })]));
    expect(shown()).toContain("Suggested routineDismissed · Morning brief");
    expect(shown()).not.toContain("Tell me what needs me today.");
    await press("Dismissed");
    expect(shown()).toContain("Tell me what needs me today.");
  });

  it("leaves no row for a stopped question", async () => {
    await draw(transcript([card("c1", { ...question, answered: "answer", answeredText: "Pricing", stopped: true })]));
    expect(document.querySelector("[data-ask-card]")).toBeNull();
  });
});
