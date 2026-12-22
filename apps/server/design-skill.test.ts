import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { DESIGN_PROPERTIES } from "../../packages/shared/design/properties.ts";
import type { ToolScope } from "../../packages/shared/tool-scope.ts";
import type { AppConfig } from "./config.ts";
import { createSkillsLibraryHost } from "./host/skills-library.ts";
import { loadBundledSkills, type BundledSkill } from "./skill-library.ts";
import { installSkill } from "./skills.ts";
import type { BotRecord, Store } from "./store.ts";
import { SPILL_BYTES } from "./tool-output-file.ts";
import { workspaceDir } from "./workspace.ts";

const SKILLS = join(import.meta.dirname, "..", "..", "skills");
const shipped = loadBundledSkills(SKILLS);
const design = shipped.find(({ manifest }) => manifest.id === "design")!;
const withoutDesign = shipped.filter((skill) => skill !== design);
const LINE = `Built-in skill design (open it with read_skill, name design): ${design.manifest.description}`;
const ENGINES = ["claudeAgent", "codex", "cursorAgent", "openai-compat"].map((driverKind) => ({ instanceId: driverKind, driverKind }));

const cleanup: string[] = [];
afterEach(() => {
  for (const path of cleanup.splice(0)) rmSync(path, { recursive: true, force: true });
});

function newBot(toolScope?: ToolScope): BotRecord {
  const id = `design-skill-${Math.random().toString(36).slice(2, 10)}`;
  cleanup.push(workspaceDir(id));
  return { id, threadId: `${id}-thread`, name: "Ledger", modelSelection: { instanceId: "claudeAgent" }, toolScope } as unknown as BotRecord;
}

const host = (bundled: readonly BundledSkill[] = shipped) => createSkillsLibraryHost({
  store: { bot: () => undefined, messagesFor: () => [], taskByThread: () => undefined } as unknown as Store,
  cfg: {} as AppConfig,
  claudeUserSkills: () => false,
  appendSkillRequestCard: () => ({ requestId: "", summary: "" }),
  bundled: () => bundled,
});

const lines = (text: string) => text.split("\n").filter(Boolean);

function builtIn(id: string, manifest: object, files: Record<string, string>): BundledSkill {
  const root = mkdtempSync(join(tmpdir(), "built-in-skill-"));
  cleanup.push(root);
  const all = { "manifest.json": JSON.stringify({ id, name: id, version: "1.0.0", description: `Does ${id}.`, defaultEnabled: true, triggerTerms: [], requiredCapabilities: [], ...manifest }),
    "SKILL.md": `---\nname: ${id}\n---\nMain page of ${id}.\n`, ...files };
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, id, path)), { recursive: true });
    writeFileSync(join(root, id, path), text);
  }
  return loadBundledSkills(root)[0]!;
}

describe("the design skill", () => {
  it("adds one line to a bot's skills index on every engine, whether or not it has skills of its own", () => {
    const bare = newBot();
    const skilled = newBot();
    installSkill(skilled.id, "test", [{ path: "SKILL.md", content: "---\nname: weekly-report\ndescription: Writes the weekly report.\n---\n\nSteps.\n" }]);
    for (const engine of ENGINES) {
      expect(host(withoutDesign).skillsIndex(bare, bare.threadId, engine), engine.driverKind).toBe("");
      expect(lines(host().skillsIndex(bare, bare.threadId, engine)), engine.driverKind).toEqual([LINE]);
      expect(lines(host().skillsIndex(skilled, skilled.threadId, engine)), engine.driverKind)
        .toEqual([LINE, ...lines(host(withoutDesign).skillsIndex(skilled, skilled.threadId, engine))]);
    }
  });

  it("opens its main page and every file that page links, each short enough to arrive whole, and nothing outside its folder", async () => {
    const bot = newBot();
    const open = (file?: string) => host().readSkillTool(bot, bot.threadId, { name: "design", ...(file ? { file } : {}) });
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
    const index = (scope: ToolScope) => {
      const bot = newBot(scope);
      return host().skillsIndex(bot, bot.threadId, ENGINES[0]);
    };
    expect(lines(index({ allow: ["native:*", "mcp:agents:read_skill", "mcp:agents:draw_design"] }))).toEqual([LINE]);
    expect(index({ allow: ["native:*"] })).toBe("");
    expect(index({ deny: ["mcp:agents:*"] })).toBe("");
  });

  it("documents exactly the properties a Design supports, with what each accepts", async () => {
    const bot = newBot();
    const { text: guide } = await host().readSkillTool(bot, bot.threadId, { name: "design", file: "commands.md" });
    const documented = Object.fromEntries([...guide.matchAll(/^\| `(\w+)` \| (.+?) \|/gm)].map((row) => [row[1], row[2]]));
    const kinds = Object.entries(DESIGN_PROPERTIES);
    expect(documented).toEqual(Object.fromEntries(kinds.map(([name, kind]) =>
      [name, typeof kind === "string" ? kind : kind.map((word) => `\`${word}\``).join(", ")])));
    for (const kind of new Set(kinds.map(([, each]) => each).filter((each) => typeof each === "string"))) expect(guide, kind).toContain(`- **${kind}**: `);
  });
});

it("a built-in skill gets a line and opens its files only when its manifest asks for that", async () => {
  const pages = { "looks/quiet.md": "Quiet look.\n" };
  const skills = host([builtIn("asks", { readOnDemand: true }, pages), builtIn("plain", {}, pages)]);
  const bot = newBot();
  expect(lines(skills.skillsIndex(bot, bot.threadId, ENGINES[0]))).toEqual(["Built-in skill asks (open it with read_skill, name asks): Does asks."]);
  expect((await skills.readSkillTool(bot, bot.threadId, { name: "asks" })).text).toContain("looks/quiet.md");
  expect(await skills.readSkillTool(bot, bot.threadId, { name: "asks", file: "looks/quiet.md" })).toEqual({ text: "Quiet look.\n" });
  const plain = await skills.readSkillTool(bot, bot.threadId, { name: "plain" });
  expect(plain.text).toContain("Main page of plain.");
  expect(plain.text).not.toContain("looks/quiet.md");
  expect((await skills.readSkillTool(bot, bot.threadId, { name: "plain", file: "looks/quiet.md" })).isError).toBe(true);
});
