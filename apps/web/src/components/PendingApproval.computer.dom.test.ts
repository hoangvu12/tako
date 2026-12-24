// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, type Action, type Message } from "@/state/store";
import type { ComputerAnswer } from "../../../../packages/shared/computer-use";
import { ApprovalCard } from "./ApprovalCard";
import { pendingApprovals, PendingApprovalActions, PendingApprovalPanel, spokenApprovalPrompt } from "./PendingApproval";

const signedIn = vi.hoisted(() => ({ asAdmin: true as boolean | null }));
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => signedIn.asAdmin }));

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
beforeEach(() => { setLocale("en"); signedIn.asAdmin = true; sent = []; root = createRoot(document.body.appendChild(document.createElement("div"))); });
afterEach(() => { act(() => root.unmount()); document.body.replaceChildren(); setLocale("en"); });

const show = (element: ReturnType<typeof createElement>) => act(async () => root.render(createElement(BotEditorStore, {
  value: { state: initialState, dispatch: (action: Action) => { sent.push(action); }, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} }, children: element,
})));
const pending = () => pendingApprovals([question()])[0]!;
const showQuestion = () => show(createElement(PendingApprovalPanel, {
  pending: pending(), botName: "Nova", actions: createElement(PendingApprovalActions, { part: "primary", pending: pending(), threadId: "t1", onCancelTurn: () => {} }),
}));
const buttons = () => [...document.querySelectorAll("button")];

describe("the question whether a bot may use one of the person's computers", () => {
  it("says what the bot gets, then offers no, always and this chat", async () => {
    await showQuestion();
    expect(document.body.textContent).toContain("Wants to use Workshop");
    expect(document.body.textContent).toContain("It sees the screen and works in your apps and files.");
    expect(buttons().map((button) => button.textContent)).toEqual(["Deny", "Always allow", "Allow for this chat"]);
    expect(spokenApprovalPrompt(pending(), "Nova")).toContain("Nova wants to use Workshop. It sees the screen and works in your apps and files.");
  });

  it("offers a yes for good only where the sign-in may give it", async () => {
    signedIn.asAdmin = false;
    await showQuestion();
    expect(buttons().map((button) => button.textContent)).toEqual(["Deny", "Allow for this chat"]);
  });

  it.each([["Deny", { behavior: "deny" }], ["Always allow", { behavior: "allow", always: true }], ["Allow for this chat", { behavior: "allow" }]] as const)("answers %s", async (label, answer) => {
    await showQuestion();
    act(() => buttons().find((button) => button.textContent === label)!.click());
    expect(sent).toEqual([expect.objectContaining({ type: "decideRequest", threadId: "t1", requestId: "r1", ...answer })]);
    expect(Boolean((sent[0] as { always?: boolean }).always)).toBe("always" in answer);
  });

  it.each([
    ["always", "Nova may always use Workshop"], ["chat", "Nova may use Workshop in this chat"], ["deny", "You said no to Nova using Workshop"],
  ] as const)("shows what the person chose: %s", async (answer, line) => {
    await show(createElement(ApprovalCard, { message: question(answer), bot: { name: "Nova" } }));
    expect(document.body.textContent).toContain(line);
  });
});
