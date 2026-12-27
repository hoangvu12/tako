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
   * outside the app. "ask": the bot found it by itself, and it waits for the person to ask for it. */
  waiting?: "read" | "ask";
  /** From the project folder the bot works in, not its own. */
  project?: true;
  license?: string;
  compatibility?: string;
  uses?: number;
  lastUsedAt?: number;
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
