import { createHash } from "node:crypto";
import { copyFileSync, existsSync, lstatSync, mkdirSync, readdirSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative } from "node:path";

import { writeFileAtomic } from "./atomic.ts";
import type { CommandAllowlistStore } from "./command-allowlist.ts";
import { localSettingsFolder } from "./drivers/claude-tool-search.ts";
import { HEADLESS_VERBS } from "./headless/args.ts";
import { aboutOwner } from "./memory-facts.ts";
import { botScope, factsIn, libraryFactRows, reviseFactText, userScope } from "./memory-library.ts";
import type { RoutineManager } from "./routines.ts";
import { SECRET_RUN_COMMAND } from "./secret-run-command.ts";
import { readSelfUpdate } from "./self-update-state.ts";
import { readSkillLibraryIndexState, skillsLibraryRoot, updateLibrarySkill } from "./skill-library.ts";
import { applyStagedSkillWrite, listSkills, listStagedSkillWrites, readSkillFile, readSkillReferences, rejectStagedSkillWrite, stageSkillWrite, type StagedSkillWrite } from "./skills.ts";
import type { Store } from "./store.ts";
import type { WebhookManager } from "./webhooks.ts";
import { isMemoryTopicName, listMemoryLogs, MEMORY_LOG_DIR, TASK_WORKSPACES_DIR, workspaceDir, writeMemoryFile, writeMemoryTopic } from "./workspace.ts";

export const TAKO_NAMES_MARKER = "tako-names.json";
export const TAKO_NAMES_BACKUP_DIR = "tako-names-backup";

const CLI_VERBS = [...HEADLESS_VERBS, "setup", "start", "serve", "pair", "push", "sessions", "status", "service", "browser", "help", "vps", "update", "version", "sentinel", "free-backup"];
const OLD_TOOL = /(?:(?<![\w/\\])|(?<=__))(?:dusk_action|manage_dusk)(?![\w/\\]|\.\w)/g;
const NEW_TOOL: Record<string, string> = { dusk_action: "tako_action", manage_dusk: "manage_tako" };
const OLD_SECRET_RUN = /(?<![\w./\\@-])dusk-secret(\.cmd)?(?![\w/\\-]|\.\w)/g;
const OLD_CLI = new RegExp(`(?<![\\w./\\\\@-])duskbot(\\.cmd)?(?=[ \\t]+(?:${CLI_VERBS.join("|")})(?![\\w/\\\\-]|\\.\\w))`, "g");
const OLD_EXECUTABLE = /^((?:[A-Za-z_]\w*=[\w./:@%+,-]*[ \t]+)*)(dusk-secret|duskbot)(\.cmd)?(?=$|[\s:])/;
const NEW_EXECUTABLE: Record<string, string> = { "dusk-secret": SECRET_RUN_COMMAND, duskbot: "tako" };
const OLD_TOOL_RULE = /^((?:mcp__[\w-]+__)?)(dusk_action|manage_dusk)$/;
const OLD_NAME = /(?<![\w-])(?:dusk-secret|duskbot|dusk_action|manage_dusk)(?![\w-])/;

export function withTakoNames(text: string): string {
  return text.replace(OLD_TOOL, (name) => NEW_TOOL[name]!).replace(OLD_CLI, "tako$1").replace(OLD_SECRET_RUN, `${SECRET_RUN_COMMAND}$1`);
}

function withTakoExecutable(command: string): string {
  return command.replace(OLD_EXECUTABLE, (_all, env: string, name: string, cmd = "") => `${env}${NEW_EXECUTABLE[name]}${cmd}`);
}

function withTakoRule(rule: string): string {
  const bash = /^Bash\(([\s\S]*)\)$/.exec(rule);
  if (bash) return `Bash(${withTakoExecutable(bash[1]!)})`;
  return rule.replace(OLD_TOOL_RULE, (_all, prefix: string, name: string) => `${prefix}${NEW_TOOL[name]}`);
}

type JsonField = readonly string[];
type Rename = (text: string) => string;

const CONFIG_FIELDS: readonly JsonField[] = [["profile", "aboutMe"], ["newBotDefaults", "profile", "toolScope", "allow"], ["newBotDefaults", "profile", "toolScope", "deny"]];
const ENGINE_SETTINGS_FIELDS: readonly JsonField[] = [["permissions", "allow"], ["permissions", "deny"], ["permissions", "ask"]];

function withTakoNamesAt(value: unknown, [key, ...rest]: JsonField, rename: Rename): unknown {
  if (key === undefined) {
    if (typeof value === "string") return rename(value);
    return Array.isArray(value) ? value.map((item) => typeof item === "string" ? rename(item) : item) : value;
  }
  if (!value || typeof value !== "object" || Array.isArray(value) || !(key in value)) return value;
  return { ...value, [key]: withTakoNamesAt((value as Record<string, unknown>)[key], rest, rename) };
}

function entriesAt(value: unknown, field: JsonField): Array<[string, string]> {
  const at = field.reduce<unknown>((inside, key) => inside && typeof inside === "object" && !Array.isArray(inside) ? (inside as Record<string, unknown>)[key] : undefined, value);
  const name = field.join(".");
  if (typeof at === "string") return [[name, at]];
  return Array.isArray(at) ? at.flatMap((item, index): Array<[string, string]> => typeof item === "string" ? [[`${name}[${index}]`, item]] : []) : [];
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export interface TakoNamesDeps {
  dataDir: string;
  version: string;
  store: Pick<Store, "bots" | "setSoul" | "patchBot">;
  routines: Pick<RoutineManager, "listRoutines" | "update">;
  webhooks: Pick<WebhookManager, "list" | "update">;
  commandAllowlist: Pick<CommandAllowlistStore, "list" | "replace">;
  reloadConfig: () => void;
  now?: Date;
  home?: string;
}

export interface TakoNamesReport {
  at: number;
  backup: string;
  changed: string[];
  left: string[];
  failed: string[];
}

export function migrateTakoNames(deps: TakoNamesDeps): TakoNamesReport | null {
  const marker = join(deps.dataDir, TAKO_NAMES_MARKER);
  if (existsSync(marker)) return null;
  const update = readSelfUpdate(deps.dataDir);
  if (update.pending || update.refused.includes(deps.version)) return null;
  const now = deps.now ?? new Date();
  const backups = join(deps.dataDir, TAKO_NAMES_BACKUP_DIR);
  const backup = join(backups, now.toISOString().replace(/[:.]/g, "-"));
  const report: TakoNamesReport = { at: now.getTime(), backup, changed: [], left: [], failed: [] };
  const insideBackup = (file: string) => {
    const inside = relative(deps.dataDir, file);
    return inside.startsWith("..") || isAbsolute(inside) ? join("outside", file.replace(/^[A-Za-z]:/, "")) : inside;
  };
  const kept = new Set<string>();
  const keep = (file: string) => {
    if (kept.has(file) || !existsSync(file)) return;
    const target = join(backup, insideBackup(file));
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    copyFileSync(file, target);
    kept.add(file);
  };
  const keepText = (inside: string, text: string) => {
    const target = join(backup, inside);
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    writeFileAtomic(target, text, { mode: 0o600 });
  };
  const earlierCopy = (file: string, sha: string, current: string): string | null => {
    const runs = existsSync(backups) ? readdirSync(backups) : [];
    for (const run of runs) {
      const copy = join(backups, run, insideBackup(file));
      if (!existsSync(copy)) continue;
      const text = readFileSync(copy, "utf8");
      if (sha256(text) === sha && withTakoNames(text) === current) return text;
    }
    return null;
  };
  const step = (what: string, files: string[], change: () => void) => {
    try {
      files.forEach(keep);
      change();
      report.changed.push(what);
    } catch (error) {
      report.failed.push(`${what}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const guarded = (what: string, run: () => void) => {
    try {
      run();
    } catch (error) {
      report.failed.push(`${what}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };
  const readFile = (what: string, file: string): string | null => {
    const stat = lstatSync(file, { throwIfNoEntry: false });
    if (!stat) return null;
    if (stat.isSymbolicLink()) {
      report.left.push(`${what} is a symlink`);
      return null;
    }
    if (!stat.isFile()) throw new Error("it is not a file");
    return readFileSync(file, "utf8");
  };
  const renamed = (text: string | undefined | null) => (text ? withTakoNames(text) : text) !== text;
  const rewriteJson = (what: string, file: string, fields: readonly JsonField[], rename: Rename, after: () => void = () => {}) => guarded(`${what}: ${file}`, () => {
    const text = readFile(`${what}: ${file}`, file);
    if (text === null) return;
    let parsed: unknown;
    try { parsed = JSON.parse(text); } catch {
      if (OLD_NAME.test(text)) report.left.push(`${what}: ${file} is not valid JSON`);
      return;
    }
    const next = fields.reduce((value, field) => withTakoNamesAt(value, field, rename), parsed);
    for (const [entry, value] of fields.flatMap((field) => entriesAt(next, field))) {
      if (OLD_NAME.test(value)) report.left.push(`${what}: ${file}: ${entry} still has an old name`);
    }
    if (JSON.stringify(next) === JSON.stringify(parsed)) return;
    step(`${what}: ${file}`, [file], () => {
      writeFileAtomic(file, `${JSON.stringify(next, null, 2)}\n`, { mode: statSync(file).mode & 0o777 });
      after();
    });
  });

  rewriteJson("settings", join(deps.dataDir, "config.json"), CONFIG_FIELDS, withTakoNames, deps.reloadConfig);

  const botsFile = join(deps.dataDir, "bots.json");
  const home = deps.home ?? homedir();
  for (const bot of deps.store.bots) {
    if (renamed(bot.soul)) step(`${bot.name}: soul`, [botsFile, join(deps.dataDir, "bots", bot.id, "SOUL.md")], () => { deps.store.setSoul(bot.id, withTakoNames(bot.soul!)); });
    const scope = bot.toolScope;
    if (scope && [...(scope.allow ?? []), ...(scope.deny ?? [])].some(renamed)) {
      step(`${bot.name}: tool selection`, [botsFile], () => {
        deps.store.patchBot(bot.id, { toolScope: { ...(scope.allow ? { allow: scope.allow.map(withTakoNames) } : {}), ...(scope.deny ? { deny: scope.deny.map(withTakoNames) } : {}) } });
      });
    }
    for (const rule of deps.commandAllowlist.list(bot.id)) {
      const command = withTakoExecutable(rule.command);
      if (OLD_NAME.test(command)) report.left.push(`${bot.name}: allowed command ${rule.id} still has an old name`);
      if (command === rule.command) continue;
      step(`${bot.name}: allowed command ${rule.id}`, [join(deps.dataDir, "command-allowlist.json")], () => {
        deps.commandAllowlist.replace(bot.id, rule.id, { command, cwd: rule.cwd, providerInstanceId: rule.providerInstanceId });
      });
    }

    const folders = new Set([bot.cwd ?? workspaceDir(bot.id), ...(bot.tasks ?? []).flatMap((task) => task.cwd ? [task.cwd] : [])]);
    guarded(`${bot.name}: conversation folders`, () => {
      const taskFolders = join(TASK_WORKSPACES_DIR, bot.id);
      if (existsSync(taskFolders)) for (const name of readdirSync(taskFolders)) folders.add(join(taskFolders, name));
    });
    const settingsFiles = new Set([...folders].flatMap((folder) => [
      join(localSettingsFolder(folder, home), ".claude", "settings.local.json"),
      join(folder, ".claude", "settings.local.json"),
      join(folder, ".claude", "settings.json"),
    ]));
    for (const file of settingsFiles) rewriteJson(`${bot.name}: engine settings`, file, ENGINE_SETTINGS_FIELDS, withTakoRule);

    guarded(`${bot.name}: MEMORY.md`, () => {
      const memory = join(workspaceDir(bot.id), "MEMORY.md");
      const text = readFile(`${bot.name}: MEMORY.md`, memory);
      if (renamed(text)) step(`${bot.name}: MEMORY.md`, [memory], () => writeMemoryFile(bot.id, withTakoNames(text!)));
    });
    guarded(`${bot.name}: memory`, () => {
      const topics = join(workspaceDir(bot.id), "memory");
      for (const name of existsSync(topics) ? readdirSync(topics).filter(isMemoryTopicName) : []) {
        guarded(`${bot.name}: memory/${name}`, () => {
          const file = join(topics, name);
          const text = readFile(`${bot.name}: memory/${name}`, file);
          if (renamed(text)) step(`${bot.name}: memory/${name}`, [file], () => writeMemoryTopic(bot.id, name, withTakoNames(text!)));
        });
      }
      for (const name of listMemoryLogs(bot.id)) {
        guarded(`${bot.name}: memory log ${name}`, () => {
          if (renamed(readFile(`${bot.name}: memory log ${name}`, join(workspaceDir(bot.id), "memory", MEMORY_LOG_DIR, name)))) report.left.push(`${bot.name}: memory log ${name} (history)`);
        });
      }
    });

    const skillState = join(deps.dataDir, "skill-state", bot.id);
    const pending = listStagedSkillWrites(bot.id);
    const stageRecord = (skill: string) => join("skills", bot.id, skill, "stage.json");
    const stagedByUs = (skill: string, write: StagedSkillWrite) => (existsSync(backups) ? readdirSync(backups) : []).some((run) => {
      try {
        const record = JSON.parse(readFileSync(join(backups, run, stageRecord(skill)), "utf8")) as { stageId?: unknown; files?: unknown };
        return record.stageId === write.id && JSON.stringify(record.files) === JSON.stringify(write.files);
      } catch {
        return false;
      }
    });
    for (const skill of listSkills(bot.id)) {
      const text = readSkillFile(bot.id, skill.name);
      const references = readSkillReferences(bot.id, skill.name) ?? [];
      const changedReferences = references.filter((file) => renamed(file.content));
      const waiting = pending.find((write) => write.name === skill.name);
      if (!renamed(text) && !changedReferences.length) {
        if (waiting?.files.some((file) => renamed(file.content))) report.left.push(`${bot.name}: skill ${skill.name} (an update waiting for approval still has old names)`);
        continue;
      }
      if (!skill.editable) {
        report.left.push(`${bot.name}: skill ${skill.name} (imported)`);
        continue;
      }
      const skillMd = withTakoNames(text!);
      if (waiting && !stagedByUs(skill.name, waiting)) {
        report.left.push(`${bot.name}: skill ${skill.name} (an update is waiting for approval)`);
        continue;
      }
      step(`${bot.name}: skill ${skill.name}`, [join(skillState, "skills.json"), join(skillState, "staged.json")], () => {
        keepText(join("skills", bot.id, skill.name, "SKILL.md"), text!);
        for (const file of changedReferences) keepText(join("skills", bot.id, skill.name, file.path), file.content);
        const staged = waiting ?? stageSkillWrite(bot.id, {
          action: "update", targetName: skill.name, source: skill.source,
          files: [{ path: "SKILL.md", content: skillMd }, ...changedReferences.map((file) => ({ path: file.path, content: withTakoNames(file.content) }))],
        });
        if ("error" in staged) throw new Error(staged.error);
        if (!waiting) keepText(stageRecord(skill.name), `${JSON.stringify({ stageId: staged.id, files: staged.files }, null, 2)}\n`);
        const applied = applyStagedSkillWrite(bot.id, staged.id, { expectedSha256: staged.sha256, expectedReferencesSha256: staged.referencesSha256 ?? null });
        if ("error" in applied) {
          rejectStagedSkillWrite(bot.id, staged.id);
          throw new Error(applied.error);
        }
      });
    }
    for (const write of pending) {
      if (write.action === "create" && write.files.some((file) => renamed(file.content))) report.left.push(`${bot.name}: skill ${write.name} (a new skill waiting for approval has old names)`);
    }
  }

  const library = skillsLibraryRoot(deps.dataDir);
  guarded("library index", () => {
    if (readFile("library index", join(library, "index.json")) === null) return;
    const read = readSkillLibraryIndexState(library);
    if ("error" in read) throw new Error(read.error);
    for (const entry of Object.values(read.index)) {
      guarded(`library skill ${entry.name}`, () => {
        const file = join(library, "skills", entry.name, "SKILL.md");
        const onDisk = readFile(`library skill ${entry.name}`, file);
        const listed = onDisk !== null && sha256(onDisk) === entry.sha256 ? onDisk : null;
        const original = listed ?? (onDisk === null ? null : earlierCopy(file, entry.sha256, onDisk));
        if (original === null) {
          if (renamed(onDisk)) report.left.push(`library skill ${entry.name} (its SKILL.md no longer matches the library index)`);
          return;
        }
        if (!renamed(original)) return;
        step(`library skill ${entry.name}`, [join(library, "index.json"), file], () => {
          if (listed === null) writeFileAtomic(file, original, { mode: 0o600 });
          const updated = updateLibrarySkill({ name: entry.name, instructions: withTakoNames(original), expectSha256: entry.sha256, root: library });
          if ("error" in updated) throw new Error(updated.error);
          if ("stale" in updated) throw new Error("it changed while it was read");
        });
      });
    }
  });

  const notes = factsIn([...deps.store.bots.map((bot) => botScope(bot.id)), userScope(aboutOwner())], ["live", "history", "quarantine"]).filter((fact) => renamed(fact.text));
  if (notes.length) {
    step(`${notes.length} memory notes`, [], () => {
      keepText("memory-notes.json", `${JSON.stringify(libraryFactRows(notes.map((note) => note.id)), null, 2)}\n`);
      for (const note of notes) reviseFactText(note.id, withTakoNames(note.text));
    });
  }

  const routinesFile = join(deps.dataDir, "routines.json");
  for (const routine of deps.routines.listRoutines()) {
    if (renamed(routine.prompt)) step(`routine ${routine.name}`, [routinesFile], () => { deps.routines.update(routine.id, { prompt: withTakoNames(routine.prompt) }); });
  }
  const webhooksFile = join(deps.dataDir, "webhooks.json");
  for (const webhook of deps.webhooks.list()) {
    if (renamed(webhook.prompt)) step(`webhook ${webhook.name}`, [webhooksFile], () => { deps.webhooks.update(webhook.id, { prompt: withTakoNames(webhook.prompt) }); });
  }

  if (!report.failed.length) writeFileAtomic(marker, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
  return report;
}
