import { join } from "node:path";

import { isSkillName, parseSkillMd, SKILL_FILE_MAX_BYTES } from "../../../packages/shared/skill-md.ts";
import { DATA_DIR } from "../config.ts";
import { textFilesBeside, type SetupMachine } from "../setup-import.ts";
import { revisionOf, withDistinctPaths, type SkillText } from "./files.ts";
import { addOwnSkill, ownSkillsEver } from "./own-skills.ts";

function readFolderSkill({ fs }: SetupMachine, folder: string): { name: string; text: SkillText } | null {
  if (!fs.lstat(folder)?.isDirectory()) return null;
  const skillMd = fs.read(join(folder, "SKILL.md"), SKILL_FILE_MAX_BYTES, false)?.toString("utf8");
  const parsed = skillMd === undefined ? null : parseSkillMd(skillMd);
  return !parsed || "error" in parsed ? null : { name: parsed.name, text: withDistinctPaths({ skillMd: skillMd!, files: textFilesBeside(fs, folder) }) };
}

/** Skills someone put into the bot's workspace join its own, off: anything with a shell there could have written them. */
export function takeInFolderSkills(machine: SetupMachine, botId: string): void {
  const root = join("workspaces", botId, "skills");
  if (!machine.fs.lstat(join(DATA_DIR, root))?.isDirectory()) return;
  const ever = ownSkillsEver(botId);
  for (const folder of (machine.fs.readdir(join(DATA_DIR, root)) ?? []).filter(isSkillName).map((name) => join(root, name))) {
    if (ever.some((skill) => skill.folder === folder)) continue;
    const found = readFolderSkill(machine, join(DATA_DIR, folder));
    if (!found || ever.some((skill) => skill.name.startsWith(found.name) && skill.revision === revisionOf(found.text))) continue;
    addOwnSkill(botId, { text: found.text, source: "workspace folder", folder, off: true });
  }
}
