import { describe, expect, it } from "vite-plus/test";
import { join } from "node:path";

import { loadBundledSkills, parseSkillManifest, renderSkillInstructions, selectBundledSkills, type BundledSkill } from "./skill-library.ts";

const instructionsFor = (text: string, skills: BundledSkill[], options?: { includeRoot?: boolean }) =>
  renderSkillInstructions(selectBundledSkills(text, skills), options);

const notes: BundledSkill = {
  directory: "/skills/meeting-notes",
  instructions: "---\nname: meeting-notes\ndescription: test\n---\nUse notes tools.",
  manifest: {
    id: "meeting-notes",
    name: "Meeting notes",
    version: "0.1.0",
    description: "Write up a meeting",
    triggerTerms: ["minutes", "meeting"],
  },
};

describe("bundled skill library", () => {
  it("selects a skill only when one of its trigger terms is in the text", () => {
    const rendered = instructionsFor("Write up the meeting", [notes]);
    expect(rendered).toContain("Use notes tools");
    expect(rendered).not.toContain('root="/skills/meeting-notes"');
    expect(instructionsFor("Write up the meeting", [notes], { includeRoot: true }))
      .toContain('root="/skills/meeting-notes"');
    expect(instructionsFor("Write a poem", [notes])).toBe("");
  });

  it("requires the manifest id to match its isolated folder", () => {
    expect(() => parseSkillManifest({
      ...notes.manifest,
      id: "other-skill",
    }, "/skills/meeting-notes")).toThrow(/invalid id/);
  });
});

describe("the automations skill", () => {
  const bundled = loadBundledSkills(join(import.meta.dirname, "..", "..", "skills"));
  it("loads with the calendar and watch shapes, and rides no turn by the words in it", () => {
    const automations = bundled.find((skill) => skill.manifest.id === "automations")!;
    expect(automations.instructions).toContain("A calendar rule (the last day of each month, the second Monday) is a `cron` schedule");
    expect(automations.instructions).toContain("ends it after 30 days");
    for (const text of ["tell me when the new iPad ships", "remind me on the last day of every month", "Every weekday at 8am send me my top 3 priorities"]) {
      expect(selectBundledSkills(text, bundled).map((skill) => skill.manifest.id), text).not.toContain("automations");
    }
  });
});
