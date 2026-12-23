import { randomUUID } from "node:crypto";
import { mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { DATA_DIR } from "../config.ts";
import { skillExport } from "../skill-export.ts";
import { botsWithSkills, skillInApp, skillMd } from "../testing/app-skills.ts";
import { noteTypedSend } from "../typed-sends.ts";
import { TASK_WORKSPACES_DIR } from "../workspace.ts";
import { skillFolder } from "./files.ts";
import { appSkill, appSkills, removeAppSkill } from "./list.ts";

const TEMP_HOME = join(DATA_DIR, "..");
const SHARED = join(TASK_WORKSPACES_DIR, ".claude", "skills");
const PROJECTS = join(TEMP_HOME, "projects");
const PI_AGENT = join(TEMP_HOME, ".pi", "agent");
afterEach(() => {
  for (const skill of appSkills()) removeAppSkill(skill.id);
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
const fileInApp = (name: string) => join(skillFolder(appSkill(name)!), "SKILL.md");

const listed = (skills: Array<{ name: string; project?: true }>) => skills.map((skill) => `${skill.name}:${skill.project ? "project" : "app"}`);

describe("skills an engine loads from the project it works in", () => {
  it("reach a Claude bot's / menu, its Skills page and /name from the folders above its task folder", () => {
    skillInApp("mine");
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

    expect(listed(host.listBotSkills(bot))).toEqual(["mine:app", "bot-notes:project", "growth-data-expert:project", "no-frontmatter:project"]);
    expect(host.listBotSkills(bot).find((skill) => skill.name === "no-frontmatter")?.description).toBe("Just do the thing.");
    expect(host.listBotSkills(bot).find((skill) => skill.name === "bot-notes")).toMatchObject({ enabled: true, editable: false });
    expect(host.readBotSkillFile(bot, "growth-data-expert")).toBe(skillMd("growth-data-expert"));
    expect(host.expandSkillCommand(bot, "main", "/growth-data-expert find churn", undefined, [], true)).toContain(`Read ${JSON.stringify(shared)}`);
    expect(host.expandSkillCommand(bot, "main", "/bot-notes", undefined, [], true)).toContain(`Read ${JSON.stringify(own)}`);
    expect(host.expandSkillCommand(bot, "main", "/mine go", undefined, [], true)).toContain(`Read ${JSON.stringify(fileInApp("mine"))}`);
  });

  it("run mid-message from what a person typed, alongside the bot's own, and stay off when switched off", () => {
    skillInApp("mine");
    skillInApp("mine-off");
    const { host, bot } = hostFor("claudeAgent", { on: ["mine"] });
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
    expect(both).toContain(`${JSON.stringify(fileInApp("mine"))} for /mine`);
    expect(both).toContain("Request: find churn with /growth-data-expert, then /mine");
    expect(typed("Skip it, /mine-off")).toBe("Skip it, /mine-off");
    expect(host.expandSkillCommand(bot, "main", "find churn with /growth-data-expert")).toBe("find churn with /growth-data-expert");
  });

  it("stay out of a bot or team package, which carries only the app's skills the bot has on", () => {
    skillInApp("mine");
    const { host, bot } = hostFor("claudeAgent", { on: ["mine"] });
    plant(SHARED, "growth-data-expert");
    expect(listed(host.listBotSkills(bot))).toEqual(["mine:app", "growth-data-expert:project"]);
    expect(skillExport(host).checkedExportSkillNames(["growth-data-expert"], [bot])).toMatchObject({ ok: false });
  });

  it("never run under the name of a skill of the app that is off for the bot", () => {
    skillInApp("mine");
    const { host, bot } = hostFor("claudeAgent");
    plant(SHARED, "mine");
    expect(listed(host.everySkill(bot))).toEqual(["mine:app"]);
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
