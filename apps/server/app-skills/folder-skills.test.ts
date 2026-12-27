import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { expect, it } from "vite-plus/test";

import { DATA_DIR } from "../config.ts";
import { botsWithSkills, skillMd } from "../testing/app-skills.ts";
import { forgetEarlierSkills, ownSkills, ownSkillText, removeOwnSkill } from "./own-skills.ts";

const { skills, newBot } = botsWithSkills();
const put = (botId: string, path: string, text: string) => {
  const file = join(DATA_DIR, "workspaces", botId, "skills", path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};
const named = (bot: { id: string }) => ownSkills(bot.id).map((skill) => skill.name);

it("a skill put into a bot's folder joins that bot's own once, off, with its scripts", () => {
  const scout = newBot(), quill = newBot();
  put(scout.id, "blog/SKILL.md", skillMd("blog"));
  put(scout.id, "blog/scripts/post.py", "print(1)\n");
  skills.takeInFolderSkills(scout);
  put(scout.id, "blog/SKILL.md", skillMd("blog", "Changed in its folder since."));
  skills.takeInFolderSkills(scout);
  expect(skills.everySkill(scout)).toMatchObject([{ name: "blog", enabled: false }]);
  expect(ownSkillText(scout.id, "blog")!.files).toMatchObject([{ path: "scripts/post.py", content: "print(1)\n" }]);
  expect(skills.everySkill(quill)).toEqual([]);
});

it("one that was removed stays away while its folder is still there", () => {
  const bot = newBot();
  put(bot.id, "blog/SKILL.md", skillMd("blog"));
  skills.takeInFolderSkills(bot);
  removeOwnSkill(bot.id, "blog");
  forgetEarlierSkills(Date.now() + 90 * 24 * 60 * 60_000);
  skills.takeInFolderSkills(bot);
  expect(named(bot)).toEqual([]);
});

it.skipIf(process.platform === "win32")("passes by what is no skill folder: no or broken SKILL.md, loose files, dot folders and links", () => {
  const bot = newBot({}, ["kept"]);
  put(bot.id, "empty/notes.md", "nothing");
  put(bot.id, "broken/SKILL.md", "no frontmatter");
  put(bot.id, ".hidden/SKILL.md", skillMd("hidden"));
  put(bot.id, "loose.md", skillMd("loose"));
  const outside = join(DATA_DIR, "outside", "linked");
  rmSync(outside, { recursive: true, force: true });
  mkdirSync(outside, { recursive: true });
  writeFileSync(join(outside, "SKILL.md"), skillMd("linked"));
  symlinkSync(outside, join(DATA_DIR, "workspaces", bot.id, "skills", "linked"));
  skills.takeInFolderSkills(bot);
  expect(named(bot)).toEqual(["kept"]);
});
