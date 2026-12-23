import { rmSync } from "node:fs";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { learnSource } from "../skill-learn.ts";
import { applyStagedSkillWrite, setSkillEnabled, stageSkillWrite } from "../skills.ts";
import { workspaceDir } from "../workspace.ts";
import { createSkillLearning } from "./skill-learning.ts";

const SKILL = (name: string, step = "Do the thing.") => `---\nname: ${name}\ndescription: Does ${name}.\n---\n\n# ${name}\n\n## Procedure\n1. ${step}\n`;
const bots: string[] = [];
const newBot = () => {
  const id = `skill-learning-${Math.random().toString(36).slice(2, 10)}`;
  bots.push(id);
  return id;
};
afterEach(() => {
  for (const id of bots.splice(0)) rmSync(workspaceDir(id), { recursive: true, force: true });
});

function install(botId: string, name: string) {
  const staged = stageSkillWrite(botId, { action: "create", files: [{ path: "SKILL.md", content: SKILL(name) }], source: learnSource("conversation") });
  if ("error" in staged) throw new Error(staged.error);
  const applied = applyStagedSkillWrite(botId, staged.id, { expectedSha256: staged.sha256, expectedReferencesSha256: null });
  if ("error" in applied) throw new Error(applied.error);
}

describe("what a bot may write as a skill", () => {
  const asks: Record<string, string> = { run: "Morning brief", chat: "do the invoices", learn: "/learn how I file invoices" };
  const learning = createSkillLearning({
    teamSkills: () => [{ name: "team-travel-booking", description: "Books travel for the team." }],
    lastAsk: (threadId) => asks[threadId] ?? "",
    routineRun: (threadId) => threadId === "run",
  });

  it("saves a new skill at the first job, without the person asking for one", () => {
    expect(learning.refusal(newBot(), "chat", { action: "create", skillMd: SKILL("expense-filing") })).toBeNull();
  });

  it("refuses a new skill inside a routine run, where an update still goes through", () => {
    const bot = newBot();
    install(bot, "expense-filing");
    expect(learning.refusal(bot, "run", { action: "create", skillMd: SKILL("invoice-export") })).toMatch(/routine run saves no new skill/);
    expect(learning.refusal(bot, "run", { action: "update", targetName: "expense-filing", skillMd: SKILL("expense-filing", "Ask for the week.") })).toBeNull();
  });

  it("refuses one that repeats a skill the bot has, even switched off, or one a teammate shared, and takes an update of it", () => {
    const bot = newBot();
    install(bot, "supplier-price-check");
    expect(setSkillEnabled(bot, "supplier-price-check", false)).not.toHaveProperty("error");
    const twin = "---\nname: supplier-check\ndescription: Does supplier-price-check.\n---\n\n# Supplier check\n";
    expect(learning.refusal(bot, "chat", { action: "create", skillMd: twin })).toContain('"supplier-price-check" already covers this kind of work');
    expect(learning.refusal(bot, "chat", { action: "create", skillMd: SKILL("team-travel-booking") })).toContain('"team-travel-booking" already covers');
    expect(learning.refusal(bot, "chat", { action: "update", targetName: "supplier-price-check", skillMd: SKILL("supplier-price-check", "Skip promo lines.") })).toBeNull();
  });

  it("holds a skill to the size limit, with more room for one the person asked for", () => {
    const long = { action: "create" as const, skillMd: SKILL("expense-filing", "x".repeat(3_100)) };
    expect(learning.refusal(newBot(), "chat", long)).toMatch(/^Not saved: the skill is \d+ characters/);
    expect(learning.refusal(newBot(), "learn", long)).toBeNull();
  });
});
