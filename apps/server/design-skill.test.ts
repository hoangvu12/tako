import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import type { ToolScope } from "../../packages/shared/tool-scope.ts";
import { loadBundledSkills, type BundledSkill } from "./skill-library.ts";
import { botsWithSkills } from "./testing/app-skills.ts";
import { SPILL_BYTES } from "./tool-output-file.ts";

const SKILLS = join(import.meta.dirname, "..", "..", "skills");
const shipped = loadBundledSkills(SKILLS);
const design = shipped.find(({ manifest }) => manifest.id === "design")!;
const withoutLines = shipped.filter(({ manifest }) => !manifest.readOnDemand);
const LINES = ["design", "social-posts"].map((id) => `Built-in skill ${id} (open it with read_skill, name ${id}): ${shipped.find(({ manifest }) => manifest.id === id)!.manifest.description}`);
const ENGINES = ["cursorAgent", "openai-compat", "claudeAgent", "codex"].map((driverKind) => ({ instanceId: driverKind, driverKind }));

const cleanup: string[] = [];
afterEach(() => {
  for (const path of cleanup.splice(0)) rmSync(path, { recursive: true, force: true });
});

const withBundled = (bundled: readonly BundledSkill[] = shipped) => botsWithSkills({ bundled: () => bundled });

const lines = (text: string) => text.split("\n").filter(Boolean);

function builtIn(id: string, manifest: object, files: Record<string, string>): BundledSkill {
  const root = mkdtempSync(join(tmpdir(), "built-in-skill-"));
  cleanup.push(root);
  const all = { "manifest.json": JSON.stringify({ id, name: id, version: "1.0.0", description: `Does ${id}.`, ...manifest }),
    "SKILL.md": `---\nname: ${id}\n---\nMain page of ${id}.\n`, ...files };
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, id, path)), { recursive: true });
    writeFileSync(join(root, id, path), text);
  }
  return loadBundledSkills(root)[0]!;
}

describe("the design skill", () => {
  it("and the social posts skill each add one line to a bot's skills index on every engine, whether or not it has skills of its own", () => {
    const { skills, newBot } = withBundled();
    const bare = newBot();
    const skilled = newBot({}, ["weekly-report"]);
    const without = withBundled(withoutLines).skills;
    for (const engine of ENGINES) {
      expect(without.skillsIndex(bare, bare.threadId, engine), engine.driverKind).toBe("");
      expect(lines(skills.skillsIndex(bare, bare.threadId, engine)), engine.driverKind).toEqual(LINES);
      const own = lines(without.skillsIndex(skilled, skilled.threadId, engine));
      if (["cursorAgent", "openai-compat"].includes(engine.driverKind)) expect(own.join("\n"), engine.driverKind).toContain("weekly-report");
      expect(lines(skills.skillsIndex(skilled, skilled.threadId, engine)), engine.driverKind).toEqual([...LINES, ...own]);
    }
  });

  it("opens its main page and every file that page links, each short enough to arrive whole, and nothing outside its folder", async () => {
    const { skills, newBot } = withBundled();
    const bot = newBot();
    const open = (file?: string) => skills.readSkillTool(bot, bot.threadId, { name: "design", ...(file ? { file } : {}) });
    const main = await open();
    expect(main.text).toContain(design.instructions);
    expect(Buffer.byteLength(main.text)).toBeLessThan(SPILL_BYTES);
    const linked = [...design.instructions.matchAll(/`([\w/-]+\.md)`/g)].map((match) => match[1]!);
    expect(linked).toContain("commands.md");
    expect(main.text).toContain(`(read one with read_skill and file): ${[...new Set(linked)].sort().join(", ")}\n`);
    for (const file of linked) {
      const page = await open(file);
      expect(page, file).toEqual({ text: readFileSync(join(SKILLS, "design", file), "utf8") });
      expect(Buffer.byteLength(page.text), file).toBeLessThan(SPILL_BYTES);
    }
    for (const outside of ["../social-posts/SKILL.md", "../../package.json", join(SKILLS, "social-posts", "SKILL.md"), "manifest.json"]) {
      expect((await open(outside)).isError, outside).toBe(true);
    }
  });

  it("has a line for a bot whose tool selection can open it, and none for a bot whose selection can't", () => {
    const { skills, newBot } = withBundled();
    const index = (toolScope: ToolScope) => {
      const bot = newBot({ toolScope });
      return skills.skillsIndex(bot, bot.threadId, ENGINES[0]);
    };
    expect(lines(index({ allow: ["native:*", "mcp:agents:read_skill", "mcp:agents:draw_design"] }))).toEqual(LINES);
    expect(index({ allow: ["native:*"] })).toBe("");
    expect(index({ deny: ["mcp:agents:*"] })).toBe("");
  });
});

it("a built-in skill gets a line and opens its files only when its manifest asks for that", async () => {
  const pages = { "looks/quiet.md": "Quiet look.\n" };
  const { skills, newBot } = withBundled([builtIn("asks", { readOnDemand: true }, pages), builtIn("plain", {}, pages)]);
  const bot = newBot();
  expect(lines(skills.skillsIndex(bot, bot.threadId, ENGINES[0]))).toEqual(["Built-in skill asks (open it with read_skill, name asks): Does asks."]);
  expect((await skills.readSkillTool(bot, bot.threadId, { name: "asks" })).text).toContain("looks/quiet.md");
  expect(await skills.readSkillTool(bot, bot.threadId, { name: "asks", file: "looks/quiet.md" })).toEqual({ text: "Quiet look.\n" });
  const plain = await skills.readSkillTool(bot, bot.threadId, { name: "plain" });
  expect(plain.text).toContain("Main page of plain.");
  expect(plain.text).not.toContain("looks/quiet.md");
  expect((await skills.readSkillTool(bot, bot.threadId, { name: "plain", file: "looks/quiet.md" })).isError).toBe(true);
});
