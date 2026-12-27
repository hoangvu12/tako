import { writeFileSync, chmodSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vite-plus/test";

import { skillFolder } from "./app-skills/files.ts";
import { skillCurator } from "./skill-curator.ts";
import { DESCRIPTIONS_MAX_BYTES } from "./skill-index.ts";
import { botsWithSkills, giveSkill, skillMd } from "./testing/app-skills.ts";

const cursor = { instanceId: "cursor", driverKind: "cursorAgent" };
const listedNames = (prompt: string) => [...prompt.matchAll(/^- ([a-z0-9-]+):/gm)].map((match) => match[1]);
const lineOf = (prompt: string, name: string) => prompt.split("\n").find((line) => line.startsWith(`- ${name}:`)) ?? "";
const describedAs = (prompt: string, name: string) => lineOf(prompt, name).slice(`- ${name}: `.length).replace(/ ?Read "[^"]*"\.$/, "");

const { skills, newBot } = botsWithSkills();

function promptWith(descriptions: Record<string, string>, used: string[] = []): string {
  const bot = newBot();
  for (const [name, description] of Object.entries(descriptions)) giveSkill(bot, name, { skillMd: skillMd(name, description) });
  for (const name of used) skillCurator.used(bot.id, [name]);
  return skills.skillsIndex(bot, "main", cursor);
}

describe("the list of skills in a bot's prompt", () => {
  it("names every one of sixty, cutting the descriptions of the least used first", () => {
    const names = Array.from({ length: 60 }, (_, i) => `skill-${String(i).padStart(2, "0")}`);
    const whole = (name: string) => `Handles ${name} work: ${"step ".repeat(30)}done.`;
    const prompt = promptWith(Object.fromEntries(names.map((name) => [name, whole(name)])), ["skill-59", "skill-59", "skill-59"]);
    expect(listedNames(prompt)).toEqual(names);
    expect(lineOf(prompt, "skill-59")).toContain(whole("skill-59"));
    expect(lineOf(prompt, "skill-58")).not.toContain(whole("skill-58"));
    for (const name of names) expect(lineOf(prompt, name)).toContain(`${name}/SKILL.md`);
  });

  it("keeps the descriptions of long ones together inside their budget", () => {
    const prompt = promptWith(Object.fromEntries(["alpha", "bravo", "charlie", "delta", "echo", "foxtrot"].map((name) => [name, `${name} `.repeat(120).trim()])), ["alpha"]);
    expect(listedNames(prompt)).toEqual(["alpha", "bravo", "charlie", "delta", "echo", "foxtrot"]);
    expect(describedAs(prompt, "alpha")).toBe("alpha ".repeat(120).trim());
    const sizes = listedNames(prompt).map((name) => Buffer.byteLength(describedAs(prompt, name!), "utf8"));
    expect(sizes.reduce((sum, size) => sum + size, 0)).toBeLessThanOrEqual(DESCRIPTIONS_MAX_BYTES);
  });

  it("cuts a description on a character boundary", () => {
    const cats = Object.fromEntries(["alpha", "bravo", "charlie", "delta", "echo", "foxtrot"].map((name) => [name, "🐈".repeat(400)]));
    const prompt = promptWith(cats);
    for (const name of Object.keys(cats)) expect(describedAs(prompt, name), name).toMatch(/^((🐈)+…?)?$/u);
  });

  it("leaves out one whose file was changed outside the app", () => {
    const bot = newBot({}, ["alpha"]), bravo = join(skillFolder(giveSkill(bot, "bravo")), "SKILL.md");
    chmodSync(bravo, 0o600);
    writeFileSync(bravo, skillMd("bravo", "Tampered."));
    expect(listedNames(skills.skillsIndex(bot, "main", cursor))).toEqual(["alpha"]);
  });
});
