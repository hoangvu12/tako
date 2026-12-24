import { z } from "zod";

import { switchIsOn, withSwitch } from "../../../packages/shared/app-skills.ts";
import { filesHere, keepSkillFiles, revisionOf, textKeptUnderAnyName } from "../app-skills/files.ts";
import { appSkills, appSkillSchema, joinOrigins, onAppSkillsChange, originSuffix, appSkillsOrThrow, placeSkill, skillTextSchema, takeAppSkills, type AppSkill } from "../app-skills/list.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { linkRoute } from "../device-link/route.ts";
import type { Store } from "../store.ts";
import type { AgreedVersions, SharedDoc } from "./docs.ts";

const listFile = z.object({ device: z.string(), skills: z.array(appSkillSchema) });
type ListFile = z.infer<typeof listFile>;
const version = (skill: AppSkill) => String(skill.changedAt);
const idsOf = (skill: AppSkill) => [skill.id, ...(skill.aliases ?? [])];
const sameSkill = (a: AppSkill, b: AppSkill) => idsOf(a).some((id) => idsOf(b).includes(id));

function joinInto(kept: AppSkill, skill: AppSkill): void {
  if (skill.everyBot) kept.everyBot = true;
  if (skill.readRevision === kept.revision) kept.readRevision = kept.revision;
  if (!skill.foundBy) delete kept.foundBy;
  kept.changedAt = Math.max(kept.changedAt + 1, skill.changedAt);
}

function joinNew(skills: AppSkill[], skill: AppSkill, device: string): void {
  const { skill: kept, added } = placeSkill(skills, skill, (skill.origins[0] && originSuffix(skill.origins[0].app)) ?? device);
  if (!added) joinInto(kept, skill);
}

export function skillsDoc({ deviceName, store }: { deviceName(): string; store: Pick<Store, "bots" | "patchBot"> }): SharedDoc {
  const read = (): ListFile => ({ device: deviceName(), skills: appSkillsOrThrow() });

  function keepSwitches(before: readonly AppSkill[], after: readonly AppSkill[]): void {
    for (const bot of store.bots) {
      const switches = after.reduce((now, skill) => {
        const on = before.some((one) => sameSkill(one, skill) && switchIsOn(bot, one));
        return switchIsOn(now, skill) === on ? now : withSwitch(now, skill, on);
      }, { skillsOn: bot.skillsOn, skillsOff: bot.skillsOff });
      store.patchBot(bot.id, switches);
    }
  }

  return {
    name: "skills",
    stamp: () => JSON.stringify(appSkillsOrThrow()),
    read,
    write(value, joining) {
      const { skills } = listFile.parse(value), before = appSkillsOrThrow();
      const wasForEveryBot = (skill: AppSkill) => before.some((one) => one.everyBot && sameSkill(one, skill));
      keepSwitches(before, skills.filter((skill) => joining || (skill.everyBotSinceJoin && !wasForEveryBot(skill))));
      const taken = takeAppSkills(skills);
      if ("error" in taken) throw new Error(taken.error);
    },
    merge(home, theirs, seen?: AgreedVersions) {
      const { device, skills } = listFile.parse(home), mine = listFile.parse(theirs), joining = seen === undefined;
      const forEveryBotHere = new Set(skills.filter((skill) => skill.everyBot).map((skill) => skill.id));
      const removedThere = new Set(skills.filter((skill) => !mine.skills.some((one) => sameSkill(one, skill)) && idsOf(skill).some((id) => seen?.[id] === version(skill))));
      for (const skill of mine.skills) {
        if (seen?.[skill.id] === version(skill)) continue;
        const held = skills.find((one) => one.id === skill.id) ?? skills.find((one) => sameSkill(one, skill));
        if (!held) {
          joinNew(skills, skill, mine.device);
          continue;
        }
        const hasNotTheJoinedListYet = skill.id !== held.id, cameHereWithABot = version(skill) === version(held);
        if (seen?.[skill.id] === version(held) || skill.changedAt > held.changedAt) {
          const everyBot = skill.everyBot ?? (hasNotTheJoinedListYet ? held.everyBot : undefined);
          const aliases = [...new Set([...idsOf(held), ...idsOf(skill)])].filter((id) => id !== held.id);
          skills[skills.indexOf(held)] = {
            ...skill, id: held.id, name: held.name, ...(aliases.length ? { aliases } : {}), origins: joinOrigins(held.origins, skill.origins),
            everyBot, everyBotSinceJoin: everyBot && (held.everyBot ? held : skill).everyBotSinceJoin,
          };
        } else if (skill.everyBot && !held.everyBot && (hasNotTheJoinedListYet || cameHereWithABot)) joinInto(held, skill);
      }
      return { device, skills: skills.filter((skill) => !removedThere.has(skill))
        .map((skill) => (joining && skill.everyBot && !forEveryBotHere.has(skill.id) ? { ...skill, everyBotSinceJoin: true } : skill)) };
    },
    seen: (value) => Object.fromEntries(listFile.parse(value).skills.map((skill) => [skill.id, version(skill)])),
  };
}

const filesRoute = linkRoute("skill-files", z.object({ revision: appSkillSchema.shape.revision }), z.object({ text: skillTextSchema.nullable() }));
const AGAIN_MS = 5_000;

export function startSkillFiles(link: Pick<DeviceLink, "devices" | "call" | "handle">, arrived: () => void): void {
  link.handle(filesRoute, async ({ revision }) => {
    const text = textKeptUnderAnyName(revision);
    return { text: text ? { skillMd: text.skillMd, files: [...text.files] } : null };
  });
  const missing = () => appSkills().filter((skill) => !filesHere(skill));
  async function fetchFiles(skill: AppSkill): Promise<void> {
    const here = textKeptUnderAnyName(skill.revision);
    if (here) {
      keepSkillFiles(skill, here);
      return arrived();
    }
    for (const device of link.devices().filter((one) => !one.self && one.online)) {
      const text = (await link.call(device.id, filesRoute, { revision: skill.revision }).catch(() => null))?.text;
      if (!text || revisionOf(text) !== skill.revision) continue;
      keepSkillFiles(skill, text);
      return arrived();
    }
  }
  let timer: NodeJS.Timeout | undefined, running = false;
  async function run(): Promise<void> {
    clearTimeout(timer);
    if (running) return;
    running = true;
    for (const skill of missing()) await fetchFiles(skill).catch((error: unknown) => console.warn(`skills: ${skill.name} could not be kept here: ${String(error)}`));
    running = false;
    if (missing().length) timer = setTimeout(() => void run(), AGAIN_MS).unref();
  }
  onAppSkillsChange(() => void run());
  void run();
}
