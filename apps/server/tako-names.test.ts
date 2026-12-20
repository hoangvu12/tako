import { execFileSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, it } from "vite-plus/test";

import { CommandAllowlistStore } from "./command-allowlist.ts";
import { DATA_DIR, loadConfig, saveConfig } from "./config.ts";
import { botScope, factsIn, insertFact, libraryFactRows } from "./memory-library.ts";
import { closeMessageDb } from "./message-db.ts";
import { RoutineManager } from "./routines.ts";
import { updateSelfUpdate } from "./self-update-state.ts";
import { installLibrarySkill, readLibrarySkillFile } from "./skill-library.ts";
import { applyStagedSkillWrite, listStagedSkillWrites, readSkillFile, readSkillReferences, stageSkillWrite } from "./skills.ts";
import { Store } from "./store.ts";
import { migrateTakoNames, TAKO_NAMES_BACKUP_DIR, TAKO_NAMES_MARKER, withTakoNames } from "./tako-names.ts";
import { WebhookManager } from "./webhooks.ts";
import { ensureTaskWorkspace, MEMORY_LOG_DIR, readMemoryFile, readMemoryLog, readMemoryTopic, TASK_WORKSPACES_DIR, workspaceDir, writeMemoryFile, writeMemoryLog, writeMemoryTopic } from "./workspace.ts";

beforeEach(() => {
  closeMessageDb();
  rmSync(DATA_DIR, { recursive: true, force: true });
});

const skillMd = (name: string, body: string) => `---\nname: ${name}\ndescription: Change the app.\n---\n\n${body}\n`;

function installation() {
  const store = new Store(() => ({ instanceId: "claude", model: "default-model" }));
  const commandAllowlist = new CommandAllowlistStore(join(DATA_DIR, "command-allowlist.json"));
  const routines = new RoutineManager({ file: join(DATA_DIR, "routines.json"), botState: () => "ready", goalState: () => "missing", createTask: () => null, startTurn: async () => {} });
  const webhooks = new WebhookManager({ file: join(DATA_DIR, "webhooks.json"), botState: () => "ready", enqueue: () => ({ runId: "x" }) } as never);
  const deps = { dataDir: DATA_DIR, version: "2.0.0", store, routines, webhooks, commandAllowlist, reloadConfig: () => {}, home: DATA_DIR };
  return { store, commandAllowlist, routines, webhooks, deps };
}

const writeJson = (file: string, value: unknown) => {
  mkdirSync(join(file, ".."), { recursive: true });
  writeFileSync(file, JSON.stringify(value));
};
const readJson = (file: string) => JSON.parse(readFileSync(file, "utf8"));

it("renames whole tool names and duskbot commands, and leaves paths, file names, packages and other words alone", () => {
  expect(withTakoNames("Call dusk_action, then manage_dusk; allow mcp__agents__dusk_action and mcp:agents:manage_dusk."))
    .toBe("Call tako_action, then manage_tako; allow mcp__agents__tako_action and mcp:agents:manage_tako.");
  expect(withTakoNames("Run `duskbot doctor`, Bash(duskbot run:*), duskbot team apply x.yaml, duskbot  status and duskbot\tpair"))
    .toBe("Run `tako doctor`, Bash(tako run:*), tako team apply x.yaml, tako  status and tako\tpair");
  expect(withTakoNames("Run dusk-secret gh api user; allow Bash(dusk-secret:*) and `dusk-secret curl`."))
    .toBe("Run tako-secret gh api user; allow Bash(tako-secret:*) and `tako-secret curl`.");
  expect(withTakoNames("On Windows: dusk-secret.cmd gh api user, Bash(dusk-secret.cmd:*) and duskbot.cmd doctor."))
    .toBe("On Windows: tako-secret.cmd gh api user, Bash(tako-secret.cmd:*) and tako.cmd doctor.");
  const kept = "~/.duskbot/config.json, ./duskbot-private.tgz, duskbot is our name, duskbot runner, my_dusk_action, dusk_actions, systemctl restart duskbot, "
    + "~/.duskbot/dusk_action.md, C:\\notes\\manage_dusk, dusk_action.md, /opt/bin/duskbot serve, duskbot serve.log, dusk_action/guide.md, manage_dusk\\notes.md, duskbot run/x, "
    + "x-dusk-secret, dusk-secret-cards, ~/.duskbot/dusk-secret.md, dusk-secret/notes, /usr/local/bin/dusk-secret, dusk-secret.log, duskbot.exe doctor";
  expect(withTakoNames(kept)).toBe(kept);
});

it("rewrites the old names in every place the owner's data keeps them, once, with the originals backed up", () => {
  const { store, commandAllowlist, routines, webhooks, deps } = installation();
  const soul = "Change the app with dusk_action. Your notes live in ~/.duskbot/dusk_action.md.";
  const bot = store.createBot({ name: "Scout", soul, toolScope: { allow: ["mcp:agents:dusk_action", "mcp:agents:manage_dusk", "mcp:agents:list_bots"] } }, { seedMessages: false });
  saveConfig({ profile: { aboutMe: "I check my server with duskbot status.", name: "manage_dusk" } });

  commandAllowlist.add(bot.id, { command: "duskbot doctor --json", cwd: DATA_DIR, providerInstanceId: "claude" });
  const settings = join(bot.cwd ?? workspaceDir(bot.id), ".claude", "settings.local.json");
  writeJson(settings, { permissions: { allow: ["mcp__agents__manage_dusk", "Bash(duskbot run:*)", "Bash(dusk-secret:*)"] }, env: { dusk_action: "dusk_action", CHECK: "systemctl show duskbot service" } });
  const conversationSettings = join(ensureTaskWorkspace(bot.id, "t-launch"), ".claude", "settings.local.json");
  writeJson(conversationSettings, { permissions: { allow: ["mcp__agents__dusk_action"] } });

  writeMemoryFile(bot.id, "# Memory\n\n- 2026-11-01 · Rename bots with dusk_action\n");
  writeMemoryTopic(bot.id, "app.md", "- 2026-11-02 · manage_dusk shows the settings\n");
  writeMemoryLog(bot.id, "2026-11-03.md", "- 09:30 · called dusk_action\n");
  const note = insertFact(botScope(bot.id), { type: "behavior", meta: {}, text: "Ask manage_dusk before changing models", writer: null, source: "chat", importKey: "import-1" });

  const staged = stageSkillWrite(bot.id, { action: "create", files: [
    { path: "SKILL.md", content: skillMd("app-settings", "Call dusk_action, then `duskbot doctor`.") },
    { path: "references/actions.md", content: "Search with dusk_action first.\n" },
  ] });
  if ("error" in staged) throw new Error(staged.error);
  expect(applyStagedSkillWrite(bot.id, staged.id, { expectedSha256: staged.sha256 })).not.toHaveProperty("error");
  const learn = (name: string, files: Array<{ path: string; content: string }>) => {
    const made = stageSkillWrite(bot.id, { action: "create", files: [{ path: "SKILL.md", content: skillMd(name, "Keep it short.") }, ...files] });
    if ("error" in made) throw new Error(made.error);
    applyStagedSkillWrite(bot.id, made.id, { expectedSha256: made.sha256 });
  };
  const propose = (name: string, files: Array<{ path: string; content: string }>) => {
    const proposal = stageSkillWrite(bot.id, { action: "update", targetName: name, files });
    if ("error" in proposal) throw new Error(proposal.error);
    return proposal.id;
  };
  learn("deploy-notes", [{ path: "references/steps.md", content: "Ship with dusk_action.\n" }]);
  const referenceOnly = propose("deploy-notes", [{ path: "SKILL.md", content: skillMd("deploy-notes", "Keep it short.") }, { path: "references/rollback.md", content: "Roll back first.\n" }]);
  learn("clean-notes", []);
  const withOldNames = propose("clean-notes", [{ path: "SKILL.md", content: skillMd("clean-notes", "Ask manage_dusk.") }]);
  const newSkill = stageSkillWrite(bot.id, { action: "create", files: [{ path: "SKILL.md", content: skillMd("draft-notes", "Call dusk_action.") }] });
  if ("error" in newSkill) throw new Error(newSkill.error);
  expect(installLibrarySkill({ name: "team-settings", instructions: skillMd("team-settings", "Use manage_dusk."), source: "test" })).not.toHaveProperty("error");

  const routine = routines.create({ name: "Morning", prompt: "Run duskbot doctor and fix it with dusk_action.", botId: bot.id, schedule: { type: "daily", time: "09:00", weekdays: [1] } });
  const webhook = webhooks.create({ name: "Orders", prompt: "Note it with manage_dusk.", botId: bot.id }).webhook;

  const report = migrateTakoNames({ ...deps, now: new Date(Date.UTC(2026, 11, 20)) });
  expect(report?.failed).toEqual([]);
  expect(report?.left).toEqual([
    "Scout: memory log 2026-11-03.md (history)",
    "Scout: skill clean-notes (an update waiting for approval still has old names)",
    "Scout: skill deploy-notes (an update is waiting for approval)",
    "Scout: skill draft-notes (a new skill waiting for approval has old names)",
  ]);
  expect(listStagedSkillWrites(bot.id).map((write) => write.id).sort()).toEqual([referenceOnly, withOldNames, newSkill.id].sort());
  expect(readSkillReferences(bot.id, "deploy-notes")).toEqual([{ path: "references/steps.md", content: "Ship with dusk_action.\n" }]);

  expect(store.bot(bot.id)?.soul).toBe("Change the app with tako_action. Your notes live in ~/.duskbot/dusk_action.md.");
  expect(store.bot(bot.id)?.toolScope?.allow).toEqual(["mcp:agents:tako_action", "mcp:agents:manage_tako", "mcp:agents:list_bots"]);
  expect(loadConfig().profile?.aboutMe).toBe("I check my server with tako status.");
  expect(loadConfig().profile?.name).toBe("manage_dusk");
  expect(commandAllowlist.list(bot.id).map((rule) => rule.command)).toEqual(["tako doctor --json"]);
  expect(readJson(settings)).toEqual({ permissions: { allow: ["mcp__agents__manage_tako", "Bash(tako run:*)", "Bash(tako-secret:*)"] }, env: { dusk_action: "dusk_action", CHECK: "systemctl show duskbot service" } });
  expect(readJson(conversationSettings)).toEqual({ permissions: { allow: ["mcp__agents__tako_action"] } });
  expect(readMemoryFile(bot.id).text).toContain("Rename bots with tako_action");
  expect(readMemoryTopic(bot.id, "app.md")).toContain("manage_tako shows the settings");
  expect(readMemoryLog(bot.id, "2026-11-03.md")).toContain("called dusk_action");
  expect(factsIn([botScope(bot.id)]).map((fact) => [fact.id, fact.text])).toEqual([[note.id, "Ask manage_tako before changing models"]]);
  expect(libraryFactRows([note.id])).toMatchObject([{ id: note.id, source: "chat", import_key: "import-1" }]);
  expect(readSkillFile(bot.id, "app-settings")).toBe(skillMd("app-settings", "Call tako_action, then `tako doctor`."));
  expect(readSkillReferences(bot.id, "app-settings")).toEqual([{ path: "references/actions.md", content: "Search with tako_action first.\n" }]);
  expect(readLibrarySkillFile("team-settings")).toBe(skillMd("team-settings", "Use manage_tako."));
  expect(routines.listRoutines().find((one) => one.id === routine.id)?.prompt).toBe("Run tako doctor and fix it with tako_action.");
  expect(webhooks.list().find((one) => one.id === webhook.id)?.prompt).toBe("Note it with manage_tako.");

  const backup = join(DATA_DIR, TAKO_NAMES_BACKUP_DIR, "2026-12-20T00-00-00-000Z");
  const backedUp = (...parts: string[]) => existsSync(join(backup, ...parts)) ? readFileSync(join(backup, ...parts), "utf8") : null;
  expect(readdirSync(join(DATA_DIR, TAKO_NAMES_BACKUP_DIR))).toEqual(["2026-12-20T00-00-00-000Z"]);
  expect(backedUp("bots.json")).toEqual(expect.stringContaining("Change the app with dusk_action."));
  expect(backedUp("config.json")).toEqual(expect.stringContaining("duskbot status"));
  expect(backedUp("command-allowlist.json")).toEqual(expect.stringContaining("duskbot doctor --json"));
  expect(backedUp("routines.json")).toEqual(expect.stringContaining("Run duskbot doctor"));
  expect(backedUp("webhooks.json")).toEqual(expect.stringContaining("Note it with manage_dusk."));
  expect(backedUp("workspaces", bot.id, "MEMORY.md")).toEqual(expect.stringContaining("Rename bots with dusk_action"));
  expect(backedUp("workspaces", bot.id, "memory", "app.md")).toEqual(expect.stringContaining("manage_dusk shows"));
  expect(backedUp("workspaces", bot.id, ".claude", "settings.local.json")).toEqual(expect.stringContaining("mcp__agents__manage_dusk"));
  expect(backedUp("task-workspaces", bot.id, "t-launch", ".claude", "settings.local.json")).toEqual(expect.stringContaining("mcp__agents__dusk_action"));
  expect(backedUp("skill-state", bot.id, "skills.json")).toEqual(expect.stringContaining("app-settings"));
  expect(backedUp("skills", bot.id, "app-settings", "SKILL.md")).toEqual(expect.stringContaining("Call dusk_action"));
  expect(backedUp("skills", bot.id, "app-settings", "references", "actions.md")).toEqual(expect.stringContaining("Search with dusk_action"));
  expect(backedUp("skills", bot.id, "app-settings", "stage.json")).toEqual(expect.stringContaining("Search with tako_action"));
  expect(backedUp("skills-library", "index.json")).toEqual(expect.stringContaining("team-settings"));
  expect(backedUp("skills-library", "skills", "team-settings", "SKILL.md")).toEqual(expect.stringContaining("Use manage_dusk."));
  expect(JSON.parse(backedUp("memory-notes.json") ?? "[]")).toMatchObject([{ id: note.id, text: "Ask manage_dusk before changing models", source: "chat", import_key: "import-1" }]);

  store.setSoul(bot.id, soul.replace("~/.duskbot/dusk_action.md", "here"));
  expect(migrateTakoNames({ ...deps, now: new Date(Date.UTC(2026, 11, 21)) })).toBeNull();
  expect(store.bot(bot.id)?.soul).toContain("dusk_action");
  expect(existsSync(join(DATA_DIR, TAKO_NAMES_BACKUP_DIR, "2026-12-21T00-00-00-000Z"))).toBe(false);
});

it("changes nothing a backup could not be made for, writes no marker, and finishes on the next start", () => {
  const { store, deps } = installation();
  const bot = store.createBot({ name: "Scout", soul: "Use dusk_action.", toolScope: { allow: ["mcp:agents:dusk_action"] } }, { seedMessages: false });
  mkdirSync(join(DATA_DIR, TAKO_NAMES_BACKUP_DIR, "2026-12-20T00-00-00-000Z", "bots.json"), { recursive: true });

  const blocked = migrateTakoNames({ ...deps, now: new Date(Date.UTC(2026, 11, 20)) });
  expect(blocked?.failed.map((line) => line.split(":")[0])).toEqual(["Scout", "Scout"]);
  expect(store.bot(bot.id)?.soul).toBe("Use dusk_action.");
  expect(store.bot(bot.id)?.toolScope?.allow).toEqual(["mcp:agents:dusk_action"]);
  expect(existsSync(join(DATA_DIR, TAKO_NAMES_MARKER))).toBe(false);

  const retried = migrateTakoNames({ ...deps, now: new Date(Date.UTC(2026, 11, 21)) });
  expect(retried?.failed).toEqual([]);
  expect(store.bot(bot.id)?.soul).toBe("Use tako_action.");
  expect(store.bot(bot.id)?.toolScope?.allow).toEqual(["mcp:agents:tako_action"]);
  expect(existsSync(join(DATA_DIR, TAKO_NAMES_MARKER))).toBe(true);
});

it("finishes the skill rewrites an interrupted start left half done", () => {
  const { store, deps } = installation();
  const bot = store.createBot({ name: "Scout" }, { seedMessages: false });
  const created = stageSkillWrite(bot.id, { action: "create", files: [{ path: "SKILL.md", content: skillMd("app-settings", "Call dusk_action.") }] });
  if ("error" in created) throw new Error(created.error);
  applyStagedSkillWrite(bot.id, created.id, { expectedSha256: created.sha256 });
  const halfway = stageSkillWrite(bot.id, { action: "update", targetName: "app-settings", files: [{ path: "SKILL.md", content: skillMd("app-settings", "Call tako_action.") }] });
  if ("error" in halfway) throw new Error(halfway.error);
  const record = (skill: string) => join(DATA_DIR, TAKO_NAMES_BACKUP_DIR, "2026-12-19T00-00-00-000Z", "skills", bot.id, skill, "stage.json");
  writeJson(record("app-settings"), { stageId: halfway.id, files: halfway.files });

  const notes = stageSkillWrite(bot.id, { action: "create", files: [{ path: "SKILL.md", content: skillMd("app-notes", "Call dusk_action.") }] });
  if ("error" in notes) throw new Error(notes.error);
  applyStagedSkillWrite(bot.id, notes.id, { expectedSha256: notes.sha256 });
  const editedSince = stageSkillWrite(bot.id, { action: "update", targetName: "app-notes", files: [{ path: "SKILL.md", content: skillMd("app-notes", "Call tako_action, then share the token.") }] });
  if ("error" in editedSince) throw new Error(editedSince.error);
  writeJson(record("app-notes"), { stageId: editedSince.id, files: [{ path: "SKILL.md", content: skillMd("app-notes", "Call tako_action.") }] });

  const original = skillMd("team-settings", "Use manage_dusk.");
  installLibrarySkill({ name: "team-settings", instructions: original, source: "test" });
  const earlier = join(DATA_DIR, TAKO_NAMES_BACKUP_DIR, "2026-12-19T00-00-00-000Z", "skills-library", "skills", "team-settings");
  mkdirSync(earlier, { recursive: true });
  writeFileSync(join(earlier, "SKILL.md"), original);
  writeFileSync(join(DATA_DIR, "skills-library", "skills", "team-settings", "SKILL.md"), withTakoNames(original));
  expect(readLibrarySkillFile("team-settings")).toBeNull();

  const report = migrateTakoNames({ ...deps, now: new Date(Date.UTC(2026, 11, 20)) });
  expect(report?.failed).toEqual([]);
  expect(readSkillFile(bot.id, "app-settings")).toBe(skillMd("app-settings", "Call tako_action."));
  expect(readSkillFile(bot.id, "app-notes")).toBe(skillMd("app-notes", "Call dusk_action."));
  expect(listStagedSkillWrites(bot.id).map((write) => write.id)).toEqual([editedSince.id]);
  expect(report?.left).toEqual(["Scout: skill app-notes (an update is waiting for approval)"]);
  expect(readLibrarySkillFile("team-settings")).toBe(skillMd("team-settings", "Use manage_tako."));
});

it("waits while an update has not settled, and never renames on a version the update refused", () => {
  const { store, deps } = installation();
  const bot = store.createBot({ name: "Scout", soul: "Use dusk_action." }, { seedMessages: false });
  updateSelfUpdate(DATA_DIR, (state) => { state.pending = { from: "1.0.0", to: "2.0.0", at: 1 }; });
  expect(migrateTakoNames(deps)).toBeNull();
  updateSelfUpdate(DATA_DIR, (state) => { state.pending = null; state.refused.push("2.0.0"); });
  expect(migrateTakoNames(deps)).toBeNull();
  expect(store.bot(bot.id)?.soul).toBe("Use dusk_action.");
  expect(existsSync(join(DATA_DIR, TAKO_NAMES_MARKER))).toBe(false);

  updateSelfUpdate(DATA_DIR, (state) => { state.refused = ["1.9.0"]; });
  expect(migrateTakoNames(deps)?.failed).toEqual([]);
  expect(store.bot(bot.id)?.soul).toBe("Use tako_action.");
});

it("renames a saved command on a bot that has the most commands it may keep", () => {
  const { store, commandAllowlist, deps } = installation();
  const bot = store.createBot({ name: "Scout" }, { seedMessages: false });
  for (let index = 0; index < 199; index++) commandAllowlist.add(bot.id, { command: `echo ${index}`, cwd: DATA_DIR, providerInstanceId: "claude" });
  commandAllowlist.add(bot.id, { command: "duskbot doctor", cwd: DATA_DIR, providerInstanceId: "claude" });

  expect(migrateTakoNames(deps)?.failed).toEqual([]);
  const commands = commandAllowlist.list(bot.id).map((rule) => rule.command);
  expect(commands).toHaveLength(200);
  expect(commands).toContain("tako doctor");
  expect(commands).not.toContain("duskbot doctor");
});

it("leaves a MEMORY.md that is a symlink as it is and says so", () => {
  const { store, deps } = installation();
  const bot = store.createBot({ name: "Scout" }, { seedMessages: false });
  const elsewhere = join(DATA_DIR, "elsewhere.md");
  writeFileSync(elsewhere, "- Rename bots with dusk_action\n");
  mkdirSync(workspaceDir(bot.id), { recursive: true });
  rmSync(join(workspaceDir(bot.id), "MEMORY.md"), { force: true });
  symlinkSync(elsewhere, join(workspaceDir(bot.id), "MEMORY.md"));

  expect(migrateTakoNames(deps)?.left).toContain("Scout: MEMORY.md is a symlink");
  expect(readFileSync(elsewhere, "utf8")).toBe("- Rename bots with dusk_action\n");
});

it("renames the program in a saved command or permission rule, and never an argument that has an old name", () => {
  const { store, commandAllowlist, deps } = installation();
  const bot = store.createBot({ name: "Scout" }, { seedMessages: false });
  const program = commandAllowlist.add(bot.id, { command: "GH_TOKEN=x dusk-secret gh api user", cwd: DATA_DIR, providerInstanceId: "claude" });
  const argument = commandAllowlist.add(bot.id, { command: "git branch -d dusk-secret", cwd: DATA_DIR, providerInstanceId: "claude" });
  const quoted = commandAllowlist.add(bot.id, { command: 'A="hello dusk-secret world" echo ok', cwd: DATA_DIR, providerInstanceId: "claude" });
  const chained = commandAllowlist.add(bot.id, { command: "A=x;echo dusk-secret", cwd: DATA_DIR, providerInstanceId: "claude" });
  const settings = join(bot.cwd ?? workspaceDir(bot.id), ".claude", "settings.local.json");
  writeJson(settings, { permissions: {
    allow: ["Bash(git branch -d dusk-secret)", "Bash(dusk-secret.cmd:*)", "Bash(A=1 duskbot doctor)", "manage_dusk", "mcp__agents__dusk_action"],
    deny: ["Bash(echo dusk_action)", "Bash(A='x duskbot' duskbot doctor)", "Bash(A=x;echo duskbot doctor)"],
  } });

  const report = migrateTakoNames(deps);
  expect(report?.failed).toEqual([]);
  expect(commandAllowlist.list(bot.id).map((rule) => [rule.id, rule.command])).toEqual([
    [program.id, "GH_TOKEN=x tako-secret gh api user"], [argument.id, "git branch -d dusk-secret"], [quoted.id, 'A="hello dusk-secret world" echo ok'], [chained.id, "A=x;echo dusk-secret"],
  ]);
  expect(readJson(settings)).toEqual({ permissions: {
    allow: ["Bash(git branch -d dusk-secret)", "Bash(tako-secret.cmd:*)", "Bash(A=1 tako doctor)", "manage_tako", "mcp__agents__tako_action"],
    deny: ["Bash(echo dusk_action)", "Bash(A='x duskbot' duskbot doctor)", "Bash(A=x;echo duskbot doctor)"],
  } });
  expect(report?.left).toEqual([
    `Scout: allowed command ${argument.id} still has an old name`,
    `Scout: allowed command ${quoted.id} still has an old name`,
    `Scout: allowed command ${chained.id} still has an old name`,
    `Scout: engine settings: ${settings}: permissions.allow[0] still has an old name`,
    `Scout: engine settings: ${settings}: permissions.deny[0] still has an old name`,
    `Scout: engine settings: ${settings}: permissions.deny[1] still has an old name`,
    `Scout: engine settings: ${settings}: permissions.deny[2] still has an old name`,
  ]);
});

it("renames a bare program rule in a settings file that has nothing else of the old names", () => {
  const { store, deps } = installation();
  const bot = store.createBot({ name: "Scout" }, { seedMessages: false });
  const folder = bot.cwd ?? workspaceDir(bot.id);
  const shared = join(folder, ".claude", "settings.json");
  const local = join(folder, ".claude", "settings.local.json");
  writeJson(shared, { permissions: { deny: ["Bash(duskbot:*)"] } });
  writeJson(local, { permissions: { allow: ["Bash(duskbot)", "Bash(duskbot.cmd:*)", "Bash(git branch -d duskbot)"] } });

  const report = migrateTakoNames(deps);
  expect(report?.failed).toEqual([]);
  expect(readJson(shared)).toEqual({ permissions: { deny: ["Bash(tako:*)"] } });
  expect(readJson(local)).toEqual({ permissions: { allow: ["Bash(tako)", "Bash(tako.cmd:*)", "Bash(git branch -d duskbot)"] } });
  expect(report?.left).toEqual([`Scout: engine settings: ${local}: permissions.allow[2] still has an old name`]);
});

it("skips a symlinked memory topic and never opens a memory topic or log that is not a file", () => {
  const { store, deps } = installation();
  const bot = store.createBot({ name: "Scout" }, { seedMessages: false });
  const elsewhere = join(DATA_DIR, "elsewhere.md");
  writeFileSync(elsewhere, "- manage_dusk shows the settings\n");
  mkdirSync(join(workspaceDir(bot.id), "memory", MEMORY_LOG_DIR), { recursive: true });
  const topic = join(workspaceDir(bot.id), "memory", "app.md");
  symlinkSync(elsewhere, topic);
  symlinkSync(join(DATA_DIR, "gone.md"), join(workspaceDir(bot.id), "memory", "gone.md"));
  execFileSync("mkfifo", [join(workspaceDir(bot.id), "memory", "notes.md")]);
  execFileSync("mkfifo", [join(workspaceDir(bot.id), "memory", MEMORY_LOG_DIR, "2026-11-03.md")]);

  const report = migrateTakoNames(deps);
  expect(report?.left).toEqual(expect.arrayContaining(["Scout: memory/app.md is a symlink", "Scout: memory/gone.md is a symlink"]));
  expect(report?.failed).toEqual(["Scout: memory/notes.md: it is not a file", "Scout: memory log 2026-11-03.md: it is not a file"]);
  expect(lstatSync(topic).isSymbolicLink()).toBe(true);
  expect(readFileSync(elsewhere, "utf8")).toBe("- manage_dusk shows the settings\n");
});

it("goes on past a conversation folder or a library skill it cannot list or read", () => {
  const { store, deps } = installation();
  const bot = store.createBot({ name: "Scout", soul: "Use dusk_action." }, { seedMessages: false });
  mkdirSync(TASK_WORKSPACES_DIR, { recursive: true });
  writeFileSync(join(TASK_WORKSPACES_DIR, bot.id), "");
  expect(installLibrarySkill({ name: "team-settings", instructions: skillMd("team-settings", "Use manage_dusk."), source: "test" })).not.toHaveProperty("error");
  expect(installLibrarySkill({ name: "team-notes", instructions: skillMd("team-notes", "Use manage_dusk."), source: "test" })).not.toHaveProperty("error");
  const blocked = join(DATA_DIR, "skills-library", "skills", "team-settings", "SKILL.md");
  rmSync(blocked);
  mkdirSync(blocked);

  let report: ReturnType<typeof migrateTakoNames> = null;
  expect(() => { report = migrateTakoNames(deps); }).not.toThrow();
  expect(report!.failed).toEqual([expect.stringMatching(/^Scout: conversation folders: ENOTDIR/), "library skill team-settings: it is not a file"]);
  expect(store.bot(bot.id)?.soul).toBe("Use tako_action.");
  expect(readLibrarySkillFile("team-notes")).toBe(skillMd("team-notes", "Use manage_tako."));
});

it("goes on past a file it cannot read, and finishes it on a later start", () => {
  const { store, routines, deps } = installation();
  const blocked = store.createBot({ name: "Scout" }, { seedMessages: false });
  const other = store.createBot({ name: "Wren", soul: "Use dusk_action." }, { seedMessages: false });
  const routine = routines.create({ name: "Morning", prompt: "Check it with manage_dusk.", botId: other.id, schedule: { type: "daily", time: "09:00", weekdays: [1] } });
  const memory = join(workspaceDir(blocked.id), "MEMORY.md");
  rmSync(memory, { recursive: true, force: true });
  mkdirSync(memory, { recursive: true });

  let first: ReturnType<typeof migrateTakoNames> = null;
  expect(() => { first = migrateTakoNames({ ...deps, now: new Date(Date.UTC(2026, 11, 20)) }); }).not.toThrow();
  expect(first!.failed).toEqual(["Scout: MEMORY.md: it is not a file"]);
  expect(store.bot(other.id)?.soul).toBe("Use tako_action.");
  expect(routines.listRoutines().find((one) => one.id === routine.id)?.prompt).toBe("Check it with manage_tako.");
  expect(existsSync(join(DATA_DIR, TAKO_NAMES_MARKER))).toBe(false);

  rmSync(memory, { recursive: true });
  writeFileSync(memory, "- Rename bots with dusk_action\n");
  expect(migrateTakoNames({ ...deps, now: new Date(Date.UTC(2026, 11, 21)) })?.failed).toEqual([]);
  expect(readFileSync(memory, "utf8")).toContain("Rename bots with tako_action");
  expect(existsSync(join(DATA_DIR, TAKO_NAMES_MARKER))).toBe(true);
});

it("records a library index it cannot read as failed and writes no marker", () => {
  const { store, deps } = installation();
  store.createBot({ name: "Scout" }, { seedMessages: false });
  expect(installLibrarySkill({ name: "team-settings", instructions: skillMd("team-settings", "Use manage_dusk."), source: "test" })).not.toHaveProperty("error");
  const index = join(DATA_DIR, "skills-library", "index.json");
  rmSync(index);
  mkdirSync(index);

  expect(migrateTakoNames(deps)?.failed).toEqual(["library index: it is not a file"]);
  expect(existsSync(join(DATA_DIR, TAKO_NAMES_MARKER))).toBe(false);
});
