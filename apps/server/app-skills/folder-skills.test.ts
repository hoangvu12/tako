import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { beforeEach, expect, it } from "vite-plus/test";

import { DATA_DIR } from "../config.ts";
import { botsWithSkills, skillInApp, skillMd } from "../testing/app-skills.ts";
import { APP_SKILLS_DIR } from "./files.ts";
import { appSkill, appSkills, appSkillText, forgetEarlierSkills, removeAppSkill } from "./list.ts";

const put = (botId: string, path: string, text: string) => {
  const file = join(DATA_DIR, "workspaces", botId, "skills", path);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, text);
};
const named = () => appSkills().map((skill) => skill.name);

beforeEach(() => {
  for (const place of [APP_SKILLS_DIR, join(DATA_DIR, "workspaces")]) rmSync(place, { recursive: true, force: true });
});

it("a skill put into a bot's folder joins the list once, off for every bot, with its scripts", () => {
  const { skills, newBot } = botsWithSkills(), bot = newBot({ name: "Scout" });
  put(bot.id, "blog/SKILL.md", skillMd("blog"));
  put(bot.id, "blog/scripts/post.py", "print(1)\n");
  skills.takeInFolderSkills();
  skills.takeInFolderSkills();
  expect(skills.everySkill(bot)).toMatchObject([{ name: "blog", enabled: false }]);
  expect(appSkillText("blog")!.files).toMatchObject([{ path: "scripts/post.py", content: "print(1)\n" }]);
});

it("the same folder in two bots is one skill, and another text under its name keeps the bot's name", () => {
  const { skills, newBot } = botsWithSkills(), scout = newBot({ name: "Scout" }), quill = newBot({ name: "Quill" }), rivet = newBot({ name: "Rivet" });
  for (const bot of [scout, quill]) put(bot.id, "blog/SKILL.md", skillMd("blog"));
  put(rivet.id, "blog/SKILL.md", skillMd("blog", "Another way."));
  skills.takeInFolderSkills();
  expect(named()).toEqual(["blog", "blog-quill"]);
  removeAppSkill(appSkill("blog-quill")!.id);
  skills.takeInFolderSkills();
  expect(named()).toEqual(["blog"]);
});

it("one removed from the app stays away while its folder is still there", () => {
  const { skills, newBot } = botsWithSkills(), bot = newBot();
  put(bot.id, "blog/SKILL.md", skillMd("blog"));
  skills.takeInFolderSkills();
  removeAppSkill(appSkill("blog")!.id);
  forgetEarlierSkills(Date.now() + 90 * 24 * 60 * 60_000);
  skills.takeInFolderSkills();
  expect(named()).toEqual([]);
});

it.skipIf(process.platform === "win32")("passes by what is no skill folder: no or broken SKILL.md, loose files, dot folders and links", () => {
  const { skills, newBot } = botsWithSkills(), bot = newBot();
  skillInApp("kept");
  put(bot.id, "empty/notes.md", "nothing");
  put(bot.id, "broken/SKILL.md", "no frontmatter");
  put(bot.id, ".hidden/SKILL.md", skillMd("hidden"));
  put(bot.id, "loose.md", skillMd("loose"));
  const outside = join(DATA_DIR, "outside", "linked");
  mkdirSync(outside, { recursive: true });
  writeFileSync(join(outside, "SKILL.md"), skillMd("linked"));
  symlinkSync(outside, join(DATA_DIR, "workspaces", bot.id, "skills", "linked"));
  skills.takeInFolderSkills();
  expect(named()).toEqual(["kept"]);
});
