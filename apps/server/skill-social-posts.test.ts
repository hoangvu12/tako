import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { loadBundledSkills } from "./skill-library.ts";
import { botsWithSkills } from "./testing/app-skills.ts";

describe("social-posts skill guide", () => {
  const bundled = loadBundledSkills(join(import.meta.dirname, "..", "..", "skills"));

  it("opens through read_skill, which names the folder that holds its template", async () => {
    const { skills, newBot } = botsWithSkills({ bundled: () => bundled });
    const bot = newBot();
    const { text, isError } = await skills.readSkillTool(bot, bot.threadId, { name: "social-posts" });
    expect(isError).toBeUndefined();
    expect(text).toContain("show_html");
    const folder = /Its folder, with any scripts it names: (.+)$/m.exec(text)![1]!;
    expect(existsSync(join(folder, "posts.html"))).toBe(true);
  });

  it("keeps the guide short and in plain words", () => {
    const guide = bundled.find(({ manifest }) => manifest.id === "social-posts")!.instructions;
    expect(guide.split("\n").length).toBeLessThanOrEqual(95);
    expect(guide).not.toMatch(/\b(engines?|servers?)\b/i);
  });
});
