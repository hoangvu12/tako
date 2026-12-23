import { lstatSync, readdirSync, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve } from "node:path";

import { DESCRIPTION_MAX, isSkillName, readSkillFrontmatter, SKILL_FILE_MAX_BYTES } from "../../../packages/shared/skill-md.ts";
import { readFileNoFollow } from "./files.ts";
import { linksIntoApp } from "./links.ts";
import { personOnlyMark } from "./list.ts";

/** The engine of one turn, as far as which skill folders it loads by itself. */
export interface SkillEngine {
  driverKind: string;
  config?: unknown;
  environment?: Record<string, string | undefined>;
}

export interface ProjectSkill {
  name: string;
  description: string;
  folder: string;
  file: string;
  /** The skills folder it was found in. */
  source: string;
  personOnly?: true;
}

const exists = (path: string) => lstatSync(path, { throwIfNoEntry: false }) !== undefined;

/** From `cwd` up to the nearest git root, never the home folder, which holds the person's own skills. */
function foldersUpToRepo(cwd: string, home: string): string[] {
  const folders: string[] = [];
  for (let at = resolve(cwd); at !== resolve(home); at = dirname(at)) {
    folders.push(at);
    if (exists(join(at, ".git")) || dirname(at) === at) break;
  }
  return folders;
}

function readJsonObject(path: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const withHome = (path: string, home: string) => (path === "~" ? home : path.startsWith("~/") ? join(home, path.slice(2)) : path);

/** Pi (1.5.2) keeps its settings, skills and trust.json in PI_CODING_AGENT_DIR, else ~/.pi/agent. */
export function piAgentDir(env: Record<string, string | undefined>, home = homedir()): string {
  const configured = withHome(env.PI_CODING_AGENT_DIR ?? "", home);
  return isAbsolute(configured) ? configured : join(home, ".pi", "agent");
}

/** The `skills` paths of Pi's settings.json in `settingsDir`; its `!`, `+`, `-` and glob entries are left out. */
export function piSettingsSkillFolders(settingsDir: string, home = homedir()): string[] {
  const skills = readJsonObject(join(settingsDir, "settings.json"))?.skills;
  if (!Array.isArray(skills)) return [];
  return skills.flatMap((entry) =>
    typeof entry === "string" && entry.trim() && !/^[!+-]|[*?]/.test(entry.trim()) ? [resolve(settingsDir, withHome(entry.trim(), home))] : []);
}

/** Pi (1.5.2) cannot ask over RPC whether to trust a folder: it trusts one only by the nearest entry of its trust.json,
 * else by a defaultProjectTrust of "always". */
function piTrusts(cwd: string, agentDir: string): boolean {
  const trust = readJsonObject(join(agentDir, "trust.json"));
  for (let at = cwd; ; at = dirname(at)) {
    const decision = trust?.[at];
    if (typeof decision === "boolean") return decision;
    if (dirname(at) === at) break;
  }
  return readJsonObject(join(agentDir, "settings.json"))?.defaultProjectTrust === "always";
}

/** In a folder it trusts, Pi (1.5.2) loads the skills paths of `.pi/settings.json`, `.pi/skills`, and `.agents/skills` from
 * the folder and each one above it up to the nearest git root. */
export function piProjectSkillFolders(cwd: string, env: Record<string, string | undefined>, home = homedir()): string[] {
  const start = resolve(cwd);
  if (!piTrusts(start, piAgentDir(env, home))) return [];
  return [...piSettingsSkillFolders(join(start, ".pi"), home), join(start, ".pi", "skills"), ...foldersUpToRepo(start, home).map((folder) => join(folder, ".agents", "skills"))];
}

/** Claude Code (2.1.304) loads `.claude/skills` and Codex (0.179.0) `.agents/skills` from a turn's folder and each folder
 * above it, up to the nearest git root. */
function projectSkillFolders(engine: SkillEngine, cwd: string, home: string): string[] {
  if (engine.driverKind === "claudeAgent") return foldersUpToRepo(cwd, home).map((folder) => join(folder, ".claude", "skills"));
  if (engine.driverKind === "codex") return foldersUpToRepo(cwd, home).map((folder) => join(folder, ".agents", "skills"));
  if (engine.driverKind === "piAgent") return piProjectSkillFolders(cwd, { ...process.env, ...engine.environment }, home);
  return [];
}

/** A skill folder may be a link, as the engine follows it; SKILL.md itself must be a plain file of a skill's size. As in
 * Claude Code (2.1.304), the folder names the command, frontmatter is optional, and `user-invocable: false` keeps a
 * skill out of `/`. */
function readProjectSkill(root: string, name: string): ProjectSkill | null {
  const folder = join(root, name), file = join(folder, "SKILL.md");
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (!info?.isFile() || info.size > SKILL_FILE_MAX_BYTES) return null;
  const text = readFileNoFollow(file)?.toString("utf8");
  if (!text) return null;
  const frontmatter = readSkillFrontmatter(text);
  if (/^(?:false|no|off|0)$/i.test(frontmatter?.fields["user-invocable"] ?? "")) return null;
  const firstParagraph = (frontmatter?.body ?? text).trim().split(/\r?\n\s*\r?\n/)[0]!.replace(/\s+/g, " ");
  const description = (frontmatter?.fields.description || firstParagraph).slice(0, DESCRIPTION_MAX);
  return { name, description, folder, file, source: root, ...personOnlyMark(text) };
}

export function skillsIn(folders: readonly string[]): ProjectSkill[] {
  const seen = new Set<string>();
  return folders.flatMap((root) => {
    let names: string[] = [];
    try {
      names = readdirSync(root).filter(isSkillName).sort();
    } catch {}
    return names.flatMap((name) => {
      const skill = seen.has(name) ? null : readProjectSkill(root, name);
      if (!skill) return [];
      seen.add(name);
      return [skill];
    });
  });
}

/** The skills an engine loads by itself from the project it works in; the nearer folder wins a name. The app's own links
 * in a conversation's folder are not the project's. */
export const projectSkills = (engine: SkillEngine, cwd: string, home = homedir()): ProjectSkill[] =>
  skillsIn(projectSkillFolders(engine, cwd, home)).filter((skill) => !linksIntoApp(skill.folder));
