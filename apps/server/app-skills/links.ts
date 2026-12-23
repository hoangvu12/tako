import { lstatSync, mkdirSync, readdirSync, readlinkSync, symlinkSync, unlinkSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

import { isSkillName } from "../../../packages/shared/skill-md.ts";
import { DATA_DIR } from "../config.ts";
import { ensureTaskWorkspace, workspaceDir } from "../workspace.ts";
import { APP_SKILLS_DIR } from "./files.ts";

const ENGINE_FOLDERS = [".claude/skills", ".agents/skills", ".grok/skills"];

const inside = (root: string, path: string) => {
  const rel = relative(root, path);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
};

export function linkTarget(path: string): string | null {
  try {
    return lstatSync(path).isSymbolicLink() ? resolve(dirname(path), readlinkSync(path).replace(/^\\\\\?\\/, "")) : null;
  } catch {
    return null;
  }
}

const BEFORE_THE_LIST = [join(DATA_DIR, "imported-skills"), join(DATA_DIR, "skills-library")];
const BOT_SKILL_BEFORE_THE_LIST = /^workspaces[\\/][^\\/]+[\\/]skills[\\/]/;

export function linksIntoApp(path: string): boolean {
  const target = linkTarget(path);
  return target !== null && ([APP_SKILLS_DIR, ...BEFORE_THE_LIST].some((root) => inside(root, target)) || BOT_SKILL_BEFORE_THE_LIST.test(relative(DATA_DIR, target)));
}

function realFolder(root: string, path: string, create: boolean): string | null {
  let at = root;
  for (const part of path.split("/")) {
    at = join(at, part);
    if (create && !lstatSync(at, { throwIfNoEntry: false })) mkdirSync(at, { mode: 0o700 });
    if (!lstatSync(at, { throwIfNoEntry: false })?.isDirectory()) return null;
  }
  return at;
}

export interface LinkedSkill {
  name: string;
  folder: string;
}

export function linkSkills(folder: string, skills: readonly LinkedSkill[]): void {
  for (const path of ENGINE_FOLDERS) {
    const dir = realFolder(folder, path, skills.length > 0);
    if (!dir) continue;
    const wanted = new Map(skills.map((skill) => [skill.name, resolve(skill.folder)]));
    for (const name of readdirSync(dir).filter(isSkillName)) {
      const link = join(dir, name), alreadyLinked = linkTarget(link) === wanted.get(name), heldBySomethingElse = !linksIntoApp(link);
      if (alreadyLinked || heldBySomethingElse) wanted.delete(name);
      else unlinkSync(link);
    }
    for (const [name, target] of wanted) symlinkSync(target, join(dir, name), process.platform === "win32" ? "junction" : "dir");
  }
}

export function taskFolderWithSkills(botId: string, threadId: string, skills: readonly LinkedSkill[]): string {
  const folder = ensureTaskWorkspace(botId, threadId);
  try {
    linkSkills(folder, skills);
  } catch (error) {
    console.warn(`[skills] linking skills into the task folder failed: ${error instanceof Error ? error.message : String(error)}`);
  }
  return folder;
}

export const unlinkOldSkills = (botId: string): void => linkSkills(workspaceDir(botId), []);
