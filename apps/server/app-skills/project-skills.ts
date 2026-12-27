import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";

import { DESCRIPTION_MAX, isSkillName, readSkillFrontmatter, SKILL_FILE_MAX_BYTES } from "../../../packages/shared/skill-md.ts";
import { readFileNoFollow } from "./files.ts";
import { linksIntoApp } from "./links.ts";
import { personOnlyMark } from "./own-skills.ts";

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
  skillsFolder: string;
  personOnly?: true;
}

const hasGit = (folder: string) => lstatSync(join(folder, ".git"), { throwIfNoEntry: false }) !== undefined;

function foldersUpToRepo(cwd: string, home: string): string[] {
  const folders: string[] = [];
  for (let at = resolve(cwd); at !== resolve(home); at = dirname(at)) {
    folders.push(at);
    if (hasGit(at) || dirname(at) === at) break;
  }
  return folders;
}

function inRepo(folder: string): boolean {
  return hasGit(folder) || (dirname(folder) !== folder && inRepo(dirname(folder)));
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

const PI_PATTERN_ENTRY = /^[!+-]|[*?]/;

function piSettingsSkillFolders(settingsDir: string, home: string): string[] {
  const skills = readJsonObject(join(settingsDir, "settings.json"))?.skills;
  if (!Array.isArray(skills)) return [];
  return skills.flatMap((entry) =>
    typeof entry === "string" && entry.trim() && !PI_PATTERN_ENTRY.test(entry.trim()) ? [resolve(settingsDir, withHome(entry.trim(), home))] : []);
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
 * above it, up to the nearest git root. Outside a git repo Codex looks in the turn's folder only. */
function projectSkillFolders(engine: SkillEngine, cwd: string, home: string): string[] {
  if (engine.driverKind === "claudeAgent") return foldersUpToRepo(cwd, home).map((folder) => join(folder, ".claude", "skills"));
  if (engine.driverKind === "codex") return foldersUpToRepo(cwd, home).slice(0, inRepo(resolve(cwd)) ? undefined : 1).map((folder) => join(folder, ".agents", "skills"));
  if (engine.driverKind === "piAgent") return piProjectSkillFolders(cwd, { ...process.env, ...engine.environment }, home);
  return [];
}

/** As in Claude Code (2.1.304), the folder names the command, frontmatter is optional, and `user-invocable: false` keeps
 * a skill out of `/`. */
function readProjectSkill(folder: string): ProjectSkill | null {
  const name = basename(folder), file = join(folder, "SKILL.md");
  const info = lstatSync(file, { throwIfNoEntry: false });
  if (!info?.isFile() || info.size > SKILL_FILE_MAX_BYTES) return null;
  const text = readFileNoFollow(file)?.toString("utf8");
  if (!text) return null;
  const frontmatter = readSkillFrontmatter(text);
  if (/^(?:false|no|off|0)$/i.test(frontmatter?.fields["user-invocable"] ?? "")) return null;
  const firstParagraph = (frontmatter?.body ?? text).trim().split(/\r?\n\s*\r?\n/)[0]!.replace(/\s+/g, " ");
  const description = (frontmatter?.fields.description || firstParagraph).slice(0, DESCRIPTION_MAX);
  return { name, description, folder, file, skillsFolder: dirname(folder), ...personOnlyMark(text) };
}

function namesIn(folder: string): string[] {
  try {
    return readdirSync(folder).sort();
  } catch {
    return [];
  }
}

function realFolder(path: string): string | null {
  try {
    const real = realpathSync(path);
    return statSync(real).isDirectory() ? real : null;
  } catch {
    return null;
  }
}

/** Pi (1.11.0) looks for skills in every folder below, up to the first with a SKILL.md:
 * https://github.com/earendil-works/pi/blob/v1.11.0/packages/coding-agent/src/core/skills.ts#L173-L275 */
function piSkillsBelow(folder: string, seen = new Set<string>()): string[] {
  const real = realFolder(folder);
  if (!real || seen.has(real)) return [];
  seen.add(real);
  if (existsSync(join(folder, "SKILL.md"))) return [folder];
  return namesIn(folder).filter((name) => !name.startsWith(".") && name !== "node_modules").flatMap((name) => piSkillsBelow(join(folder, name), seen));
}

function skillsIn(engine: SkillEngine, roots: readonly string[]): ProjectSkill[] {
  const found = roots.flatMap((root) => (engine.driverKind === "piAgent" ? piSkillsBelow(root) : namesIn(root).map((name) => join(root, name))));
  const seen = new Set<string>();
  return found.filter((folder) => isSkillName(basename(folder))).flatMap((folder) => {
    const skill = seen.has(basename(folder)) ? null : readProjectSkill(folder);
    if (!skill) return [];
    seen.add(skill.name);
    return [skill];
  });
}

export function personalSkillFolders(engine: SkillEngine, home = homedir()): string[] {
  const env = { ...process.env, ...engine.environment }, shared = join(home, ".agents", "skills");
  if (engine.driverKind === "claudeAgent") return [join(home, ".claude", "skills")];
  if (engine.driverKind === "codex") return [join(env.CODEX_HOME && isAbsolute(env.CODEX_HOME) ? env.CODEX_HOME : join(home, ".codex"), "skills"), shared];
  if (engine.driverKind === "piAgent") return [join(piAgentDir(env, home), "skills"), ...piSettingsSkillFolders(piAgentDir(env, home), home), shared];
  return [];
}

export const personalSkills = (engine: SkillEngine, home = homedir()): ProjectSkill[] => skillsIn(engine, personalSkillFolders(engine, home));

export const projectSkills = (engine: SkillEngine, cwd: string, home = homedir()): ProjectSkill[] =>
  skillsIn(engine, projectSkillFolders(engine, cwd, home)).filter((skill) => !linksIntoApp(skill.folder));
