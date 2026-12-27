import { usesEngineSkills } from "../../../packages/shared/app-skills.ts";
import type { LinkedSkill } from "../app-skills/links.ts";
import { addOwnSkill, type NewSkill, type OwnSkill } from "../app-skills/own-skills.ts";
import { createAppSkillsHost, type AppSkillsHostDeps } from "../host/app-skills.ts";
import { Store, type BotRecord } from "../store.ts";

export const skillMd = (name: string, description = `Does ${name}.`, body = `Steps for ${name}.`) => `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`;

type Given = Partial<Omit<NewSkill, "text">> & { skillMd?: string; files?: Record<string, string> };

export function giveSkill(bot: { id: string }, name: string, { skillMd: text = skillMd(name), files = {}, ...given }: Given = {}): OwnSkill {
  const added = addOwnSkill(bot.id, { source: "test", ...given, text: { skillMd: text, files: Object.entries(files).map(([path, content]) => ({ path, content, executable: false })) } });
  if ("error" in added) throw new Error(added.error);
  return added.skill;
}

export function botsWithSkills(deps: Partial<Omit<AppSkillsHostDeps, "store">> = {}) {
  const store = new Store(() => ({ instanceId: "claude", model: "sonnet" }));
  const skills = createAppSkillsHost({ store, engineSkillsIn: (bot, _threadId, driverKind) => usesEngineSkills(bot, driverKind), ...deps });
  return {
    store,
    skills,
    newBot(profile: Partial<BotRecord> = {}, own: readonly string[] = []): BotRecord {
      const bot = store.patchBot(store.createBot({ name: "Ledger" }, { seedMessages: false }).id, profile)!;
      for (const name of own) giveSkill(bot, name);
      return bot;
    },
  };
}

export const switchedOn = (skills: ReturnType<typeof createAppSkillsHost>, bot: BotRecord): LinkedSkill[] =>
  skills.turnSkills(bot, bot.threadId, { instanceId: "claude", driverKind: "claudeAgent" }, {}).linked.map(({ name, folder }) => ({ name, folder }));
