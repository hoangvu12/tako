import { describe, expect, it } from "vite-plus/test";

import { createProactivePrefs, isQuiet, parsePrefs, prefsBlock, renderPrefs, routineNewsHeld, withRule } from "./proactive-prefs.ts";

describe("What to tell me about", () => {
  it("reads and writes the three sections, hand edits included", () => {
    const prefs = parsePrefs("# notes\n## Tell me about\n- Big client emails\n## Never tell me about\n* crypto\n## Quiet hours\n- 22 to 7:30\n");
    expect(prefs).toEqual({ tell: ["Big client emails"], never: ["crypto"], quiet: { from: "22:00", to: "07:30" } });
    expect(parsePrefs(renderPrefs(prefs))).toEqual(prefs);
    expect(renderPrefs(prefs)).toContain("title: What to tell me about");
  });

  it("lets the newest word win between tell and never", () => {
    const never = withRule({ tell: ["Crypto"], never: [], quiet: null }, "never", "crypto")!;
    expect(never).toEqual({ tell: [], never: ["crypto"], quiet: null });
    expect(withRule(never, "tell", "Crypto")).toEqual({ tell: ["Crypto"], never: [], quiet: null });
    expect(withRule(never, "quiet", "whenever")).toBeNull();
  });

  it("knows quiet hours across midnight", () => {
    const quiet = { from: "21:30", to: "08:00" };
    expect(isQuiet(quiet, 22 * 60)).toBe(true);
    expect(isQuiet(quiet, 7 * 60)).toBe(true);
    expect(isQuiet(quiet, 12 * 60)).toBe(false);
  });

  it("tells a run what the person said, and nothing when they said nothing", () => {
    const prefs = { tell: [], never: ["crypto prices"], quiet: null };
    expect(prefsBlock({ tell: [], never: [], quiet: null })).toBe("");
    expect(prefsBlock(prefs)).toContain("Never: crypto prices");
  });

  it("saves a rule in the owner's file once, and nothing without an owner", () => {
    const files = new Map<string, string>();
    const writes: string[] = [];
    let owner: { id: string } | null = { id: "tako" };
    const store = createProactivePrefs({ owner: () => owner, read: (id) => files.get(id) ?? null, write: (id, _before, after, actor) => { files.set(id, after); writes.push(actor); } });
    expect(store.rule("never", "crypto")).toBe("saved");
    expect(store.rule("never", "Crypto")).toBe("known");
    expect(store.rule("quiet", "21:30 to 08:00", "person")).toBe("saved");
    expect(writes).toEqual(["bot", "person"]);
    expect(store.get()).toEqual({ tell: [], never: ["crypto"], quiet: { from: "21:30", to: "08:00" } });
    owner = null;
    expect(store.rule("tell", "x")).toBeNull();
    expect(store.block()).toBe("");
  });
});

describe("taking something out of What to tell me about", () => {
  function kept(text: string | null, owner = true) {
    const file = { text };
    const store = createProactivePrefs({ owner: () => (owner ? { id: "tako" } : null), read: () => file.text, write: (_id, _before, after) => { file.text = after; } });
    return { store, file };
  }
  const SAID = "## Tell me about\n- Emails from Dana\n- Flight changes\n## Never tell me about\n- Crypto\n## Quiet hours\n- 21:30 to 08:00\n";

  it("removes that line only, whatever its capitals, and leaves the file as it was for a line it doesn't have", () => {
    const { store, file } = kept(SAID);
    store.remove({ rule: "never", text: "Flight changes" });
    expect(file.text).toBe(SAID);
    const left = { tell: ["Flight changes"], never: ["Crypto"], quiet: { from: "21:30", to: "08:00" } };
    expect(store.remove({ rule: "tell", text: "emails from dana" })).toEqual(left);
    expect(store.get()).toEqual(left);
  });

  it("clears the quiet hours and keeps the lines", () => {
    const { store } = kept(SAID);
    store.remove({ rule: "quiet" });
    expect(store.get()).toEqual({ tell: ["Emails from Dana", "Flight changes"], never: ["Crypto"], quiet: null });
  });

  it("says so when no bot keeps the file", () => {
    expect(kept(SAID, false).store.remove({ rule: "quiet" })).toBeNull();
  });
});

describe("routine news in quiet hours", () => {
  const quiet = { from: "22:00", to: "07:00" };
  it("holds a plain report while quiet hours last, never a question or anything outside them", () => {
    expect(routineNewsHeld("done", quiet, 23 * 60)).toBe(true);
    expect(routineNewsHeld("done", quiet, 6 * 60 + 59)).toBe(true);
    expect(routineNewsHeld("question", quiet, 23 * 60)).toBe(false);
    expect(routineNewsHeld("routine-failed", quiet, 23 * 60)).toBe(false);
    expect(routineNewsHeld("done", quiet, 12 * 60)).toBe(false);
    expect(routineNewsHeld("done", null, 23 * 60 + 30)).toBe(true);
    expect(routineNewsHeld("done", null, 7 * 60)).toBe(false);
    expect(routineNewsHeld("done", { from: "01:00", to: "02:00" }, 23 * 60 + 30)).toBe(false);
  });
});
