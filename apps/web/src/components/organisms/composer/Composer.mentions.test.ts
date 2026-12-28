// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";
import type { Bot } from "@/state/store";
import { restoreComposerDraft } from "@/lib/drafts";

const fixture = vi.hoisted(() => ({ dispatch: vi.fn() }));
const ENGINE = "claude-3f0c2b1e-9d1a-4c55-8a51-0a3a6f1e2b7c";
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({
    state: { ...original.initialState, bots: [scout, analyst, chief], instances: [{
      instanceId: ENGINE, driverKind: "claudeAgent", displayName: "Claude", capabilities: { agentsMcp: true },
    }] },
    dispatch: fixture.dispatch,
  }) };
});
vi.mock("@/lib/use-owner-or-admin", () => ({ useOwnerOrAdmin: () => true }));

import { Composer } from "./Composer";

const scout: Bot = {
  id: "scout", threadId: "scout-thread", name: "Scout", title: "Support agent", description: "",
  color: "blue", notifications: false, unread: false, busy: false, messages: [],
  modelSelection: { instanceId: ENGINE, model: "fake" },
};
const analyst: Bot = { ...scout, id: "quill-analyst", threadId: "analyst-thread", name: "Quill", title: "Analyst", color: "teal" };
const chief: Bot = { ...scout, id: "quill-chief", threadId: "chief-thread", name: "Quill", title: "", color: "purple", chiefOfStaff: true };
const draft = `bot:${scout.id}:${scout.threadId}`;

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} disconnect() {} });
  vi.spyOn(HTMLElement.prototype, "scrollIntoView").mockImplementation(() => {});
  restoreComposerDraft(draft, { text: "", attachments: [] });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(() => {
  flushSync(() => root.unmount());
  container.remove();
  restoreComposerDraft(draft, { text: "", attachments: [] });
  vi.clearAllMocks();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const input = () => container.querySelector("textarea")!;
function type(draftId: string, text: string) {
  flushSync(() => restoreComposerDraft(draftId, { text, attachments: [] }));
  input().setSelectionRange(text.length, text.length);
  flushSync(() => input().dispatchEvent(new KeyboardEvent("keyup", { key: "a", bubbles: true })));
}
const options = () => [...container.querySelectorAll<HTMLElement>('[role="option"]')];
function pick(name: string, role: string) {
  const option = options().find((one) => one.textContent?.includes(name) && one.textContent.includes(role));
  if (!option) throw new Error(`no ${name}, ${role} in the @ list: ${options().map((one) => one.textContent).join(" | ")}`);
  flushSync(() => option.click());
}
function send() {
  flushSync(() => input().dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true })));
}
const sent = () => fixture.dispatch.mock.calls.map(([action]) => action).filter((action) => action.type === "send");

describe("a chat's @ list", () => {
  beforeEach(() => flushSync(() => root.render(createElement(Composer, { bot: scout }))));

  it("starts at the first row each time it opens or its search changes", () => {
    const marked = () => options().findIndex((one) => one.getAttribute("aria-selected") === "true");
    const down = () => flushSync(() => input().dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true, cancelable: true })));
    for (const between of ["", "@Qu"]) {
      type(draft, "@");
      down();
      expect(marked()).toBe(1);
      type(draft, between);
      type(draft, "@");
      expect(marked()).toBe(0);
    }
  });

  it("shows each Quill by its role, and sends the picked one's id", () => {
    type(draft, "@Qu");
    expect(options().map((one) => one.textContent)).toEqual([expect.stringContaining("Analyst"), expect.stringContaining("Chief of staff")]);
    pick("Quill", "Chief of staff");
    expect(input().value).toBe("@Quill ");
    send();
    expect(sent()).toEqual([expect.objectContaining({ type: "send", botId: scout.id, text: "@Quill", mentions: [chief.id] })]);
  });

  it("sends a typed name with no ids, and forgets a pick once its line is sent", () => {
    type(draft, "@Qu");
    pick("Quill", "Analyst");
    send();
    type(draft, "@Quill check the numbers");
    send();
    expect(sent().map((action) => action.mentions)).toEqual([[analyst.id], []]);
  });

  it("keeps the pick with words a failed send hands back", () => {
    type(draft, "@Qu");
    pick("Quill", "Chief of staff");
    send();
    flushSync(() => sent()[0]!.onError());
    expect(input().value).toBe("@Quill ");
    send();
    expect(sent().map((action) => action.mentions)).toEqual([[chief.id], [chief.id]]);
  });
});
