import type { SkillSource } from "./setup-import.ts";

/** The app's list of skills, or what a skill in it waits for, changed: read it again. */
export const SKILLS_FRAME = "skills";

/** The answer of GET /api/app-skills. */
export interface AppSkillList {
  skills: AppSkillWire[];
  /** One list for every device; otherwise only the bots of the device that answered use this one. */
  shared: boolean;
}

/** Where a skill was imported from; "folder" is a bot's own workspace. */
export type SkillOriginApp = SkillSource | "folder";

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
   * itself, and it waits for the person to ask for it. "files": its files are still on another device. */
  waiting?: "read" | "ask" | "files";
  /** Its original, in this AI app, has another text now. `changedHere`: so has the skill, since it came in. */
  update?: { app: SkillOriginApp; changedHere: boolean };
}

/** A skill of one of the person's AI apps that the list does not have yet. */
export interface ImportableSkill {
  id: string;
  name: string;
  description: string;
  app: SkillSource;
  /** How often the person used it there, where the app counts it. */
  uses?: number;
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

/** A project folder's own skill is on until the bot's switch for its name is off. */
export const projectSwitchedOn = (bot: SkillSwitches, name: string): boolean => !bot.skillsOff?.includes(name);

export function withProjectSwitch(bot: SkillSwitches, name: string, on: boolean): Pick<SkillSwitches, "skillsOff"> {
  const others = (bot.skillsOff ?? []).filter((one) => one !== name);
  return { skillsOff: on ? others : [...others, name] };
}

export function withSwitch(bot: SkillSwitches, skill: SwitchedSkill, on: boolean): Required<SkillSwitches> {
  const without = (ids: readonly string[] = []) => ids.filter((id) => !names([id], skill));
  return {
    skillsOn: on && !skill.everyBot ? [...without(bot.skillsOn), skill.id] : without(bot.skillsOn),
    skillsOff: on || !skill.everyBot ? without(bot.skillsOff) : [...without(bot.skillsOff), skill.id],
  };
}
