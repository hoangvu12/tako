import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, it } from "vite-plus/test";

import { DATA_DIR } from "../config.ts";
import { botsWithSkills, skillInApp, switchedOn } from "../testing/app-skills.ts";
import { ensureTaskWorkspace } from "../workspace.ts";
import { APP_SKILLS_DIR, skillFolder } from "./files.ts";
import { appSkill } from "./list.ts";
import { linkTurnSkills } from "./links.ts";

const FAMILIES = [".claude/skills", ".agents/skills"];

beforeEach(() => rmSync(APP_SKILLS_DIR, { recursive: true, force: true }));

function thread(on: string[]) {
  for (const name of on) if (!appSkill(name)) skillInApp(name, { files: { "scripts/run.py": "print(1)\n" } });
  const { store, skills, newBot } = botsWithSkills(), bot = newBot({}, on);
  const folder = () => {
    const at = ensureTaskWorkspace(bot.id, "task");
    linkTurnSkills(at, switchedOn(skills, store.bot(bot.id)!));
    return at;
  };
  return { skills, bot, folder };
}

it("a thread's folder holds the bot's skills, scripts and all, where each AI tool looks, and lets go of one that is switched off", () => {
  const { skills, bot, folder } = thread(["pdf", "travel"]);
  const at = folder();
  for (const family of FAMILIES) {
    expect(readdirSync(join(at, family)).sort(), family).toEqual(["pdf", "travel"]);
    expect(realpathSync(join(at, family, "pdf"))).toBe(realpathSync(skillFolder(appSkill("pdf")!)));
    expect(readFileSync(join(at, family, "pdf", "scripts", "run.py"), "utf8")).toBe("print(1)\n");
  }
  skills.setBotSkillEnabled(bot, "pdf", false);
  folder();
  for (const family of FAMILIES) expect(readdirSync(join(at, family)), family).toEqual(["travel"]);
});

it.skipIf(process.platform === "win32")("never replaces or removes a folder, file or link of the same name that is not the app's", () => {
  const { skills, bot, folder } = thread(["pdf", "travel", "notes"]);
  const at = join(DATA_DIR, "task-workspaces", bot.id, "task"), family = join(at, FAMILIES[0]!), mine = join(DATA_DIR, "mine");
  mkdirSync(join(family, "pdf"), { recursive: true });
  mkdirSync(mine, { recursive: true });
  writeFileSync(join(family, "travel"), "a file");
  symlinkSync(mine, join(family, "notes"));
  folder();
  for (const name of ["pdf", "travel", "notes"]) skills.setBotSkillEnabled(bot, name, false);
  folder();
  expect(readdirSync(family).sort()).toEqual(["notes", "pdf", "travel"]);
  expect(realpathSync(join(family, "notes"))).toBe(realpathSync(mine));
  expect(readdirSync(join(at, FAMILIES[1]!))).toEqual([]);
});

it.skipIf(process.platform === "win32")("never writes through a skills folder that is itself a link", () => {
  const { bot, folder } = thread(["pdf"]);
  const at = join(DATA_DIR, "task-workspaces", bot.id, "task"), outside = join(DATA_DIR, "outside");
  mkdirSync(join(at, ".claude"), { recursive: true });
  mkdirSync(outside, { recursive: true });
  symlinkSync(outside, join(at, ".claude", "skills"));
  folder();
  expect(readdirSync(outside)).toEqual([]);
  expect(existsSync(join(at, ".agents", "skills", "pdf", "SKILL.md"))).toBe(true);
});
