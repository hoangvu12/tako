import { join } from "node:path";

import { isSkillName, parseSkillMd, SKILL_FILE_MAX_BYTES } from "../../../packages/shared/skill-md.ts";
import { DATA_DIR } from "../config.ts";
import { foundSkillText, type SetupMachine } from "../setup-import.ts";
import type { SkillText } from "./files.ts";
import { addAppSkill, appSkillsEver, holdsText } from "./list.ts";

function readFolderSkill(machine: SetupMachine, path: string): { name: string; text: SkillText } | null {
  const folder = join(DATA_DIR, path);
  if (!machine.fs.lstat(folder)?.isDirectory()) return null;
  const skillMd = machine.fs.read(join(folder, "SKILL.md"), SKILL_FILE_MAX_BYTES, false)?.toString("utf8");
  const parsed = skillMd === undefined ? null : parseSkillMd(skillMd);
  return !parsed || "error" in parsed ? null : { name: parsed.name, text: foundSkillText(machine, { folder, skillMd: skillMd! }).text };
}

/** Skills someone put into a bot's workspace join the list, off: anything with a shell there could have written them. */
export function takeInFolderSkills(machine: SetupMachine, device: string, bots: ReadonlyArray<{ id: string; name: string }>): void {
  const ever = appSkillsEver();
  for (const bot of bots) {
    const root = join("workspaces", bot.id, "skills");
    if (!machine.fs.lstat(join(DATA_DIR, root))?.isDirectory()) continue;
    for (const path of (machine.fs.readdir(join(DATA_DIR, root)) ?? []).filter(isSkillName).map((name) => join(root, name))) {
      if (ever.some((skill) => skill.origin?.app === "folder" && skill.origin.path === path)) continue;
      const found = readFolderSkill(machine, path);
      if (!found || ever.some((skill) => skill.name.startsWith(found.name) && holdsText(skill, found.name, found.text))) continue;
      addAppSkill({ text: found.text, source: "workspace folder", from: bot.name, origin: { device, app: "folder", path } });
    }
  }
}
