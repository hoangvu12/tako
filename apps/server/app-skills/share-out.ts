import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import type { SkillCurator } from "../skill-curator.ts";
import type { BotRecord } from "../store.ts";
import { APP_SKILLS_DIR } from "./files.ts";
import { ownSkillSchema, saveOwnSkills, type OwnSkill } from "./own-skills.ts";
import { learned } from "./written.ts";

const SHARED_LIST = join(APP_SKILLS_DIR, "skills.json");
const SHARED_OUT = join(APP_SKILLS_DIR, "skills.shared-out");

const sharedSkillSchema = ownSkillSchema.omit({ off: true, folder: true }).extend({
  id: z.string(),
  aliases: z.array(z.string()).default([]),
  everyBot: z.literal(true).optional(),
  origins: z.array(z.object({ app: z.string(), path: z.string(), importedRevision: z.string() })).default([]),
});
type SharedSkill = z.infer<typeof sharedSkillSchema>;
const sharedListSchema = z.object({ skills: z.array(sharedSkillSchema), earlier: z.array(z.object({ skill: sharedSkillSchema, at: z.number() })) });

type SwitchedBot = BotRecord & { skillsOn?: string[] };

export interface ShareOutDeps {
  bots(): readonly BotRecord[];
  save(botId: string, patch: Partial<BotRecord>): void;
  curator: Pick<SkillCurator, "clocksOf">;
}

function readSharedList(): z.infer<typeof sharedListSchema> | null {
  try {
    return sharedListSchema.parse(JSON.parse(readFileSync(SHARED_LIST, "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}

const cameFromAFolderOnDisk = ({ source }: SharedSkill) => /^(?:~|\$CODEX_HOME|[A-Za-z]:[\\/]|\/)/.test(source);
const isImportedCopy = (skill: SharedSkill) =>
  cameFromAFolderOnDisk(skill) && skill.origins.some(({ app, importedRevision }) => app !== "folder" && importedRevision === skill.revision);

const names = (ids: readonly string[] | undefined, { id, aliases }: SharedSkill) => Boolean(ids?.some((one) => one === id || aliases.includes(one)));
const isOn = (bot: SwitchedBot, skill: SharedSkill) => (skill.everyBot ? !names(bot.skillsOff, skill) : names(bot.skillsOn, skill));

const workspaceFolderOf = (skill: SharedSkill) => skill.origins.find(({ app }) => app === "folder")?.path;
const ownerOfFolder = (path: string) => /^workspaces[\\/]([^\\/]+)[\\/]/.exec(path)?.[1];

function ownFrom(skill: SharedSkill, extras: Pick<OwnSkill, "off"> = {}): OwnSkill {
  const { id: _id, aliases: _aliases, everyBot: _everyBot, origins: _origins, ...own } = skill, folder = workspaceFolderOf(skill);
  return { ...own, ...(folder ? { folder } : {}), ...extras };
}

function dropSharedList(): "done" {
  rmSync(SHARED_LIST, { force: true });
  rmSync(SHARED_OUT);
  return "done";
}

export function shareOutSkills({ bots, save, curator }: ShareOutDeps): "done" | "no-bot-here" {
  if (existsSync(SHARED_OUT)) return dropSharedList();
  const shared = readSharedList();
  if (!shared) return "done";
  const here = bots().filter((bot) => bot.movedTo?.state !== "moved") as SwitchedBot[];
  const main = here.find((bot) => bot.defaultBot) ?? here[0];
  if (!main) return "no-bot-here";
  const lists = new Map(here.map((bot) => [bot.id, { skills: [] as OwnSkill[], earlier: [] as Array<{ skill: OwnSkill; at: number }> }]));

  const maker = (skill: SharedSkill): string | undefined => {
    const named = [skill.foundBy, /^bot:(.+)$/.exec(skill.source)?.[1], ownerOfFolder(workspaceFolderOf(skill) ?? "")].find((id) => id && lists.has(id));
    const readers = learned(skill) ? here.filter((bot) => skill.name in curator.clocksOf(bot.id)) : [];
    return named ?? (readers.length === 1 ? readers[0]!.id : undefined);
  };

  for (const skill of shared.skills.filter((one) => !isImportedCopy(one))) {
    const users = here.filter((bot) => isOn(bot, skill));
    for (const bot of users) lists.get(bot.id)!.skills.push(ownFrom(skill));
    if (!users.length) lists.get(maker(skill) ?? main.id)!.skills.push(ownFrom(skill, { off: true }));
  }
  for (const { skill, at } of shared.earlier) {
    const owner = ownerOfFolder(workspaceFolderOf(skill) ?? "");
    if (owner) lists.get(owner)?.earlier.push({ skill: ownFrom(skill), at });
  }

  for (const [botId, list] of lists) if (list.skills.length || list.earlier.length) saveOwnSkills(botId, list);
  writeFileSync(SHARED_OUT, "");
  for (const bot of here) {
    const projectNames = bot.skillsOff?.filter((ref) => !shared.skills.some((skill) => names([ref], skill)));
    save(bot.id, { skillsOn: undefined, skillsOff: projectNames?.length ? projectNames : undefined } as Partial<SwitchedBot>);
  }
  return dropSharedList();
}
