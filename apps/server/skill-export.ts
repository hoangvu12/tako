import { BOT_PACKAGE_MAX_SKILLS } from "./bot-package.ts";
import type { AppSkillsHost } from "./host/app-skills.ts";
import type { ExportablePackageSkill } from "./package-export.ts";
import { isSkillName } from "../../packages/shared/skill-md.ts";
import type { BotRecord } from "./store.ts";

/** The skill side of bot and team package export: which names may be exported, and each bot's exportable copies. */
export function skillExport(host: Pick<AppSkillsHost, "listBotSkills" | "readBotSkillFile">) {
  const { readBotSkillFile } = host;
  const listBotSkills = (bot: BotRecord) => host.listBotSkills(bot).filter((skill) => !skill.project);
  function checkedExportSkillNames(
    value: unknown,
    bots: readonly BotRecord[],
  ): { ok: true; names: string[] } | { ok: false; error: string } {
    if (value === undefined) return { ok: true, names: [] };
    if (!Array.isArray(value) || value.some((name) => typeof name !== "string" || !isSkillName(name))) {
      return { ok: false, error: "skillIds must be a list of exact imported skill names" };
    }
    const names = [...value] as string[];
    if (new Set(names).size !== names.length) return { ok: false, error: "skillIds must not contain duplicates" };
    if (names.length > BOT_PACKAGE_MAX_SKILLS) return { ok: false, error: `skillIds must contain at most ${BOT_PACKAGE_MAX_SKILLS} names` };
    const available = new Set(bots.flatMap((bot) => listBotSkills(bot).map((skill) => skill.name)));
    const unknown = names.find((name) => !available.has(name));
    if (unknown) return { ok: false, error: `None of these bots has the skill "${unknown}" on` };
    return { ok: true, names };
  }

  function collectExportSkills(
    bots: readonly BotRecord[],
    names: readonly string[],
  ): ReadonlyMap<string, readonly ExportablePackageSkill[]> {
    const selected = new Set(names);
    const byBot = new Map<string, ExportablePackageSkill[]>();
    if (!selected.size) return byBot;
    for (const bot of bots) {
      const assigned: ExportablePackageSkill[] = [];
      for (const listing of listBotSkills(bot)) {
        if (!selected.has(listing.name)) continue;
        const instructions = readBotSkillFile(bot, listing.name);
        if (instructions === null) {
          throw new Error(`Skill "${listing.name}" changed or is unavailable and cannot be exported safely`);
        }
        const skill: ExportablePackageSkill = {
          name: listing.name,
          description: listing.description,
          ...(listing.source ? { source: listing.source } : {}),
          ...(listing.license ? { license: listing.license } : {}),
          ...(listing.compatibility ? { compatibility: listing.compatibility } : {}),
          instructions,
        };
        assigned.push(skill);
      }
      if (assigned.length) byBot.set(bot.id, assigned);
    }
    return byBot;
  }

  return { checkedExportSkillNames, collectExportSkills };
}
