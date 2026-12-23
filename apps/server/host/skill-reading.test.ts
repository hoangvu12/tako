import { describe, expect, it } from "vite-plus/test";

import { skillCommandTurnText } from "../../../packages/shared/skill-command.ts";
import { agentsServerEnv } from "../agents-turn.ts";
import { availableTools } from "../drivers/agents-catalog.ts";
import { catalogProfileFromEnv } from "../drivers/agents-catalog-profile.ts";
import { loadBundledSkills } from "../skill-library.ts";
import { botsWithSkills, skillInApp } from "../testing/app-skills.ts";

const API = { instanceId: "api", driverKind: "openai-compat" };

describe("skills for engines with no file tools", () => {
  it("lists skills without paths and tells the bot to load them with read_skill", () => {
    skillInApp("weekly-report");
    const { skills, newBot } = botsWithSkills();
    const bot = newBot({}, ["weekly-report"]);
    const index = skills.skillsIndex(bot, undefined, API);
    expect(index).toContain("- weekly-report: Does weekly-report.\n");
    expect(index).not.toContain("SKILL.md");
    expect(index).toContain("you must load it with read_skill (its name) first");
    expect(skills.skillsIndex(bot, undefined, { instanceId: "claude", driverKind: "claudeAgent" })).toMatch(/weekly-report[\\/]+SKILL\.md/);
  });

  it("read_skill returns a skill and its files, one file on request, a skill that is off as off, and nothing it may not read", async () => {
    skillInApp("sales-report", { files: { "references/format.md": "Use a table." } });
    skillInApp("off-skill");
    const { skills: reading, newBot } = botsWithSkills();
    const bot = newBot({}, ["sales-report"]);
    const full = await reading.readSkillTool(bot, bot.threadId, { name: "sales-report" });
    expect(full.text).toContain("Steps for sales-report.");
    expect(full.text).toContain("Other files in this skill (read one with read_skill and file): references/format.md");
    expect(full.text).not.toContain("off for you");
    expect(await reading.readSkillTool(bot, bot.threadId, { name: "sales-report", file: "references/format.md" })).toEqual({ text: "Use a table." });
    expect(await reading.readSkillTool(bot, bot.threadId, { name: "sales-report", file: "../../config.json" })).toEqual(expect.objectContaining({ isError: true }));
    const off = await reading.readSkillTool(bot, bot.threadId, { name: "off-skill" });
    expect(off.text).toContain("Steps for off-skill.");
    expect(off.text).toContain("This skill is off for you");
    expect(await reading.readSkillTool(bot, bot.threadId, { name: "../sales-report" })).toEqual(expect.objectContaining({ isError: true }));
  });

  it("/name tells the engine to load the skill with read_skill", () => {
    const text = skillCommandTurnText("/weekly-report for week 3", new Map([["weekly-report", "/x/SKILL.md"]]), "", true, true);
    expect(text).toContain('Load "weekly-report" with read_skill and follow it for this turn.');
    expect(text).not.toContain("/x/SKILL.md");
  });

  it("mounts read_skill for every engine, with file tools or without", () => {
    const conversation = (engine: string) => ({ bot: { id: "b", memoryEnabled: true }, host: { skillAuthoring: true, voiceNotes: false, x: false, research: false }, threadId: "t", room: false, engine });
    const tools = (engine: string) => availableTools(catalogProfileFromEnv(agentsServerEnv(conversation(engine) as never, { generation: "g", depth: 0, skillAuthoring: true }, () => "token", "http://127.0.0.1:1"))).map((tool) => tool.name);
    expect(tools("openai-compat")).toContain("read_skill");
    expect(tools("claudeAgent")).toContain("read_skill");
  });
});

it("read_skill reads a skill that ships with dusk bot by its name, and finds it by a query", async () => {
  const bundled = loadBundledSkills(new URL("../../../skills", import.meta.url).pathname);
  const { skills: reading, newBot } = botsWithSkills({ bundled: () => bundled });
  const bot = newBot();
  const read = await reading.readSkillTool(bot, bot.threadId, { name: "automations" });
  expect(read.isError).toBeUndefined();
  expect(read.text).toContain("name: automations");
  expect(read.text).not.toContain("off for you");
  expect((await reading.readSkillTool(bot, bot.threadId, { query: "series of runs nag watch calendar" })).text).toContain("- automations (on)");
  expect((await botsWithSkills().skills.readSkillTool(bot, bot.threadId, { name: "automations" })).isError).toBe(true);
});
