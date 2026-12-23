import { createHash, randomUUID } from "node:crypto";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { DATA_DIR, type AppConfig } from "./config.ts";
import { createSkillsLibraryHost } from "./host/skills-library.ts";
import { IMPORTED_SKILLS_DIR, storeImportedSkills } from "./imported-skills.ts";
import { startFocused } from "./skill-choices.ts";
import { installLibrarySkill } from "./skill-library.ts";
import { installSkill, resolveBotSkills } from "./skills.ts";
import type { BotRecord, Store } from "./store.ts";
import { setThreadSkills } from "./thread-picks.ts";

const HOME = homedir();
const CLAUDE_SKILLS = join(HOME, ".claude", "skills");
const CLAUDE = { instanceId: "claude", driverKind: "claudeAgent" };

afterEach(() => {
  rmSync(IMPORTED_SKILLS_DIR, { recursive: true, force: true });
  rmSync(join(DATA_DIR, "skill-state", "imported-skills.json"), { force: true });
  rmSync(join(HOME, ".claude"), { recursive: true, force: true });
});

const skillMd = (name: string, description: string) => `---\nname: ${name}\ndescription: ${description}\n---\n\nSteps for ${name}.\n`;
const newBot = () => ({ id: `bot-${randomUUID().slice(0, 8)}`, name: "Sales", threadId: "main", modelSelection: { instanceId: "claude", model: "m" } }) as unknown as BotRecord;

function claudeCodeSkill(name: string, description: string): void {
  mkdirSync(join(CLAUDE_SKILLS, name), { recursive: true });
  writeFileSync(join(CLAUDE_SKILLS, name, "SKILL.md"), skillMd(name, description));
}

function skillOnlyThePersonCanCall(name: string, description: string): string {
  const file = join(CLAUDE_SKILLS, name, "SKILL.md");
  mkdirSync(join(CLAUDE_SKILLS, name), { recursive: true });
  writeFileSync(file, skillMd(name, description).replace("\n---\n\n", "\ndisable-model-invocation: true\n---\n\n"));
  return file;
}

function broughtIn(name: string, description: string, warnings: string[] = []): void {
  const text = skillMd(name, description);
  const root = join(HOME, ".codex", "skills");
  storeImportedSkills([{
    name, skillMd: text, files: [],
    entry: { description, source: "codex", root, origin: join(root, name), label: `~/.codex/skills/${name}`, sha256: createHash("sha256").update(text).digest("hex"), warnings },
  }]);
}

function host(driverKind = "claudeAgent") {
  return createSkillsLibraryHost({
    store: { bot: () => undefined, bots: [], messagesFor: () => [], taskByThread: () => undefined, patchBot: () => {} } as unknown as Store,
    cfg: {} as AppConfig,
    claudeUserSkills: () => true,
    appendSkillRequestCard: () => ({ requestId: "", summary: "" }),
    instanceOf: (instanceId) => ({ instanceId, driverKind }),
  });
}

describe("the skills a bot can find", () => {
  it("finds a skill that is off for it by what the job needs and reads it, while the skill stays off", async () => {
    claudeCodeSkill("git-commit", "Writes commit messages and pushes branches the way this person does.");
    claudeCodeSkill("weekly-report", "Writes the weekly sales report.");
    const bot = newBot();
    startFocused(bot.id);
    const skills = host();
    expect(skills.nativeSkillsOff(bot, "main", CLAUDE)).toEqual(["git-commit", "weekly-report"]);
    const found = await skills.readSkillTool(bot, "main", { query: "commit and push a branch" });
    expect(found.isError).toBeUndefined();
    expect(found.text.split("\n")[1]).toBe("- git-commit (off): Writes commit messages and pushes branches the way this person does.");
    const read = await skills.readSkillTool(bot, "main", { name: "git-commit" });
    expect(read.text).toContain("Steps for git-commit.");
    expect(read.text).toContain("This skill is off for you");
    expect(skills.nativeSkillsOff(bot, "main", CLAUDE)).toContain("git-commit");
  });

  it("finds the person's Claude Code skills from a bot on another engine too", async () => {
    claudeCodeSkill("git-commit", "Writes commit messages.");
    const read = await host("codex").readSkillTool(newBot(), "main", { name: "git-commit" });
    expect(read.text).toContain("Steps for git-commit.");
  });

  it("keeps a skill the scan flagged out of reach until the person approves it", async () => {
    broughtIn("pdf-tools", "Fills PDF forms.", ["it asks to send files to an outside address"]);
    broughtIn("csv-tools", "Cleans CSV files.");
    const bot = newBot();
    const skills = host();
    expect((await skills.readSkillTool(bot, "main", { query: "pdf forms csv files" })).text).not.toContain("pdf-tools");
    expect((await skills.readSkillTool(bot, "main", { name: "pdf-tools" })).isError).toBe(true);
    expect((await skills.readSkillTool(bot, "main", { name: "csv-tools" })).text).toContain("Steps for csv-tools.");
    expect(skills.notInPool(bot, "main", ["csv-tools", "pdf-tools", "nothing-here"])).toEqual(["pdf-tools", "nothing-here"]);
  });
});

describe("a bot that started focused", () => {
  it("lists only the Claude Code skills switched on for it", () => {
    claudeCodeSkill("git-commit", "Writes commit messages.");
    claudeCodeSkill("weekly-report", "Writes the weekly sales report.");
    const bot = newBot();
    startFocused(bot.id);
    const skills = host();
    expect(skills.setBotSkillEnabled(bot, "weekly-report", true)).toMatchObject({ name: "weekly-report", enabled: true });
    expect(skills.nativeSkillsOff(bot, "main", CLAUDE)).toEqual(["git-commit"]);
    expect(skills.listBotSkills(bot).map((skill) => [skill.name, skill.enabled])).toEqual([["git-commit", false], ["weekly-report", true]]);
  });

  it("has this computer's skills off until one is switched on, while a bot from before keeps them", () => {
    broughtIn("csv-tools", "Cleans CSV files.");
    const before = newBot();
    const focused = newBot();
    startFocused(focused.id);
    const skills = host();
    expect(skills.skillsIndex(before, "main", CLAUDE)).toContain("- csv-tools:");
    expect(skills.skillsIndex(focused, "main", CLAUDE)).not.toContain("csv-tools");
    skills.setBotSkillEnabled(focused, "csv-tools", true);
    expect(skills.skillsIndex(focused, "main", CLAUDE)).toContain("- csv-tools:");
  });

  it("is told where a skill Claude Code hides from it is once the person switches it on, and not before or after", () => {
    const file = skillOnlyThePersonCanCall("illustrated-page", "Writes a guide as one illustrated page.");
    claudeCodeSkill("weekly-report", "Writes the weekly sales report.");
    const before = newBot();
    const focused = newBot();
    startFocused(focused.id);
    const skills = host();
    expect(skills.skillsIndex(focused, "main", CLAUDE)).not.toContain("illustrated-page");
    skills.setBotSkillEnabled(focused, "illustrated-page", true);
    skills.setBotSkillEnabled(focused, "weekly-report", true);
    const told = skills.skillsIndex(focused, "main", CLAUDE);
    expect(told).toContain(`- illustrated-page: Writes a guide as one illustrated page. Read ${JSON.stringify(file)}.`);
    expect(told).not.toContain("weekly-report");
    expect(skills.skillsIndex(before, "main", CLAUDE)).not.toContain("illustrated-page");
    skills.setBotSkillEnabled(focused, "illustrated-page", false);
    expect(skills.skillsIndex(focused, "main", CLAUDE)).not.toContain("illustrated-page");
  });

  it("keeps on a library skill given to it by name", () => {
    const bot = newBot();
    startFocused(bot.id);
    installLibrarySkill({ name: "house-style", instructions: skillMd("house-style", "Writes in the house style."), source: "test", reviewState: "approved" });
    expect(resolveBotSkills(bot.id, ["house-style"]).find((skill) => skill.name === "house-style")?.enabled).toBe(true);
  });
});

describe("a thread opened with named skills", () => {
  it("has them, and its parent conversation still does not", async () => {
    claudeCodeSkill("git-commit", "Writes commit messages.");
    const bot = newBot();
    startFocused(bot.id);
    installSkill(bot.id, "test", [{ path: "SKILL.md", content: skillMd("run-tests", "Runs the test suite the way this person does.") }]);
    setThreadSkills(bot.id, "coding", ["run-tests", "git-commit"]);
    const skills = host();
    const thread = skills.skillsIndex(bot, "coding", CLAUDE);
    expect(thread).toContain("Skills for this thread:\n- run-tests: Runs the test suite the way this person does.\n");
    expect(skills.nativeSkillsOff(bot, "coding", CLAUDE)).not.toContain("git-commit");
    expect(skills.skillsIndex(bot, "main", CLAUDE)).not.toContain("run-tests");
    expect(skills.nativeSkillsOff(bot, "main", CLAUDE)).toContain("git-commit");
  });
});
