export const SKILLS_FRAME = "skills";

export interface SkillListing {
  name: string;
  description: string;
  /** The bot uses it: on, and waiting for nobody. */
  enabled: boolean;
  editable: boolean;
  source: string;
  warnings: string[];
  /** Started by the person with /name: the bot is not told about it. */
  personOnly?: true;
  /** The bot does not use it yet. "read": a person reads it first, because the scan flagged its text or its files changed
   * outside the app. */
  waiting?: "read";
  /** From the project folder the bot works in, not its own. */
  project?: true;
  license?: string;
  compatibility?: string;
  uses?: number;
  lastUsedAt?: number;
  changes?: number;
}

export type ChangedBy = "person" | { botId: string };

export interface SkillChange {
  id: string;
  at: number;
  by: ChangedBy;
  did: "wrote" | "edited" | "rolled-back";
  line?: string;
  canRollBack: boolean;
  files: { path: string; before: string; after: string }[] | null;
}

export interface SkillSwitches {
  /** `false`: the skills the AI app finds by itself stay out of the bot's own chat. Absent: they are in. */
  engineSkills?: boolean;
  /** Skills of the bot's project folder it leaves out, by name. */
  skillsOff?: string[];
}

/** The engines whose own skills Tako can leave out of a chat; the others always use theirs. */
export const ENGINES_WITH_SKILL_SWITCH: readonly string[] = ["claudeAgent", "codex", "piAgent"];

export const usesEngineSkills = (bot: SkillSwitches, driverKind: string): boolean =>
  ENGINES_WITH_SKILL_SWITCH.includes(driverKind) && bot.engineSkills !== false;

export const projectSwitchedOn = (bot: SkillSwitches, name: string): boolean => !bot.skillsOff?.includes(name);

export function withProjectSwitch(bot: SkillSwitches, name: string, on: boolean): Pick<SkillSwitches, "skillsOff"> {
  const others = (bot.skillsOff ?? []).filter((one) => one !== name);
  return { skillsOff: on ? others : [...others, name] };
}
