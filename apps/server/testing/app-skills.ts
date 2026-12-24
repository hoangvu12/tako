import { addAppSkill, type AppSkill, type NewSkill } from "../app-skills/list.ts";
import type { LinkedSkill } from "../app-skills/links.ts";
import { createAppSkillsHost, type AppSkillsHostDeps } from "../host/app-skills.ts";
import { Store, type BotRecord } from "../store.ts";

export const aloneLink = { id: "laptop", devices: () => [], call: async () => { throw new Error("no other device"); }, handle: () => {} };

export const skillMd = (name: string, description = `Does ${name}.`, body = `Steps for ${name}.`) => `---\nname: ${name}\ndescription: ${description}\n---\n\n${body}\n`;

type Given = Partial<Omit<NewSkill, "text">> & { skillMd?: string; files?: Record<string, string> };

export function skillInApp(name: string, { skillMd: text = skillMd(name), files = {}, ...given }: Given = {}): AppSkill {
  const added = addAppSkill({ source: "test", nameSuffix: "test", ...given, text: { skillMd: text, files: Object.entries(files).map(([path, content]) => ({ path, content, executable: false })) } });
  if ("error" in added) throw new Error(added.error);
  return added.skill;
}

export function botsWithSkills(deps: Omit<AppSkillsHostDeps, "store" | "device"> = {}) {
  const store = new Store(() => ({ instanceId: "claude", model: "sonnet" }));
  const skills = createAppSkillsHost({ device: "laptop", store, ...deps });
  return {
    store,
    skills,
    newBot(profile: Partial<BotRecord> = {}, on: readonly string[] = []): BotRecord {
      const bot = store.patchBot(store.createBot({ name: "Ledger" }, { seedMessages: false }).id, profile)!;
      for (const name of on) {
        const switched = skills.setBotSkillEnabled(bot, name, true);
        if ("error" in switched) throw new Error(switched.error);
      }
      return store.bot(bot.id)!;
    },
  };
}

/** The skills a bot's next turn has. */
export const switchedOn = (skills: ReturnType<typeof createAppSkillsHost>, bot: BotRecord): LinkedSkill[] =>
  skills.turnSkills(bot, bot.threadId, { instanceId: "claude", driverKind: "claudeAgent" }, {}).linked.map(({ name, folder }) => ({ name, folder }));
