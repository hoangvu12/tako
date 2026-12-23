import { join } from "node:path";

import { isSkillName, parseSkillMd, SKILL_FILE_MAX_BYTES } from "../../../packages/shared/skill-md.ts";
import { DATA_DIR } from "../config.ts";
import { foundSkillText, type SetupMachine } from "../setup-import.ts";
import { revisionOf } from "./files.ts";
import { addAppSkill, appSkillsEver } from "./list.ts";

export function readFolderSkill(machine: SetupMachine, path: string): { name: string; original: ReturnType<typeof foundSkillText> } | null {
  const folder = join(DATA_DIR, path);
  if (!machine.fs.lstat(folder)?.isDirectory()) return null;
  const skillMd = machine.fs.read(join(folder, "SKILL.md"), SKILL_FILE_MAX_BYTES, false)?.toString("utf8");
  const parsed = skillMd === undefined ? null : parseSkillMd(skillMd);
  return !parsed || "error" in parsed ? null : { name: parsed.name, original: foundSkillText(machine, { folder, skillMd: skillMd! }) };
}

/** Skills someone put into a bot's workspace join the list, off: anything with a shell there could have written them. */
export function takeInFolderSkills(machine: SetupMachine, device: string, bots: ReadonlyArray<{ id: string; name: string }>): void {
  const ever = appSkillsEver();
  for (const bot of bots) {
    const root = join("workspaces", bot.id, "skills");
    if (!machine.fs.lstat(join(DATA_DIR, root))?.isDirectory()) continue;
    for (const path of (machine.fs.readdir(join(DATA_DIR, root)) ?? []).filter(isSkillName).map((name) => join(root, name))) {
      if (ever.some((skill) => skill.origins.some((origin) => origin.app === "folder" && origin.path === path))) continue;
      const found = readFolderSkill(machine, path);
      if (!found || ever.some((skill) => skill.name.startsWith(found.name) && skill.revision === revisionOf(found.original.text))) continue;
      addAppSkill({ text: found.original.text, source: "workspace folder", nameSuffix: bot.name, origins: [{ device, app: "folder", path }] });
    }
  }
}
