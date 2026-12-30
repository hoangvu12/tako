import { describe, expect, it } from "vite-plus/test";
import { aboutYouPrompt, type AboutYouFacts } from "./about-you.ts";

const base: AboutYouFacts = {
  name: "Tako", home: "mac", computer: null, browser: false, routines: false, apps: false,
  memory: { enabled: true, managedWrites: true },
};

describe("aboutYouPrompt", () => {
  it("names the bot, its home and its own memory", () => {
    const text = aboutYouPrompt(base);
    expect(text).toContain("you are Tako, a bot in the Tako app");
    expect(text).toContain("the person's Mac");
    expect(text).toContain("memory_update");
    expect(text).toContain("never from the underlying model vendor");
  });
  it("doesn't promise to remember what it has no way to save", () => {
    const text = aboutYouPrompt({ ...base, memory: { enabled: true, managedWrites: false } });
    expect(text).toContain("you can't change it in this conversation");
    expect(text).not.toMatch(/memory_update|file/);
  });
  it("claims only what it has", () => {
    const bare = aboutYouPrompt(base);
    expect(bare).not.toMatch(/browser|routines|Computer:/);
    expect(bare).toContain("No connected apps");
    const full = aboutYouPrompt({ ...base, home: "server", computer: "vps", browser: true, routines: true, apps: true, memory: { enabled: false, managedWrites: true } });
    expect(full).toContain("a server the person runs themselves");
    expect(full).toContain("Linux desktop on the person's VPS");
    expect(full).toContain("built-in browser");
    expect(full).toContain("routines");
    expect(full).toContain("memory is turned off");
  });
  it("stays compact", () => {
    const words = aboutYouPrompt({ ...base, computer: "local", browser: true, routines: true, apps: true }).split(/\s+/).length;
    expect(words).toBeLessThan(250);
  });
});
