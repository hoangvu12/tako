import { readdirSync, readFileSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join } from "node:path";

import { personOnlyMark } from "../app-skills/own-skills.ts";
import type { SendTurnInput } from "../contracts.ts";

const DEEPEST = 6;

/** Codex (0.179.0) takes every SKILL.md up to six folders below a skills folder, follows links and skips dot folders. */
function skillFiles(root: string): string[] {
  const seen = new Set<string>(), files: string[] = [];
  const look = (folder: string, depth: number) => {
    try {
      const real = realpathSync(folder);
      if (seen.has(real)) return;
      seen.add(real);
      for (const name of readdirSync(real).filter((one) => !one.startsWith("."))) {
        const path = join(real, name);
        if (name === "SKILL.md") files.push(path);
        else if (depth < DEEPEST) look(path, depth + 1);
      }
    } catch {}
  };
  look(root, 0);
  return files;
}

function mayBePersonOnly(file: string): boolean {
  try { return Boolean(personOnlyMark(readFileSync(file, "utf8")).personOnly); } catch { return true; }
}

/** Codex (0.180.0) lists a skill marked `disable-model-invocation` like any other. */
export function codexSkillsOff(env: Record<string, string | undefined>, { projectSkills = [], ownEngineSetup, engineSkills }: Pick<SendTurnInput, "projectSkills" | "ownEngineSetup" | "engineSkills"> = {}): { skills?: { config: { path: string; enabled: false }[] } } {
  const home = env.HOME || homedir(), codexHome = env.CODEX_HOME && isAbsolute(env.CODEX_HOME) ? env.CODEX_HOME : join(home, ".codex");
  const off = [...new Set([
    ...[join(codexHome, "skills"), join(home, ".agents", "skills")].flatMap(skillFiles).filter((file) => !(ownEngineSetup || engineSkills) || mayBePersonOnly(file)),
    ...projectSkills.filter((skill) => !skill.on).flatMap(({ file }) => {
      try { return [realpathSync(file)]; } catch (error) { return (error as NodeJS.ErrnoException).code === "ENOENT" ? [] : [file]; }
    }),
  ])].sort();
  return off.length ? { skills: { config: off.map((path) => ({ path, enabled: false })) } } : {};
}
