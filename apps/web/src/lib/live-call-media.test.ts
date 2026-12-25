import { describe, expect, it } from "vite-plus/test";
import { liveCallShortcut } from "./live-call-media";

describe("the keys of a call", () => {
  it("reads ⌘⇧M and ⌘⇧H on a Mac and Ctrl+Shift+M/H elsewhere", () => {
    const key = (k: string, extra: Partial<KeyboardEvent> = {}) =>
      ({ key: k, metaKey: false, ctrlKey: false, shiftKey: true, altKey: false, isComposing: false, defaultPrevented: false, ...extra });
    expect(liveCallShortcut(key("M", { metaKey: true }), true)).toBe("mute");
    expect(liveCallShortcut(key("h", { metaKey: true }), true)).toBe("hangUp");
    expect(liveCallShortcut(key("M", { ctrlKey: true }), false)).toBe("mute");
    expect(liveCallShortcut(key("H", { ctrlKey: true }), false)).toBe("hangUp");
    expect(liveCallShortcut(key("M", { ctrlKey: true }), true)).toBeNull();
    expect(liveCallShortcut(key("M", { metaKey: true, shiftKey: false }), true)).toBeNull();
    expect(liveCallShortcut(key("M", { metaKey: true, altKey: true }), true)).toBeNull();
    expect(liveCallShortcut(key("M", { metaKey: true, isComposing: true }), true)).toBeNull();
    expect(liveCallShortcut(key("M", { metaKey: true, defaultPrevented: true }), true)).toBeNull();
    expect(liveCallShortcut(key("K", { metaKey: true }), true)).toBeNull();
  });
});
