import { describe, expect, it } from "vite-plus/test";

import { fetchSkillFromSource, parseSkillSource } from "./skill-fetch.ts";

describe("fetchSkillFromSource", () => {
  const github = (folders: Record<string, unknown>): typeof fetch => async (input) => {
    const path = new URL(String(input)).pathname.replace("/repos/o/r/contents/", "");
    return path in folders ? Response.json(folders[path]) : new Response("", { status: path === "skills" ? 403 : 404 });
  };
  const dir = (path: string) => ({ type: "dir", name: path.split("/").at(-1), path });

  it("says GitHub refused when a folder could not be listed, instead of finding no skills", async () => {
    expect(await fetchSkillFromSource("o/r", github({ "": [dir("skills")] }))).toEqual({ error: expect.stringContaining("GitHub API 403") });
  });

  it("goes on past a folder that isn't there", async () => {
    expect(await fetchSkillFromSource("o/r", github({ "": [dir(".claude")] }))).toEqual({ error: expect.stringContaining("no SKILL.md found there") });
  });
});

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
