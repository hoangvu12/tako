import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, join, relative } from "node:path";

import { writeFileAtomic } from "./atomic.ts";
import type { CommandAllowlistStore } from "./command-allowlist.ts";
import { HEADLESS_VERBS } from "./headless/args.ts";
import { aboutOwner } from "./memory-facts.ts";
import { botScope, factsIn, inLibraryTransaction, personForgets, restoreFact, userScope, type LibraryFact } from "./memory-library.ts";
import type { RoutineManager } from "./routines.ts";
import { readLibrarySkillFile, readSkillLibraryIndex, skillsLibraryRoot, updateLibrarySkill } from "./skill-library.ts";
import { applyStagedSkillWrite, listSkills, readSkillFile, rejectStagedSkillWrite, stageSkillWrite } from "./skills.ts";
import type { Store } from "./store.ts";
import type { WebhookManager } from "./webhooks.ts";
import { listMemoryTopics, readMemoryTopic, workspaceDir, writeMemoryFile, writeMemoryTopic } from "./workspace.ts";

export const TAKO_NAMES_MARKER = "tako-names.json";
export const TAKO_NAMES_BACKUP_DIR = "tako-names-backup";

const CLI_VERBS = [...HEADLESS_VERBS, "setup", "start", "serve", "pair", "push", "sessions", "status", "service", "browser", "help", "vps", "update", "version", "sentinel", "free-backup"];
const OLD_TOOL = /(?:(?<!\w)|(?<=__))(?:dusk_action|manage_dusk)(?!\w)/g;
const NEW_TOOL: Record<string, string> = { dusk_action: "tako_action", manage_dusk: "manage_tako" };
const OLD_CLI = new RegExp(`(?<![\\w./@-])duskbot(?= (?:${CLI_VERBS.join("|")})(?![\\w-]))`, "g");

export function withTakoNames(text: string): string {
  return text.replace(OLD_TOOL, (name) => NEW_TOOL[name]!).replace(OLD_CLI, "tako");
}

export interface TakoNamesDeps {
  dataDir: string;
  store: Pick<Store, "bots" | "setSoul" | "patchBot">;
  routines: Pick<RoutineManager, "listRoutines" | "update">;
  webhooks: Pick<WebhookManager, "list" | "update">;
  commandAllowlist: Pick<CommandAllowlistStore, "list" | "add" | "remove">;
  reloadConfig: () => void;
  now?: Date;
}

export interface TakoNamesReport {
  at: number;
  backup: string;
  changed: string[];
  failed: string[];
}

export function migrateTakoNames(deps: TakoNamesDeps): TakoNamesReport | null {
  const marker = join(deps.dataDir, TAKO_NAMES_MARKER);
  if (existsSync(marker)) return null;
  const now = deps.now ?? new Date();
  const backup = join(deps.dataDir, TAKO_NAMES_BACKUP_DIR, now.toISOString().replace(/[:.]/g, "-"));
  const report: TakoNamesReport = { at: now.getTime(), backup, changed: [], failed: [] };
  const kept = new Set<string>();
  const keep = (file: string) => {
    if (kept.has(file) || !existsSync(file)) return;
    kept.add(file);
    const inside = relative(deps.dataDir, file);
    const target = join(backup, inside.startsWith("..") || isAbsolute(inside) ? join("outside", file.replace(/^[A-Za-z]:/, "")) : inside);
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    copyFileSync(file, target);
  };
  const keepText = (inside: string, text: string) => {
    const target = join(backup, inside);
    mkdirSync(dirname(target), { recursive: true, mode: 0o700 });
    writeFileAtomic(target, text, { mode: 0o600 });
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
  const renamed = (text: string | undefined | null) => (text ? withTakoNames(text) : text) !== text;

  const configFile = join(deps.dataDir, "config.json");
  if (existsSync(configFile) && renamed(readFileSync(configFile, "utf8"))) {
    step("config.json", [configFile], () => {
      writeFileAtomic(configFile, withTakoNames(readFileSync(configFile, "utf8")), { mode: 0o600 });
      deps.reloadConfig();
    });
  }

  const botsFile = join(deps.dataDir, "bots.json");
  for (const bot of deps.store.bots) {
    if (renamed(bot.soul)) step(`${bot.name}: soul`, [botsFile, join(deps.dataDir, "bots", bot.id, "SOUL.md")], () => { deps.store.setSoul(bot.id, withTakoNames(bot.soul!)); });
    const scope = bot.toolScope;
    if (scope && [...(scope.allow ?? []), ...(scope.deny ?? [])].some(renamed)) {
      step(`${bot.name}: tool selection`, [botsFile], () => {
        deps.store.patchBot(bot.id, { toolScope: { ...(scope.allow ? { allow: scope.allow.map(withTakoNames) } : {}), ...(scope.deny ? { deny: scope.deny.map(withTakoNames) } : {}) } });
      });
    }
    for (const rule of deps.commandAllowlist.list(bot.id)) {
      if (!renamed(rule.command)) continue;
      step(`${bot.name}: allowed command ${rule.id}`, [join(deps.dataDir, "command-allowlist.json")], () => {
        deps.commandAllowlist.add(bot.id, { command: withTakoNames(rule.command), cwd: rule.cwd, providerInstanceId: rule.providerInstanceId });
        deps.commandAllowlist.remove(bot.id, rule.id);
      });
    }
    const settingsDir = join(bot.cwd ?? workspaceDir(bot.id), ".claude");
    for (const name of ["settings.json", "settings.local.json"]) {
      const file = join(settingsDir, name);
      if (existsSync(file) && renamed(readFileSync(file, "utf8"))) {
        step(`${bot.name}: ${file}`, [file], () => writeFileSync(file, withTakoNames(readFileSync(file, "utf8"))));
      }
    }
    const memory = join(workspaceDir(bot.id), "MEMORY.md");
    if (existsSync(memory) && renamed(readFileSync(memory, "utf8"))) {
      step(`${bot.name}: MEMORY.md`, [memory], () => writeMemoryFile(bot.id, withTakoNames(readFileSync(memory, "utf8"))));
    }
    for (const { name } of listMemoryTopics(bot.id)) {
      const text = readMemoryTopic(bot.id, name);
      if (renamed(text)) step(`${bot.name}: memory/${name}`, [join(workspaceDir(bot.id), "memory", name)], () => writeMemoryTopic(bot.id, name, withTakoNames(text!)));
    }
    for (const skill of listSkills(bot.id)) {
      const text = readSkillFile(bot.id, skill.name);
      if (!renamed(text)) continue;
      step(`${bot.name}: skill ${skill.name}`, [], () => {
        keepText(join("skills", bot.id, skill.name, "SKILL.md"), text!);
        const staged = stageSkillWrite(bot.id, { action: "update", targetName: skill.name, files: [{ path: "SKILL.md", content: withTakoNames(text!) }], source: skill.source });
        if ("error" in staged) throw new Error(staged.error);
        const applied = applyStagedSkillWrite(bot.id, staged.id, { expectedSha256: staged.sha256 });
        if ("error" in applied) {
          rejectStagedSkillWrite(bot.id, staged.id);
          throw new Error(applied.error);
        }
      });
    }
  }

  const library = skillsLibraryRoot();
  for (const entry of Object.values(readSkillLibraryIndex(library))) {
    const text = readLibrarySkillFile(entry.name, library);
    if (!renamed(text)) continue;
    step(`library skill ${entry.name}`, [join(library, "skills", entry.name, "SKILL.md")], () => {
      const updated = updateLibrarySkill({ name: entry.name, instructions: withTakoNames(text!), expectSha256: entry.sha256, root: library });
      if ("error" in updated) throw new Error(updated.error);
      if ("stale" in updated) throw new Error("it changed while it was read");
    });
  }

  const facts = factsIn([...deps.store.bots.map((bot) => botScope(bot.id)), userScope(aboutOwner())], ["live", "history", "quarantine"]).filter((fact) => renamed(fact.text));
  if (facts.length) {
    step(`${facts.length} memory notes`, [], () => {
      keepText("memory-notes.json", `${JSON.stringify(facts, null, 2)}\n`);
      inLibraryTransaction(() => {
        for (const fact of facts) {
          personForgets([fact.scope], fact.id);
          restoreFact({ ...fact, text: withTakoNames(fact.text) } satisfies LibraryFact);
        }
      });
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

  writeFileAtomic(marker, `${JSON.stringify(report, null, 2)}\n`, { mode: 0o600 });
  return report;
}
