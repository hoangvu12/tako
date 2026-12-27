import { describe, expect, it } from "vite-plus/test";
import { botMadeDefaults, newBotDefaultsSchema, resolveBotCreationDefaults } from "./new-bot-defaults.ts";
import { parseConfigPatch, parseStoredConfig } from "./config.ts";

describe("new-bot templates", () => {
  it("loads settings saved with a dropped hat as plain, keeping the rest", () => {
    const saved = { newBotDefaults: { profile: { color: "plum", look: "crown", approvalMode: "full" }, memory: {}, skills: [], routines: [] } };
    expect(parseStoredConfig(structuredClone(saved)).newBotDefaults?.profile).toEqual({ color: "plum", look: "plain", approvalMode: "full" });
    expect(resolveBotCreationDefaults(newBotDefaultsSchema.parse(saved.newBotDefaults), {}).profile).toMatchObject({ color: "plum", look: "plain" });
  });
  it("reads settings saved with the removed always-allowed tools and peer approval, keeping everything else in the file", () => {
    const saved = { threads: { maxConcurrentPerBot: 7 }, newBotDefaults: { profile: { color: "plum", approvalMode: "auto", alwaysAllow: ["Bash", "provider-tool:x"], approvePeerComms: true }, memory: {}, skills: [], routines: [] } };
    const read = parseStoredConfig(structuredClone(saved));
    expect(read.newBotDefaults?.profile).toEqual({ color: "plum", approvalMode: "auto" });
    expect(read.threads).toEqual(saved.threads);
  });
  it("takes off or one computer's id as a new bot's computers, refuses a place name, and reads one saved earlier as unset", () => {
    for (const computer of ["off", "7d8f2c4e-1b3a-4c5d-9e6f-0a1b2c3d4e5f", "0a1b2c3d4e5f"]) {
      expect(parseConfigPatch({ newBotDefaults: { profile: { computer } } }).newBotDefaults?.profile, computer).toEqual({ computer });
      expect(parseStoredConfig({ newBotDefaults: { profile: { computer } } }).newBotDefaults?.profile, computer).toEqual({ computer });
    }
    for (const computer of ["cloud", "vm", "local", "browser"]) {
      expect(newBotDefaultsSchema.safeParse({ profile: { computer } }).success, computer).toBe(false);
      expect(parseStoredConfig({ newBotDefaults: { profile: { computer, color: "plum" } } }).newBotDefaults?.profile, computer).toEqual({ color: "plum" });
    }
  });
  it.each([
    ["all", undefined, "off", "off"], ["all", undefined, undefined, undefined], ["none", "off", undefined, "off"], ["none", "off", "0a1b2c3d4e5f", "off"],
    ["one", "0a1b2c3d4e5f", undefined, "0a1b2c3d4e5f"], ["one", "0a1b2c3d4e5f", "ffffffffffff", "0a1b2c3d4e5f"], ["one", "0a1b2c3d4e5f", "off", "off"],
  ])("gives a bot made by one that may use %s (%s) the narrower of that and what new bots get (%s)", (_, maker, ofNewBots, made) => {
    expect(botMadeDefaults(newBotDefaultsSchema.parse({ profile: { computer: ofNewBots } }), maker).computer).toBe(made);
  });
  it("preserves restricted and empty tool defaults while allowing an explicit owner reset", () => {
    const defaults = newBotDefaultsSchema.parse({ profile: { toolScope: { allow: ["native:read", "native:read"] } } });
    expect(defaults.profile).toEqual({ toolScope: { allow: ["native:read"] } });
    expect(resolveBotCreationDefaults(defaults, {}).profile).toEqual({ toolScope: { allow: ["native:read"] } });
    expect(resolveBotCreationDefaults(defaults, { settings: { toolScope: { allow: [] } } }).profile).toEqual({ toolScope: { allow: [] } });
    expect(resolveBotCreationDefaults(defaults, { settings: { toolScope: null } }).profile).toEqual({ toolScope: null });
    expect(newBotDefaultsSchema.safeParse({ profile: { toolScope: { deny: ["mcp:*:read"] } } }).success).toBe(false);
  });
  it("stores Full as a plain preference, with no consent field, and creates new bots with it", () => {
    const defaults = newBotDefaultsSchema.parse({ profile: { name: "", approvalMode: "full" } });
    expect(defaults.profile).toEqual({ name: "", approvalMode: "full" });
    expect(resolveBotCreationDefaults(defaults, { name: "Ada" }).profile).toEqual({ name: "Ada", approvalMode: "full" });
    expect(resolveBotCreationDefaults(defaults, { settings: { approvalMode: "ask" } }).profile).toEqual({ approvalMode: "ask" });
    for (const field of ["id", "threadId", "approvalGrant", "acknowledgePeerScope", "busy"]) {
      expect(newBotDefaultsSchema.safeParse({ profile: { [field]: true } }).success, field).toBe(false);
    }
  });

  it("takes the helper-model switch in the request that creates a bot, as a boolean and nothing else", () => {
    expect(resolveBotCreationDefaults(undefined, { settings: { helperModel: false } }).profile).toEqual({ helperModel: false });
    // beside a tool selection, as the sidebar's Duplicate sends them
    expect(resolveBotCreationDefaults(undefined, { settings: { toolScope: { allow: [] }, helperModel: false } }).profile).toEqual({ toolScope: { allow: [] }, helperModel: false });
    for (const wrong of ["false", 0, null]) {
      expect(() => resolveBotCreationDefaults(undefined, { settings: { helperModel: wrong } }), JSON.stringify(wrong)).toThrow();
    }
  });

  it("accepts bounded settings and rejects coercion and invalid model combinations", () => {
    expect(parseConfigPatch({ newBotDefaults: { profile: { notifications: false, computer: "off", mcpServers: [] } } })
      .newBotDefaults?.profile).toEqual({ notifications: false, computer: "off", mcpServers: [] });
    for (const profile of [
      { notifications: "false" }, { name: "one\ntwo" }, { cloudBackend: "made-up" },
      { modelSelection: { instanceId: "codex", model: "model", effort: "low", variant: "fast" } },
      { soul: "\u00e9".repeat(12_001) }, { avatarUrl: "https://external.test/avatar.png" },
    ]) expect(newBotDefaultsSchema.safeParse({ profile }).success).toBe(false);
  });

  it("never permits memory paths to escape the new bot's memory folder", () => {
    const accepted = { "MEMORY.md": "Index", "memory/preferences.md": "Keep replies short" };
    expect(newBotDefaultsSchema.parse({ memory: accepted }).memory).toEqual(accepted);
    for (const path of ["../config.json", "memory/../../config.json", "C:\\secret.md", "memory/x/y.md", "SOUL.md"]) {
      expect(newBotDefaultsSchema.safeParse({ memory: { [path]: "text" } }).success, path).toBe(false);
    }
  });

  it("rejects malformed routines before saving a reusable template", () => {
    const routine = { name: "Check", prompt: "Review status", schedule: { type: "daily", time: "09:00", weekdays: [1, 2, 3] }, enabled: false };
    expect(newBotDefaultsSchema.parse({ routines: [routine] }).routines).toEqual([routine]);
    for (const change of [
      { botId: "some-existing-bot" }, { prompt: "" }, { schedule: { type: "daily", time: "25:99", weekdays: [1] } },
      { schedule: { type: "cron", expression: "not cron", timeZone: "UTC" } },
      { schedule: { type: "interval", everyMinutes: 30, anchorAt: 1, window: { start: "09:00", end: "09:10" } } },
    ]) expect(newBotDefaultsSchema.safeParse({ routines: [{ ...routine, ...change }] }).success).toBe(false);
  });

  it("bounds the complete template, including multiple individually valid files", () => {
    const memory = Object.fromEntries(Array.from({ length: 10 }, (_, index) => [`memory/file${index}.md`, "x".repeat(262_144)]));
    expect(newBotDefaultsSchema.safeParse({ memory }).success).toBe(false);
  });
});
