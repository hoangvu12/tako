// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeAll, describe, expect, it, vi } from "vite-plus/test";

import { setLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, type Bot, type InstanceInfo } from "@/state/store";
import { BackupsModal } from "./BackupsModal";

const ai = (instanceId: string, driverKind: string, displayName: string, model: string) => ({
  instanceId, driverKind, displayName, snapshot: { state: "available", authenticated: true },
  models: { default: model, options: [{ id: model, label: model }] },
}) as unknown as InstanceInfo;
const instances = [ai("claude", "claudeAgent", "Claude", "claude-opus-5-5"), ai("codex", "codexAgent", "Codex", "gpt-6"), ai("grok", "grokAgent", "Grok", "grok-5")];
const bot = { id: "scout", threadId: "thread-scout", name: "Scout", messages: [], modelSelection: { instanceId: "claude", model: "claude-opus-5-5" } } as unknown as Bot;

let root: Root | undefined;
const patch = vi.fn();
beforeAll(() => setLocale("en"));
afterEach(() => { flushSync(() => root?.unmount()); document.body.innerHTML = ""; patch.mockReset(); });

function show(fallback?: Bot["fallback"]) {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  const value = { state: { ...initialState, instances }, dispatch: vi.fn(), flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  flushSync(() => root!.render(createElement(BotEditorStore, { value, children: createElement(BackupsModal, { bot: { ...bot, fallback }, derived: { patch } as never, onClose: () => {} }) })));
}
const listed = () => [...document.querySelectorAll("li")].map((row) => row.textContent);
const press = (name: string) => flushSync(() => [...document.querySelectorAll<HTMLButtonElement>("button")]
  .find((button) => button.textContent === name || button.getAttribute("aria-label") === name)!.click());

describe("a bot's backup AIs", () => {
  it("lists the AIs an untouched bot falls back on, and moving one saves that order as its own", () => {
    show();
    expect(listed()).toHaveLength(2);
    const [first, second] = [...document.querySelectorAll("li")].map((row) => row.getAttribute("data-backup"));
    expect(document.body.textContent).not.toContain("Use automatic backups");
    press(`Try ${first === "codex" ? "gpt-6" : "grok-5"} later`);
    expect(patch.mock.calls[0]![0].fallback.map((entry: { instanceId: string }) => entry.instanceId)).toEqual([second, first]);
  });

  it("says an emptied list has no backups, and goes back to automatic", () => {
    show([]);
    expect(listed()).toEqual([]);
    expect(document.body.textContent).toContain("No backups");
    press("Use automatic backups");
    expect(patch).toHaveBeenCalledWith({ fallback: null });
  });
});
