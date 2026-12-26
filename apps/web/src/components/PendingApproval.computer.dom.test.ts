// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, type Action, type Bot, type Message } from "@/state/store";
import type { ComputerAnswer } from "../../../../packages/shared/computer-use";
import { ApprovalCard } from "./ApprovalCard";
import { pendingApprovals, PendingApprovalActions, PendingApprovalPanel, spokenApprovalPrompt } from "./PendingApproval";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const question = (answer?: ComputerAnswer): Message => ({
  id: "m1", role: "bot", kind: "options", at: 1,
  card: {
    title: "Nova wants to use Workshop", subtitle: "It sees the screen and works in your apps and files.", options: ["Allow for this chat", "Deny"],
    requestId: "r1", requestType: "permission", tool: "use_your_computer",
    computer: { deviceId: "d1", name: "Workshop", ...(answer ? { answer } : {}) }, ...(answer ? { answered: answer === "deny" ? "deny" : "allow" } : {}),
  },
});

let root: Root;
let sent: Action[];
beforeEach(() => { setLocale("en"); sent = []; root = createRoot(document.body.appendChild(document.createElement("div"))); });
afterEach(() => { act(() => root.unmount()); document.body.replaceChildren(); setLocale("en"); });

const show = (element: ReturnType<typeof createElement>) => act(async () => root.render(createElement(BotEditorStore, {
  value: { state: initialState, dispatch: (action: Action) => { sent.push(action); }, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} }, children: element,
})));
const pending = () => pendingApprovals([question()])[0]!;
const showQuestion = () => show(createElement(PendingApprovalPanel, {
  pending: pending(), botName: "Nova", actions: createElement(PendingApprovalActions, { part: "primary", pending: pending(), threadId: "t1" }),
}));
const buttons = () => [...document.querySelectorAll("button")];

it.each([
  ["with nothing beside it", undefined, ["Deny", "Allow"]],
  ["beside an answer for every later change", "tako:settings", ["Always allow settings", "Deny", "Allow once"]],
])("says yes to a changed setting, which stays changed, %s", async (_what, allowKey, answers) => {
  const card = {
    title: "Change Use computer", subtitle: "Use computer: Off to All computers", options: ["Allow once", "Deny"], requestId: "r2", requestType: "permission" as const, tool: "tako_action", allowKey,
    settingsChange: { rows: [{ setting: "computer", from: "off", to: undefined }], byBotId: "nova" },
  };
  await show(createElement(PendingApprovalActions, { pending: pendingApprovals([{ ...question(), card }])[0]!, bot: { id: "nova", name: "Nova" } as Bot, threadId: "t1", part: "primary", onCancelTurn: () => {} }));
  expect(buttons().map((button) => button.textContent)).toEqual(answers);
});

describe("the question whether a bot may use one of the person's computers", () => {
  it("says what the bot gets, then offers no, always and this chat", async () => {
    await showQuestion();
    expect(document.body.textContent).toContain("Wants to use Workshop");
    expect(document.body.textContent).toContain("It sees the screen and works in your apps and files.");
    expect(buttons().map((button) => button.textContent)).toEqual(["Deny", "Always allow", "Allow for this chat"]);
    expect(spokenApprovalPrompt(pending(), "Nova")).toContain("Nova wants to use Workshop. It sees the screen and works in your apps and files.");
  });

  it.each([["Deny", { behavior: "deny" }], ["Always allow", { behavior: "allow", always: true }], ["Allow for this chat", { behavior: "allow" }]] as const)("answers %s", async (label, answer) => {
    await showQuestion();
    act(() => buttons().find((button) => button.textContent === label)!.click());
    expect(sent).toEqual([expect.objectContaining({ type: "decideRequest", threadId: "t1", requestId: "r1", ...answer })]);
    expect(Boolean((sent[0] as { always?: boolean }).always)).toBe("always" in answer);
  });

  it.each([
    ["always", "WorkshopAlways allowed · Nova uses this computer"], ["chat", "WorkshopAllowed for this chat · Nova uses this computer"], ["deny", "WorkshopDenied · Nova uses this computer"],
  ] as const)("shows what the person chose: %s", async (answer, line) => {
    await show(createElement(ApprovalCard, { message: question(answer), bot: { name: "Nova" } }));
    expect(document.body.textContent).toContain(line);
  });
});
