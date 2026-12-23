/** One skill of the app's list, as the Skills page and a bot's switches see it. */
export interface AppSkillWire {
  id: string;
  /** Ids the same skill had in another device's list; a bot's switches may still name them. */
  aliases?: string[];
  name: string;
  description: string;
  /** On for every bot, new ones too, except a bot that switched it off for itself. */
  everyBot?: true;
  /** Started by the person with /name: no bot is told about it. */
  personOnly?: true;
  source: string;
  addedAt: number;
  warnings: string[];
  /** No bot uses it yet. "read": the scan flagged its text, and a person reads it first. "ask": a bot found it by
   * itself, and it waits for the person to ask for it. */
  waiting?: "read" | "ask";
  /** The folder it was imported from holds a newer text. */
  update?: { changedHere: boolean };
}

/** A bot's switches, kept on its own record. `skillsOff` leaves out skills that are on for every bot, and by name a
 * project folder's own. */
export interface SkillSwitches {
  skillsOn?: string[];
  skillsOff?: string[];
}

type SwitchedSkill = Pick<AppSkillWire, "id" | "aliases" | "everyBot" | "waiting">;

const names = (ids: readonly string[] | undefined, skill: SwitchedSkill) =>
  Boolean(ids?.some((id) => id === skill.id || skill.aliases?.includes(id)));

/** What the bot's switch says, whether or not the skill may be used yet. */
export const switchSet = (bot: SkillSwitches, skill: SwitchedSkill): boolean =>
  skill.everyBot ? !names(bot.skillsOff, skill) : names(bot.skillsOn, skill);

export const switchedOn = (bot: SkillSwitches, skill: SwitchedSkill): boolean => !skill.waiting && switchSet(bot, skill);

export function withSwitch(bot: SkillSwitches, skill: SwitchedSkill, on: boolean): Required<SkillSwitches> {
  const without = (ids: readonly string[] = []) => ids.filter((id) => !names([id], skill));
  return {
    skillsOn: on ? [...without(bot.skillsOn), skill.id] : without(bot.skillsOn),
    skillsOff: on || !skill.everyBot ? without(bot.skillsOff) : [...without(bot.skillsOff), skill.id],
  };
}
