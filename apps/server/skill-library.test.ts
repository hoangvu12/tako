import { describe, expect, it } from "vite-plus/test";
import { join } from "node:path";

import { loadBundledSkills, parseSkillManifest } from "./skill-library.ts";

const notes = {
  id: "meeting-notes",
  name: "Meeting notes",
  version: "0.1.0",
  description: "Write up a meeting",
};

describe("bundled skill library", () => {
  it("requires the manifest id to match its isolated folder", () => {
    expect(() => parseSkillManifest({
      ...notes,
      id: "other-skill",
    }, "/skills/meeting-notes")).toThrow(/invalid id/);
  });
});

describe("the automations skill", () => {
  const bundled = loadBundledSkills(join(import.meta.dirname, "..", "..", "skills"));
  it("loads with the calendar and watch shapes, and says when a watch ends", () => {
    const automations = bundled.find((skill) => skill.manifest.id === "automations")!;
    expect(automations.instructions).toContain("A calendar rule (the last day of each month, the second Monday) is a `cron` schedule");
    expect(automations.instructions).toContain("ends either one after 30 days at most");
  });
});
