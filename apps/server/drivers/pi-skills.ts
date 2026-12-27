import { existsSync } from "node:fs";
import { basename, dirname } from "node:path";

import { personalSkillFolders, personalSkills } from "../app-skills/project-skills.ts";
import type { SendTurnInput } from "../contracts.ts";

/** Pi's flags (1.11.0) can only leave out all the skills it finds by itself, not one of them, and of two with one name it keeps
 * its own find over a `--skill`, and the first `--skill` over a later one:
 * https://github.com/earendil-works/pi/blob/v1.11.0/packages/coding-agent/src/core/resource-loader.ts#L645-L647 */
export function piSkillArgs(environment: Record<string, string | undefined>, { projectSkills = [], ownSkills, ownEngineSetup, engineSkills }: Pick<SendTurnInput, "projectSkills" | "ownSkills" | "ownEngineSetup" | "engineSkills">): string[] {
  if (ownEngineSetup) return [];
  const own = ownSkills?.folders ?? [], ownNames = new Set(own.map((folder) => basename(folder)));
  const given = (folders: readonly string[]) => folders.flatMap((folder) => ["--skill", folder]);
  const engine = { driverKind: "piAgent", environment }, personal = engineSkills ? personalSkills(engine) : [];
  const leavesOneOut = projectSkills.some((skill) => !skill.on) || [...personal, ...projectSkills].some((skill) => ownNames.has(skill.name));
  if (engineSkills && !leavesOneOut) return given(own);
  const project = projectSkills.filter((skill) => skill.on).map((skill) => dirname(skill.file));
  return ["--no-skills", ...given([...project, ...own, ...(engineSkills ? personalSkillFolders(engine).filter((folder) => existsSync(folder)) : [])])];
}
