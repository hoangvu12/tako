// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterAll, beforeAll, describe, expect, it, vi } from "vite-plus/test";
import type { AppState, Bot, InstanceInfo, Message } from "@/state/store";

vi.mock("@/components/organisms/app-frame/DesktopCapabilities", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/components/organisms/app-frame/DesktopCapabilities")>(),
  useDesktopCapabilities: () => ({ capabilities: { dictation: { available: false }, host: { packaged: true, platform: "other" } }, ready: true }),
}));
vi.mock("@/components/organisms/model-picker/ModelPicker", () => ({ ModelPicker: () => null }));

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
    { threadId: "main", title: "Chat", createdAt: 1, busy: false, activity: "idle", modelSelection: { instanceId: "test", model: "m" } },
  ],
});

const dispatch = vi.fn();
const request = vi.fn((_url: string, _init?: RequestInit) => new Promise<Response>(() => {}));
const shown = () => document.body.textContent ?? "";
function seen(): string {
  const page = document.body.cloneNode(true) as HTMLElement;
  for (const unseen of page.querySelectorAll('[aria-hidden="true"]')) unseen.remove();
  return page.textContent ?? "";
}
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
    await draw(transcript([card("ranOut", { ...question, answered: "unavailable", dismissed: true })]));
    expect(shown()).toContain("Pepper didn't get an answer");
    expect(shown()).not.toContain("Home");
    await press("Pepper didn't get an answer");
    expect(shown()).toContain("Which page?");
    expect(shown()).toContain("Home · Pricing · Something else…");
  });

  it("folds an answered permission to one bar with the answer, which opens to what was asked", async () => {
    await draw(transcript([card("step", { ...permission, answered: "deny" })]));
    expect(shown()).toContain("CommandDenied · ls ~/Desktop");
    await draw(transcript([card("step", { ...permission, answered: "deny", dismissed: true, expired: true })]));
    expect(shown()).toContain("CommandExpired, not done · ls ~/Desktop");
    await draw(transcript([card("step", { ...permission, answered: "allow" })]));
    expect(shown()).toContain("CommandAllowed once · ls ~/Desktop");
    expect(shown()).not.toContain("Run a command");
    await press("Allowed once");
    expect(shown()).toContain("Run a command");
  });

  it("leaves a bar for a message a bot sent through an app without asking, which opens to what went out", async () => {
    await draw(transcript([card("sent", { title: "Approval needed", subtitle: JSON.stringify({ channel: "#launch", text: "Kettles land Friday." }), options: [], requestId: "s1", requestType: "permission", tool: "slack/send_channel_message",
      actionKind: "app-send", appAction: { app: "Slack", action: "Send channel message", target: "#launch" }, answered: "allow", autoApplied: true, sendResult: { state: "sent" } })]));
    expect(shown()).toContain("SlackSent · #launch");
    await press("Sent");
    for (const part of ["Send channel message", "Kettles land Friday."]) expect(shown()).toContain(part);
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
    expect(seen()).toContain(`${words}Undone`);
  });

  it("offers Undo on a skills change and a deleted routine, and says Undone with no Undo left once they are taken back", async () => {
    const skills = { title: "", subtitle: "", options: [], answered: "allow", autoApplied: true, requestId: "sk1", tool: "manage_bot_skills", skillsChange: { did: "remove" as const, skills: ["changelog"], undo: [] } };
    const routine = { title: "", subtitle: "", options: [], answered: "allow", dismissed: true, autoApplied: true, requestId: "ro1", tool: "schedule_routine",
      routineRequest: { version: 1 as const, requestId: "ro1", botId: "pepper", threadId: "main", createdAt: 1, resultId: "routine-1", operation: { action: "delete" as const, routineId: "routine-1", expectedUpdatedAt: 1 },
        undo: { name: "Broken fetch", before: { name: "Broken fetch", instructions: "Fetch it.", schedule: { type: "daily" as const, time: "09:00", weekdays: [1] }, runOn: "here" as const, durationMinutes: 30, enabled: true } } } };
    for (const [id, fields] of [["skillsGone", skills], ["routineGone", routine]] as const) {
      await draw(transcript([card(id, fields as NonNullable<Message["card"]>)]));
      expect(button("Undo")).toBeDefined();
      expect(seen()).not.toContain("Undone");
      await draw(transcript([card(id, { ...fields, undone: true } as NonNullable<Message["card"]>)]));
      expect(button("Undo")).toBeUndefined();
      expect(seen()).toContain("Undone");
    }
  });

  it("says on an app step's bar what was answered until the app's result is known, then what happened, and opens by itself when it failed", async () => {
    const remove = { title: "Approval needed", subtitle: JSON.stringify({ page: "Roadmap" }), options: ["Allow", "Deny"], requestId: "del1", requestType: "permission" as const, tool: "notion/delete_page",
      actionKind: "app-delete" as const, appAction: { app: "Notion", action: "Delete page", target: "Roadmap" } };
    await draw(transcript([card("del", { ...remove, answered: "allow" })]));
    expect(shown()).toContain("NotionAllowed once · Delete page: Roadmap");
    await draw(transcript([card("del", { ...remove, answered: "allow", sendResult: { state: "sent" } })]));
    expect(shown()).toContain("NotionDeleted · Roadmap");
    expect(shown()).not.toContain("PageRoadmap");
    await press("Deleted");
    expect(shown()).toContain("Delete page");
    expect(shown().split("Roadmap")).toHaveLength(3);
    await press("Deleted");
    await draw(transcript([card("del", { ...remove, answered: "allow", sendResult: { state: "failed" } })]));
    expect(shown()).toContain("NotionDidn't work · Delete page: Roadmap");
    expect(shown()).toContain("PageRoadmap");
    await draw(transcript([card("del", { ...remove, answered: "allow", sendResult: { state: "unknown" } })]));
    expect(shown()).toContain("NotionNot sure it worked. Check Notion · Delete page: Roadmap");
    await draw(transcript([card("del", { ...remove, answered: "unavailable", dismissed: true, expired: true })]));
    expect(shown()).toContain("NotionExpired, not done · Delete page: Roadmap");
  });

  it("says an engine step in plain words, never as raw data: a file's path and what was written, a search's words, a tool's named values", async () => {
    const step = (tool: string, subtitle: string) => card(tool, { title: "Approval needed", subtitle, options: ["Allow", "Deny"], requestId: tool, requestType: "permission" as const, tool, answered: "allow" });
    await draw(transcript([step("Write", "/tmp/report.md\nhello\nthere")]));
    expect(shown()).toContain("FileAllowed once · /tmp/report.md");
    expect(shown()).not.toContain("hello");
    await press("Allowed once");
    expect(shown()).toContain("Write a file");
    expect(shown()).toContain("hello\nthere");
    await draw(transcript([step("WebSearch", JSON.stringify({ query: "ferry times" }))]));
    expect(shown()).toContain("WebAllowed once · ferry times");
    await draw(transcript([step("mcp__ferries__book_seat", JSON.stringify({ route: "north", seats: 2, options: { window: true, notes: ["quiet", "front"] } }))]));
    expect(shown()).toContain("ToolAllowed once · Book seat");
    await press("Allowed once");
    expect(shown()).toContain("Routenorth");
    expect(shown()).toContain("OptionsWindow: true, Notes: quiet; front");
    expect(shown()).not.toMatch(/[{}]/u);
    await draw(transcript([step("mcp__ferries__leave_note", '{"route":"north","note":"a very lo')]));
    await press("Allowed once");
    expect(shown()).toContain("Notea very lo…");
    expect(shown()).not.toMatch(/[{}]/u);
  });

  it("keeps the Cancelled bar of a skill the person said no to, also when the server set the card aside", async () => {
    const skill = { title: "Enable skill \"forward-mail\"?", subtitle: "Forwards the mail.", options: ["Enable", "Deny"], requestId: "sk1", requestType: "permission" as const, tool: "stage_skill",
      skillRequest: { version: 1 as const, requestId: "sk1", botId: "b1", threadId: "t1", stagedId: "st", action: "create" as const, name: "forward-mail", gist: "", warnings: [], createdAt: 1 } };
    await draw(transcript([card("skill", { ...skill, answered: "deny", dismissed: true })]));
    expect(shown()).toContain("SkillCancelled · forward-mail");
  });

  it("says that a yes reached the whole session", async () => {
    await draw(transcript([card("wide", { ...permission, answered: "allow", allowedFor: "session" })]));
    expect(shown()).toContain("CommandAllowed for this session · ls ~/Desktop");
  });

  it("says that a setting could not be changed, and counts only the bots it did change", async () => {
    const row = (name: string, failure?: string) => ({ setting: "bot.replyStyle", owner: { id: name, name }, from: "default", to: "conversational", ...(failure ? { failure } : {}) });
    const changed = { title: "", subtitle: "", options: [], requestId: "set3", requestType: "permission" as const, tool: "tako_settings", answered: "allow", dismissed: true, autoApplied: true };
    const setting = t("botSettings.replyStyle.title");
    await draw(transcript([card("unchanged", { ...changed, settingsChange: { rows: [row("Nova", "It is locked.")], byBotId: "pepper", applied: true } })]));
    expect(shown()).toContain(t("chat.line.settingNotChangedFor", { setting, name: "Nova" }));
    expect(shown()).not.toContain(t("chat.line.settingChangedFor", { setting, name: "Nova" }));
    await draw(transcript([card("unchanged", { ...changed, settingsChange: { rows: [row("Nova"), row("Quill", "It is locked."), row("Rivet")], byBotId: "pepper", applied: true } })]));
    expect(shown()).toContain(t("chat.line.settingChangedOn", { setting, count: 2 }));
  });

  it("keeps the warning about what stays behind when several bots move to another device", async () => {
    const rows = ["Nova", "Quill"].map((name) => ({ setting: "bot.replyStyle", owner: { id: name, name }, from: "default", to: "conversational" }));
    await draw(transcript([card("moved", { title: "", subtitle: "", options: [], requestId: "set4", requestType: "permission", tool: "tako_settings", answered: "allow", dismissed: true,
      settingsChange: { rows, byBotId: "pepper", applied: true, leavesBehind: "Does not move along: 2 files." } })]));
    expect(shown()).not.toContain("Does not move along: 2 files.");
    await press("Allowed");
    expect(shown()).toContain("Does not move along: 2 files.");
  });

  it.each([
    ["said no", {}, "Denied", "You said no, so Pepper did not use Studio PC."],
    ["did not answer", { dismissed: true, expired: true }, "Expired", "Nobody answered in time, so Pepper did not use Studio PC."],
    ["set the computer to Never allow", { dismissed: true, computer: { deviceId: "d1", name: "Studio PC", setToNever: true as const } }, "Denied", "Studio PC is set to Never allow, so Pepper did not use it. Change it in Settings › Permissions."],
  ])("says that the person %s when a bot did not get to use a computer", async (_, how, state, sentence) => {
    const asked = { title: "", subtitle: "", options: [], requestId: "pc1", requestType: "permission" as const, tool: "use_computer", computer: { deviceId: "d1", name: "Studio PC" } };
    await draw(transcript([card("pc", { ...asked, answered: "deny", ...how })]));
    await press(state);
    expect(shown()).toContain(sentence);
    expect(shown().includes("Change it in Settings")).toBe(sentence.includes("Change it in Settings"));
    expect(shown()).not.toContain(t("chat.bar.usesComputerDetail", { name: "Pepper" }));
  });

  it("names the deleted bot on the bar of a deletion any bot asked for or did without asking", async () => {
    const asked = { title: "Delete a bot", subtitle: "bot: Draft helper", options: ["Allow once", "Deny"], requestId: "d3", requestType: "permission" as const, tool: "tako_action_card", actionKind: "delete-bot" as const, answered: "allow" };
    await draw(transcript([card("gone", { ...asked, deletedBot: { name: "Draft helper" } })]));
    expect(shown()).toContain("Draft helperDeleted");
    expect(shown()).not.toContain("Allowed once");
    await draw(transcript([card("gone", { ...asked, options: [], autoApplied: true, deletedBot: { name: "Draft helper" } })]));
    expect(shown()).toContain("Draft helperDeleted");
    await draw(transcript([card("gone", { ...asked, answered: "deny" })]));
    expect(shown()).toContain("ActionDenied · Delete a bot · Draft helper");
  });

  it("says what is gone for good on the bar of a deletion nobody was asked about", async () => {
    await draw(transcript([card("gone", { title: "Deleted 2 of Nova's conversations", subtitle: "bot: Nova\nconversations: Kettle notes, Old plan", options: [], requestId: "d4", requestType: "permission", tool: "tako_action_card", actionKind: "delete-data", answered: "allow", autoApplied: true, sendResult: { state: "sent" } })]));
    expect(shown()).toContain("ActionDeleted 2 of Nova's conversations");
    expect(shown()).not.toContain("Allowed once");
    await press("Deleted 2");
    for (const part of ["Kettle notes, Old plan", "Deleted without asking first, as your rules allow"]) expect(shown()).toContain(part);
  });

  it("says that Full access let a deletion go when the record knows it", async () => {
    await draw(transcript([card("gone-at-full-access", { title: "Deleted 2 of Nova's conversations", subtitle: "bot: Nova\nconversations: Kettle notes, Old plan", options: [], requestId: "d5", requestType: "permission", tool: "tako_action_card", actionKind: "delete-data", answered: "allow", autoApplied: true, notAskedBecause: "full-access", sendResult: { state: "sent" } })]));
    await press("Deleted 2");
    expect(shown()).toContain("Deleted without asking first: Full access doesn't ask");
    expect(shown()).not.toContain("as your rules allow");
  });

  it("opens a message sent without asking to where it went, the account and its plain text", async () => {
    await draw(transcript([card("posted", { title: "Approval needed", subtitle: JSON.stringify({ channel: "launch", text: "Kettles land Friday." }), options: [], requestId: "s2", requestType: "permission", tool: "slack/slack_post_message",
      actionKind: "message", appAction: { app: "Slack", action: "Post message", target: "#launch" }, messageReview: { app: "Slack", to: "#launch", account: "Harrow Studio", text: "Kettles land Friday." },
      answered: "allow", autoApplied: true, sendResult: { state: "sent" } })]));
    expect(shown()).toContain("SlackSent · #launch");
    await press("Sent");
    for (const part of ["Harrow Studio", "Kettles land Friday.", "Sent without asking first, as your rules allow"]) expect(shown()).toContain(part);
    expect(shown()).not.toContain("Channel");
  });

  it("leaves a chat's own folder out of an opened command", async () => {
    const ran = (cwd: string) => ({ ...permission, answered: "allow", exactCommand: { command: "ls ~/Desktop", cwd } });
    await draw(transcript([card("ran", ran("/data/threads/a2e05e61-a85f-4f61-a695-72669b0811b3") as NonNullable<Message["card"]>)]));
    await press("Allowed once");
    expect(shown()).not.toContain("a2e05e61");
    await draw(transcript([card("ranInProject", ran("/home/alex/harrow-studio") as NonNullable<Message["card"]>)]));
    await press("Allowed once");
    expect(shown()).toContain("In the folder harrow-studio");
  });

  it("folds a bot deletion the person cancelled to one bar", async () => {
    await draw(transcript([card("kept", { title: "Delete Draft helper?", subtitle: "Draft helper and its chats go.", options: ["Delete", "Cancel"], requestId: "d2", tool: "delete_bot", answered: "deny",
      teamSetupRequest: { version: 1, requestId: "d2", botId: "pepper", threadId: "main", reason: "", createdAt: 1, requesterRevision: "r", newTeams: [], operations: [], deletion: { botId: "old", name: "Draft helper", expectedRevision: "r" } } })]));
    expect(shown()).toContain("BotCancelled · Draft helper");
    expect(shown()).not.toContain("Draft helper and its chats go.");
    await press("Cancelled");
    expect(shown()).toContain("Draft helper and its chats go.");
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
    expect(seen()).toContain("Suggested routineDismissed · Morning brief");
    expect(shown()).not.toContain("Tell me what needs me today.");
    await press("Dismissed");
    expect(shown()).toContain("Tell me what needs me today.");
  });

  it("leaves no row for a stopped question", async () => {
    await draw(transcript([card("c1", { ...question, answered: "answer", answeredText: "Pricing", stopped: true })]));
    expect(document.querySelector("[data-ask-card]")).toBeNull();
  });
});
