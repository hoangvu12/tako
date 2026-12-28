// @vitest-environment happy-dom
import { createElement } from "react";
import { describe, expect, it, vi } from "vite-plus/test";
import { mounted } from "@/testing/mounted";
import { BareTextArea } from "./BareField";
import { TextArea } from "./TextArea";

describe.each([["in a box", TextArea], ["without a box", BareTextArea]])("a text of several lines %s", (_look, Field) => {
  const field = async (submitsWith: "enter" | "mod+enter") => {
    const send = vi.fn();
    const page = await mounted(createElement(Field, { value: "Call Dana", onValueChange: () => undefined, onSubmit: send, submitsWith, "aria-label": "Answer" }));
    return { send, enter: (held: KeyboardEventInit) => page.type(page.find("textarea"), "Enter", held) };
  };

  it("sends an answer with any Enter but one with Shift or one that confirms a word", async () => {
    const { send, enter } = await field("enter");
    await enter({ shiftKey: true });
    await enter({ isComposing: true });
    expect(send).not.toHaveBeenCalled();
    for (const held of [{}, { ctrlKey: true }, { metaKey: true }, { altKey: true }]) await enter(held);
    expect(send.mock.calls).toEqual(Array(4).fill(["Call Dana"]));
  });

  it("saves a longer text with Ctrl or Command and Enter on every computer", async () => {
    const { send, enter } = await field("mod+enter");
    await enter({});
    await enter({ shiftKey: true });
    expect(send).not.toHaveBeenCalled();
    await enter({ ctrlKey: true });
    await enter({ metaKey: true });
    expect(send.mock.calls).toEqual([["Call Dana"], ["Call Dana"]]);
  });
});
