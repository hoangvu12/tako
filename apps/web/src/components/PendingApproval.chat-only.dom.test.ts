// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, type Message } from "@/state/store";
import { pendingApprovals, PendingApprovalActions } from "./PendingApproval";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

it("offers a sign-in that may only chat no yes for good to a bot using a computer", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ kind: "session", id: "s1", scopes: ["client"] }));
  setLocale("en");
  const question: Message = {
    id: "m1", role: "bot", kind: "options", at: 1,
    card: {
      title: "Nova wants to use Workshop", subtitle: "It sees the screen and works in your apps and files.", options: ["Allow for this chat", "Deny"],
      requestId: "r1", requestType: "permission", tool: "use_your_computer", computer: { deviceId: "d1", name: "Workshop" },
    },
  };
  const root = createRoot(document.body.appendChild(document.createElement("div")));
  await act(async () => {
    root.render(createElement(BotEditorStore, {
      value: { state: initialState, dispatch: () => {}, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} },
      children: createElement(PendingApprovalActions, { part: "primary", pending: pendingApprovals([question])[0]!, threadId: "t1", onCancelTurn: () => {} }),
    }));
  });
  await vi.waitFor(() => expect([...document.querySelectorAll("button")].map((button) => button.textContent)).toEqual(["Deny", "Allow for this chat"]));
  act(() => root.unmount());
});
