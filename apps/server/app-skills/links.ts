import { lstatSync, mkdirSync, readdirSync, readlinkSync, rmdirSync, symlinkSync, unlinkSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

import { isSkillName } from "../../../packages/shared/skill-md.ts";
import { DATA_DIR } from "../config.ts";
import { ensureTaskWorkspace, workspaceDir } from "../workspace.ts";
import { APP_SKILLS_DIR } from "./files.ts";

/** Where the engines look for a folder's own skills. */
const ENGINE_FOLDERS = [".claude/skills", ".agents/skills", ".grok/skills"];

const inside = (root: string, path: string) => {
  const rel = relative(root, path);
  return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
};

/** The link's text, never followed; null for anything that is not a link. */
export function linkTarget(path: string): string | null {
  try {
    return lstatSync(path).isSymbolicLink() ? resolve(dirname(path), readlinkSync(path).replace(/^\\\\\?\\/, "")) : null;
  } catch {
    return null;
  }
}

/** The app's own links: into the list, or into a place skills were kept before it. */
export function linksIntoApp(path: string): boolean {
  const target = linkTarget(path);
  return target !== null && ([APP_SKILLS_DIR, join(DATA_DIR, "imported-skills"), join(DATA_DIR, "skills-library")].some((root) => inside(root, target))
    || /^workspaces[\\/][^\\/]+[\\/]skills[\\/]/.test(relative(DATA_DIR, target)));
}

/** Each level a real folder, never followed through a link. */
function realFolder(root: string, path: string, create: boolean): string | null {
  let at = root;
  for (const part of path.split("/")) {
    at = join(at, part);
    if (create && !lstatSync(at, { throwIfNoEntry: false })) mkdirSync(at, { mode: 0o700 });
    if (!lstatSync(at, { throwIfNoEntry: false })?.isDirectory()) return null;
  }
  return at;
}

export function removeLink(path: string): void {
  try {
    unlinkSync(path);
  } catch {
    // A Windows junction is removed as a folder.
    rmdirSync(path);
  }
}

export interface LinkedSkill {
  name: string;
  folder: string;
}

/** Links `skills` into the folder's own skill folders and takes out the app's links it no longer wants. A name anything
 * else holds is left alone. */
export function linkSkills(folder: string, skills: readonly LinkedSkill[]): void {
  for (const path of ENGINE_FOLDERS) {
    const dir = realFolder(folder, path, skills.length > 0);
    if (!dir) continue;
    const wanted = new Map(skills.map((skill) => [skill.name, resolve(skill.folder)]));
    for (const name of readdirSync(dir).filter(isSkillName)) {
      const link = join(dir, name);
      if (linkTarget(link) !== wanted.get(name) && linksIntoApp(link)) removeLink(link);
      else wanted.delete(name);
    }
    for (const [name, target] of wanted) symlinkSync(target, join(dir, name), process.platform === "win32" ? "junction" : "dir");
  }
}

/** A failed link only loses an engine's own listing; the prompt still names the skills. */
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
