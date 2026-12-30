// @vitest-environment happy-dom
import { act, createElement, type ComponentProps } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, type Action, type Bot, type Message } from "@/state/store";
import type { ComputerAnswer } from "../../../../../../packages/shared/computer-use";
import { ApprovalCard } from "./ApprovalCard";
import { ApprovalDock } from "./ApprovalPager";
import { pendingApprovals, PendingApprovalActions, PendingApprovalPanel } from "./PendingApproval";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const question = (answer?: ComputerAnswer): Message => ({
  id: "m1", role: "bot", kind: "options", at: 1,
  card: {
    title: "Nova wants to use Workshop", subtitle: "It can run commands, open files and use the screen there.", options: ["Allow for this chat", "Deny"],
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
  pending: pending(), botName: "Nova", actions: createElement(PendingApprovalActions, { pending: pending(), threadId: "t1" }),
}));
const buttons = () => [...document.querySelectorAll("button")];

it("says yes to a changed setting, which stays changed", async () => {
  const card = {
    title: "Change Voice replies", subtitle: "Voice replies: Off to On", options: ["Allow once", "Deny"], requestId: "r2", requestType: "permission" as const, tool: "tako_action",
    settingsChange: { rows: [{ setting: "speakReplies", from: false, to: true }], byBotId: "nova" },
  };
  await show(createElement(PendingApprovalActions, { pending: pendingApprovals([{ ...question(), card }])[0]!, bot: { id: "nova", name: "Nova" } as Bot, threadId: "t1" }));
  expect(buttons().map((button) => button.textContent)).toEqual(["Deny", "Allow"]);
});

describe("the question whether a bot may use one of the person's computers", () => {
  it("says what the bot gets, then offers no, always and this chat", async () => {
    await showQuestion();
    expect(document.body.textContent).toContain("Wants to use Workshop");
    expect(document.body.textContent).toContain("It can run commands, open files and use the screen there.");
    expect(buttons().map((button) => button.textContent)).toEqual(["Deny", "Always allow", "Allow for this chat"]);
  });

  it.each([["Deny", { behavior: "deny" }], ["Always allow", { behavior: "allow", always: true }], ["Allow for this chat", { behavior: "allow" }]] as const)("answers %s", async (label, answer) => {
    await showQuestion();
    act(() => buttons().find((button) => button.textContent === label)!.click());
    expect(sent).toEqual([expect.objectContaining({ type: "decideRequest", threadId: "t1", requestId: "r1", ...answer })]);
    expect(Boolean((sent[0] as { always?: boolean }).always)).toBe("always" in answer);
  });

  it.each([
    ["always", "WorkshopAlways allowed · Nova uses this computer"], ["chat", "WorkshopAllowed for this chat · Nova uses this computer"], ["deny", "WorkshopDenied · Nova asked to use this computer"],
  ] as const)("shows what the person chose: %s", async (answer, line) => {
    await show(createElement(ApprovalCard, { message: question(answer), bot: { name: "Nova" } }));
    expect(document.body.textContent).toContain(line);
  });
});

it("has a details arrow only where something is behind it", async () => {
  const dock = (card: Message["card"]) => {
    const shown = pendingApprovals([{ ...question(), card }])[0]!;
    return createElement(ApprovalDock, { approval: { shown, running: false, arrowSpace: undefined, allowAll: undefined, pager: undefined } as unknown as ComponentProps<typeof ApprovalDock>["approval"], threadId: "t1", bot: { id: "nova", name: "Nova" } as Bot, onCancelTurn: () => {} });
  };
  const arrow = () => document.querySelector<HTMLButtonElement>("button[aria-label=Details]");
  await show(dock({ title: "Add the Weather tool server", subtitle: "https://weather.example/mcp", options: ["Add", "Cancel"], requestId: "r3", tool: "propose_mcp", mcpRequest: {} } as unknown as Message["card"]));
  expect(document.body.textContent).toContain("https://weather.example/mcp");
  expect(arrow()).toBeNull();
  await show(dock({ title: "Approval needed", subtitle: "Use the tool", options: ["Allow", "Deny"], requestId: "r4", tool: "other_tool", computer: { deviceId: "d1", name: "Workshop" } }));
  await act(async () => arrow()!.click());
  expect(buttons().map((button) => button.textContent)).toContain("Cancel turn");
});
