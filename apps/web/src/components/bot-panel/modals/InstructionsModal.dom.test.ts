// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";
import type { Bot } from "@/state/store";
import type { useBotSettingsDerived } from "../../bot-settings/useBotSettingsDerived";
import { clearInstructionDrafts, InstructionsModal } from "./InstructionsModal";

let root: Root | null = null;
afterEach(() => {
  flushSync(() => root?.unmount());
  root = null;
  document.body.innerHTML = "";
  clearInstructionDrafts();
});

function mount(bot: Partial<Bot>) {
  const patch = vi.fn();
  const host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  const derived = { patch } as unknown as ReturnType<typeof useBotSettingsDerived>;
  flushSync(() => root!.render(createElement(InstructionsModal, { bot: { id: "scout", name: "Scout", soul: "Be brief.", ...bot } as Bot, derived })));
  return { patch };
}

const sheet = () => document.querySelector<HTMLElement>('[data-panel-modal="instructions"]')!;
const field = () => sheet().querySelector("textarea")!;
const save = () => sheet().querySelector<HTMLButtonElement>('[data-modal-action="save"]')!;
const type = (value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!;
  flushSync(() => {
    setter.call(field(), value);
    field().dispatchEvent(new Event("input", { bubbles: true }));
  });
};

describe("the Instructions dialog", () => {
  it("saves only a changed draft", () => {
    const { patch } = mount({});
    expect(save().disabled).toBe(true);
    type("Be brief. Use lists.");
    expect(save().disabled).toBe(false);
    flushSync(() => save().click());
    expect(patch).toHaveBeenCalledWith({ soul: "Be brief. Use lists." });
  });

  it("shows the size only once it is too long to save", () => {
    mount({});
    type("x".repeat(20_000));
    expect(sheet().querySelector("[data-instructions-count]")).toBeNull();
    type("x".repeat(24_001));
    expect(sheet().querySelector("[data-instructions-count]")!.textContent).toBe("Too long to save. 24,001 / 24,000");
    expect(save().disabled).toBe(true);
  });

  it("leaves the instructions as they were when the pane goes without Save", () => {
    const { patch } = mount({});
    type("something else");
    flushSync(() => root!.unmount());
    expect(patch).not.toHaveBeenCalled();
    root = null;
  });

  it("keeps an unsaved draft for the session when it closes, and drops it once saved", () => {
    mount({});
    type("Be brief. Use tables.");
    flushSync(() => root!.unmount());
    const { patch } = mount({});
    expect(field().value).toBe("Be brief. Use tables.");
    expect(save().disabled).toBe(false);
    flushSync(() => save().click());
    expect(patch).toHaveBeenCalledWith({ soul: "Be brief. Use tables." });
    flushSync(() => root!.unmount());
    mount({ soul: "Be brief. Use tables." });
    expect(save().disabled).toBe(true);
  });
});
