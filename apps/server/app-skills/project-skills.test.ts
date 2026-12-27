import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { DATA_DIR } from "../config.ts";
import { skillExport } from "../skill-export.ts";
import { botsWithSkills, giveSkill, skillMd } from "../testing/app-skills.ts";
import { noteTypedSend } from "../typed-sends.ts";
import { TASK_WORKSPACES_DIR } from "../workspace.ts";
import { skillFolder } from "./files.ts";
import { ownSkill } from "./own-skills.ts";

const TEMP_HOME = join(DATA_DIR, "..");
const SHARED = join(TASK_WORKSPACES_DIR, ".claude", "skills");
const PROJECTS = join(TEMP_HOME, "projects");
const PI_AGENT = join(TEMP_HOME, ".pi", "agent");
afterEach(() => {
  for (const dir of [TASK_WORKSPACES_DIR, join(TEMP_HOME, ".claude"), PROJECTS, join(TEMP_HOME, ".pi"), join(TEMP_HOME, ".agents"), join(TEMP_HOME, ".codex")]) rmSync(dir, { recursive: true, force: true });
});

function plant(root: string, name: string): string {
  mkdirSync(join(root, name), { recursive: true });
  writeFileSync(join(root, name, "SKILL.md"), skillMd(name));
  return join(root, name, "SKILL.md");
}

function hostFor(driverKind: string, { cwd, environment, on = [] }: { cwd?: string; environment?: Record<string, string>; on?: string[] } = {}) {
  const { store, skills: host, newBot } = botsWithSkills({ instanceOf: (instanceId) => ({ instanceId, driverKind }), engineConfig: () => ({ environment }) });
  return { store, host, bot: newBot(cwd ? { cwd } : {}, on) };
}
const fileOfOwn = (bot: { id: string }, name: string) => join(skillFolder(ownSkill(bot.id, name)!), "SKILL.md");

const listed = (skills: Array<{ name: string; project?: true }>) => skills.map((skill) => `${skill.name}:${skill.project ? "project" : "own"}`);

describe("skills an engine loads from the project it works in", () => {
  it("reach a Claude bot's / menu, its Skills page and /name from the folders above its task folder", () => {
    const { host, bot } = hostFor("claudeAgent", { on: ["mine"] });
    const shared = plant(SHARED, "growth-data-expert");
    const own = plant(join(TASK_WORKSPACES_DIR, bot.id, ".claude", "skills"), "bot-notes");
    plant(SHARED, "bot-notes");
    plant(SHARED, "mine");
    mkdirSync(join(SHARED, "no-frontmatter"), { recursive: true });
    writeFileSync(join(SHARED, "no-frontmatter", "SKILL.md"), "Just do\nthe thing.\n\nMore steps.\n");
    for (const [name, value] of [["model-only", "false"], ["model-only-no", "No"], ["model-only-off", "off"], ["model-only-zero", "0"]] as const) {
      mkdirSync(join(SHARED, name), { recursive: true });
      writeFileSync(join(SHARED, name, "SKILL.md"), `---\ndescription: Only for the model.\nuser-invocable: ${value}\n---\n\nSteps.\n`);
    }

    expect(listed(host.listBotSkills(bot))).toEqual(["mine:own", "bot-notes:project", "growth-data-expert:project", "no-frontmatter:project"]);
    expect(host.listBotSkills(bot).find((skill) => skill.name === "no-frontmatter")?.description).toBe("Just do the thing.");
    expect(host.listBotSkills(bot).find((skill) => skill.name === "bot-notes")).toMatchObject({ enabled: true, editable: false });
    expect(host.readBotSkillFile(bot, "growth-data-expert")).toBe(skillMd("growth-data-expert"));
    expect(host.expandSkillCommand(bot, "main", "/growth-data-expert find churn", undefined, [], true)).toContain(`Read ${JSON.stringify(shared)}`);
    expect(host.expandSkillCommand(bot, "main", "/bot-notes", undefined, [], true)).toContain(`Read ${JSON.stringify(own)}`);
    expect(host.expandSkillCommand(bot, "main", "/mine go", undefined, [], true)).toContain(`Read ${JSON.stringify(fileOfOwn(bot, "mine"))}`);
  });

  it("run mid-message from what a person typed, alongside the bot's own, and stay off when switched off", () => {
    const { host, bot } = hostFor("claudeAgent", { on: ["mine"] });
    giveSkill(bot, "mine-off", { off: true });
    const shared = plant(SHARED, "growth-data-expert");
    plant(SHARED, "mine-off");
    const typed = (text: string) => {
      const sendId = randomUUID();
      noteTypedSend("main", sendId, text);
      return host.expandSkillCommand(bot, "main", text, undefined, [{ sendId, text }]);
    };
    const both = typed("find churn with /growth-data-expert, then /mine");
    expect(both).toContain("ran 2 of your skills with /growth-data-expert, /mine");
    expect(both).toContain(`${JSON.stringify(shared)} for /growth-data-expert`);
    expect(both).toContain(`${JSON.stringify(fileOfOwn(bot, "mine"))} for /mine`);
    expect(both).toContain("Request: find churn with /growth-data-expert, then /mine");
    expect(typed("Skip it, /mine-off")).toBe("Skip it, /mine-off");
    expect(host.expandSkillCommand(bot, "main", "find churn with /growth-data-expert")).toBe("find churn with /growth-data-expert");
  });

  it("stay out of a bot or team package, which carries only the bot's own skills", () => {
    const { host, bot } = hostFor("claudeAgent", { on: ["mine"] });
    plant(SHARED, "growth-data-expert");
    expect(listed(host.listBotSkills(bot))).toEqual(["mine:own", "growth-data-expert:project"]);
    expect(skillExport(host).checkedExportSkillNames(["growth-data-expert"], [bot])).toMatchObject({ ok: false });
  });

  it("never run under the name of a skill of the bot's own that is off", () => {
    const { host, bot } = hostFor("claudeAgent");
    giveSkill(bot, "mine", { off: true });
    plant(SHARED, "mine");
    expect(listed(host.everySkill(bot))).toEqual(["mine:own"]);
    expect(host.expandSkillCommand(bot, "main", "/mine go", undefined, [], true)).toBe("/mine go");
  });

  it("go off for one bot by name, and come back", () => {
    plant(SHARED, "growth-data-expert");
    const { store, host, bot } = hostFor("claudeAgent");
    const claude = { instanceId: "claude", driverKind: "claudeAgent" };
    expect(host.setBotSkillEnabled(bot, "growth-data-expert", false)).toMatchObject({ enabled: false, project: true });
    expect(host.projectSkills(store.bot(bot.id)!, bot.threadId, claude).filter((skill) => !skill.on).map((skill) => skill.name)).toEqual(["growth-data-expert"]);
    expect(host.expandSkillCommand(bot, "main", "/growth-data-expert", undefined, [], true)).toBe("/growth-data-expert");
    host.setBotSkillEnabled(bot, "growth-data-expert", true);
    expect(host.projectSkills(store.bot(bot.id)!, bot.threadId, claude).filter((skill) => !skill.on)).toEqual([]);
  });

  it("come from the folder a thread really works in, up to its git root", () => {
    const repo = join(PROJECTS, "repo");
    plant(join(PROJECTS, ".claude", "skills"), "above-the-repo");
    plant(join(repo, ".claude", "skills"), "repo-skill");
    mkdirSync(join(repo, ".git"), { recursive: true });
    mkdirSync(join(repo, "app"), { recursive: true });
    plant(SHARED, "task-folder-skill");

    const project = hostFor("claudeAgent", { cwd: join(repo, "app") });
    expect(listed(project.host.listBotSkills(project.bot))).toEqual(["repo-skill:project"]);
    const pinned = hostFor("claudeAgent");
    const inRepo = pinned.store.createTask(pinned.bot.id, "Work in the repo", false, undefined, undefined, undefined, undefined, repo)!.threadId;
    expect(pinned.host.expandSkillCommand(pinned.bot, inRepo, "/repo-skill", undefined, [], true)).toContain(JSON.stringify(join(repo, ".claude", "skills", "repo-skill", "SKILL.md")));
    expect(listed(pinned.host.listBotSkills(pinned.bot, inRepo))).toEqual(["repo-skill:project"]);
    expect(listed(pinned.host.listBotSkills(pinned.bot))).toEqual(["task-folder-skill:project"]);
    expect(pinned.host.expandSkillCommand(pinned.bot, "main", "/repo-skill", undefined, [], true)).toBe("/repo-skill");
  });

  it.skipIf(process.platform === "win32")("never read a SKILL.md that is itself a link", () => {
    const { host, bot } = hostFor("claudeAgent");
    mkdirSync(join(SHARED, "linked"), { recursive: true });
    symlinkSync(plant(join(DATA_DIR, "elsewhere"), "secret"), join(SHARED, "linked", "SKILL.md"));
    expect(host.listBotSkills(bot)).toEqual([]);
    expect(host.readBotSkillFile(bot, "linked")).toBeNull();
    expect(host.expandSkillCommand(bot, "main", "/linked go", undefined, [], true)).toBe("/linked go");
  });

  it("never come from the person's own folders of an AI tool", () => {
    plant(join(TEMP_HOME, ".claude", "skills"), "personal-notes");
    plant(join(TEMP_HOME, ".agents", "skills"), "agents-notes");
    plant(join(TEMP_HOME, ".codex", "skills"), "codex-notes");
    plant(join(PI_AGENT, "skills"), "pi-notes");
    writeFileSync(join(PI_AGENT, "settings.json"), JSON.stringify({ skills: ["skills"] }));
    for (const engine of ["claudeAgent", "codex", "piAgent"]) {
      for (const cwd of [undefined, TEMP_HOME, join(TEMP_HOME, "elsewhere")]) {
        const { host, bot } = hostFor(engine, { cwd });
        expect(listed(host.everySkill(bot)), `${engine} in ${cwd ?? "its own folder"}`).toEqual([]);
      }
    }
  });

  it("are joined by the person's own on Claude, Codex and Pi while the bot's switch is on, read afresh each time, and never on another AI", async () => {
    const roots: Record<string, string> = { claudeAgent: join(TEMP_HOME, ".claude", "skills"), codex: join(TEMP_HOME, ".codex", "skills"), piAgent: join(PI_AGENT, "skills"), geminiAgent: join(TEMP_HOME, ".gemini", "skills") };
    for (const [engine, root] of Object.entries(roots)) {
      plant(root, "deploy");
      const { store, host, bot } = hostFor(engine), names = () => host.engineSkills(store.bot(bot.id)!, bot.threadId).map((skill) => skill.name);
      const run = () => host.expandSkillCommand(store.bot(bot.id)!, bot.threadId, "/deploy now", { instanceId: "one", driverKind: engine }, [], true);
      if (engine === "geminiAgent") {
        expect([names(), run()]).toEqual([[], "/deploy now"]);
        continue;
      }
      expect(names(), engine).toEqual(["deploy"]);
      expect(run(), engine).toContain(join("skills", "deploy", "SKILL.md"));
      plant(root, "later");
      expect(names(), engine).toEqual(["deploy", "later"]);
      expect((await host.readSkillTool(bot, bot.threadId, { name: "later" })).text, engine).toContain("Steps for later.");
      store.patchBot(bot.id, { engineSkills: false });
      expect([names(), run()], engine).toEqual([[], "/deploy now"]);
      expect((await host.readSkillTool(bot, bot.threadId, { name: "later" })).isError, engine).toBe(true);
    }
  });

  it("reach a Pi bot from subfolders too, as Pi finds them", () => {
    const root = join(PI_AGENT, "skills");
    plant(join(root, "team"), "review");
    plant(join(root, "team", "review"), "inside-a-skill");
    plant(join(root, ".hidden"), "hidden");
    plant(join(root, "node_modules"), "dependency");
    symlinkSync(root, join(root, "team", "round-again"), "junction");
    const { host, bot } = hostFor("piAgent");
    expect(host.engineSkills(bot, bot.threadId).map((skill) => skill.name)).toEqual(["review"]);
  });

  it("reach a Codex bot outside a git repo only from the folder it works in", () => {
    const cwd = join(PROJECTS, "loose", "part");
    plant(join(PROJECTS, "loose", ".agents", "skills"), "above");
    plant(join(cwd, ".agents", "skills"), "here");
    const { host, bot } = hostFor("codex", { cwd });
    expect(listed(host.listBotSkills(bot))).toEqual(["here:project"]);
  });

  it("reach a Codex bot from .agents/skills up to the git root", () => {
    const repo = join(PROJECTS, "repo");
    mkdirSync(join(repo, ".git"), { recursive: true });
    mkdirSync(join(repo, "app"), { recursive: true });
    plant(join(repo, ".agents", "skills"), "repo-skill");
    const { host, bot } = hostFor("codex", { cwd: join(repo, "app") });
    expect(listed(host.listBotSkills(bot))).toEqual(["repo-skill:project"]);
  });

  it("reach a Pi bot from .pi/skills and .agents/skills up to the git root only in a folder Pi trusts", () => {
    const repo = join(PROJECTS, "repo");
    const app = join(repo, "app");
    plant(join(PROJECTS, ".agents", "skills"), "above-the-repo");
    plant(join(repo, ".agents", "skills"), "repo-skill");
    plant(join(app, ".agents", "skills"), "app-skill");
    plant(join(app, ".pi", "skills"), "app-pi-skill");
    plant(join(repo, ".pi", "skills"), "repo-pi-skill");
    plant(join(repo, "team-skills"), "team-skill");
    writeFileSync(join(app, ".pi", "settings.json"), JSON.stringify({ skills: ["../../team-skills"] }));
    mkdirSync(join(repo, ".git"), { recursive: true });
    mkdirSync(PI_AGENT, { recursive: true });
    const trusted = ["team-skill:project", "app-pi-skill:project", "app-skill:project", "repo-skill:project"];

    const project = hostFor("piAgent", { cwd: app });
    expect(listed(project.host.listBotSkills(project.bot))).toEqual([]);
    writeFileSync(join(PI_AGENT, "trust.json"), JSON.stringify({ [repo]: true }));
    expect(listed(project.host.listBotSkills(project.bot))).toEqual(trusted);
    writeFileSync(join(PI_AGENT, "trust.json"), JSON.stringify({ [repo]: true, [app]: false }));
    expect(listed(project.host.listBotSkills(project.bot))).toEqual([]);
    writeFileSync(join(PI_AGENT, "trust.json"), "{}");
    writeFileSync(join(PI_AGENT, "settings.json"), JSON.stringify({ defaultProjectTrust: "always" }));
    expect(listed(project.host.listBotSkills(project.bot))).toEqual(trusted);
  });
});
