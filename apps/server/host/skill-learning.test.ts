import { describe, expect, it } from "vite-plus/test";

import { botsWithSkills, skillInApp } from "../testing/app-skills.ts";
import { createSkillLearning } from "./skill-learning.ts";

const SKILL = (name: string, step = "Do the thing.") => `---\nname: ${name}\ndescription: Does ${name}.\n---\n\n# ${name}\n\n## Procedure\n1. ${step}\n`;
const { skills, newBot } = botsWithSkills();

describe("what a bot may write as a skill", () => {
  const asks: Record<string, string> = { run: "Morning brief", chat: "do the invoices", learn: "/learn how I file invoices" };
  const learning = createSkillLearning({
    lastAsk: (threadId) => asks[threadId] ?? "",
    routineRun: (threadId) => threadId === "run",
    skills: (bot) => skills.listBotSkills(bot),
  });

  it("saves a new skill at the first job, without the person asking for one", () => {
    expect(learning.refusal(newBot(), "chat", { action: "create", skillMd: SKILL("expense-filing") })).toBeNull();
  });

  it("refuses a new skill inside a routine run, where an update still goes through", () => {
    skillInApp("expense-filing");
    const bot = newBot({}, ["expense-filing"]);
    expect(learning.refusal(bot, "run", { action: "create", skillMd: SKILL("invoice-export") })).toMatch(/routine run saves no new skill/);
    expect(learning.refusal(bot, "run", { action: "update", targetName: "expense-filing", skillMd: SKILL("expense-filing", "Ask for the week.") })).toBeNull();
  });

  it("refuses one that repeats a skill the bot uses, and takes an update of it", () => {
    skillInApp("supplier-price-check", { source: "learn:conversation" });
    const bot = newBot({}, ["supplier-price-check"]);
    const twin = "---\nname: supplier-check\ndescription: Does supplier-price-check.\n---\n\n# Supplier check\n";
    expect(learning.refusal(bot, "chat", { action: "create", skillMd: twin })).toContain('"supplier-price-check" already covers this kind of work');
    expect(learning.refusal(bot, "chat", { action: "update", targetName: "supplier-price-check", skillMd: SKILL("supplier-price-check", "Skip promo lines.") })).toBeNull();
    expect(learning.refusal(newBot(), "chat", { action: "create", skillMd: twin })).toBeNull();
  });

  it("holds a skill to the size limit, with more room for one the person asked for", () => {
    const long = { action: "create" as const, skillMd: SKILL("expense-filing", "x".repeat(3_100)) };
    expect(learning.refusal(newBot(), "chat", long)).toMatch(/^Not saved: the skill is \d+ characters/);
    expect(learning.refusal(newBot(), "learn", long)).toBeNull();
  });
});
