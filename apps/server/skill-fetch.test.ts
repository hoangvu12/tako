import { describe, expect, it } from "vite-plus/test";

import { parseSkillSource } from "./skill-fetch.ts";

describe("parseSkillSource", () => {
  it("accepts the shapes users paste", () => {
    expect(parseSkillSource("obra/superpowers")).toMatchObject({ owner: "obra", repo: "superpowers" });
    expect(parseSkillSource("https://github.com/anthropics/skills")).toMatchObject({ owner: "anthropics", repo: "skills" });
    expect(parseSkillSource("https://github.com/o/r/tree/main/skills/tdd")).toMatchObject({ ref: "main", path: "skills/tdd" });
    expect(parseSkillSource("https://github.com/o/r/blob/main/skills/tdd/SKILL.md")).toMatchObject({
      rawUrl: "https://raw.githubusercontent.com/o/r/main/skills/tdd/SKILL.md",
    });
    expect(parseSkillSource("https://skills.sh/vercel-labs/skills")).toMatchObject({ owner: "vercel-labs", repo: "skills" });
    expect(parseSkillSource("https://skills.sh/vercel-labs/skills/find-skills")).toMatchObject({
      owner: "vercel-labs",
      repo: "skills",
      skill: "find-skills",
    });
  });

  it("refuses non-GitHub input loudly", () => {
    expect("error" in parseSkillSource("https://evil.example/skill.md")).toBe(true);
    expect("error" in parseSkillSource("")).toBe(true);
    expect("error" in parseSkillSource("https://skills.sh/only-an-owner")).toBe(true);
  });
});
