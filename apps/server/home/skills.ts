import { z } from "zod";

import { switchSet, withSwitch } from "../../../packages/shared/app-skills.ts";
import { filesHere, keepSkillFiles, readKeptText, revisionOf } from "../app-skills/files.ts";
import { appSkills, appSkillSchema, appSkillsEver, onAppSkillsChange, originSuffix, savedAppSkills, skillTextSchema, takeAppSkills, withNamesApart, type AppSkill } from "../app-skills/list.ts";
import type { DeviceLink } from "../device-link/link.ts";
import { linkRoute } from "../device-link/route.ts";
import type { Store } from "../store.ts";
import { keyed, type AgreedVersions, type SharedDoc } from "./docs.ts";

const listFile = z.object({ device: z.string(), skills: z.array(appSkillSchema) });
type ListFile = z.infer<typeof listFile>;
const byChange = { version: (skill: AppSkill) => String(skill.changedAt), at: (skill: AppSkill) => skill.changedAt };
const sameSkill = (a: AppSkill, b: AppSkill) => [a.id, ...(a.aliases ?? [])].some((id) => id === b.id || b.aliases?.includes(id));

/** Home's list with another device's skills in it. Their files follow on their own. */
export function skillsDoc({ deviceName, store }: { deviceName(): string; store: Pick<Store, "bots" | "patchBot"> }): SharedDoc {
  const read = (): ListFile => ({ device: deviceName(), skills: savedAppSkills() });
  const entries = keyed(listFile.parse, (file) => file.skills.map((skill) => [skill.id, skill] as [string, AppSkill]), (_home, kept) => kept.map(([, skill]) => skill), byChange);

  /** Before two lists become one: "Every bot" was said of the bots there, so each bot keeps what it had. */
  function keepSwitches(before: readonly AppSkill[], after: readonly AppSkill[]): void {
    for (const bot of store.bots) {
      const switches = after.reduce((now, skill) => {
        const had = before.find((one) => sameSkill(one, skill)), on = had !== undefined && switchSet(bot, had);
        return switchSet(now, skill) === on ? now : withSwitch(now, skill, on);
      }, { skillsOn: bot.skillsOn, skillsOff: bot.skillsOff });
      store.patchBot(bot.id, switches);
    }
  }

  return {
    name: "skills",
    stamp: () => JSON.stringify(savedAppSkills()),
    read,
    write(value, joining) {
      const { skills } = listFile.parse(value);
      if (joining) keepSwitches(savedAppSkills(), skills);
      const taken = takeAppSkills(skills);
      if ("error" in taken) throw new Error(taken.error);
    },
    merge(home, theirs, seen?: AgreedVersions) {
      const ours = listFile.parse(home), mine = listFile.parse(theirs);
      const underOurIds = mine.skills.map((skill) => ({ ...skill, id: ours.skills.find((one) => sameSkill(one, skill))?.id ?? skill.id }));
      const merged = entries.merge(ours, { ...mine, skills: underOurIds }, seen) as AppSkill[], held = new Set(ours.skills.map((skill) => skill.id));
      const ordered = [...merged.filter((skill) => held.has(skill.id)), ...merged.filter((skill) => !held.has(skill.id))];
      return { device: ours.device, skills: withNamesApart(ordered.map((skill) => ({ skill, from: (skill.origin && originSuffix(skill.origin.app)) ?? mine.device }))) };
    },
    seen: entries.seen,
  };
}

const filesRoute = linkRoute("skill-files", z.object({ revision: appSkillSchema.shape.revision }), z.object({ text: skillTextSchema.nullable() }));
const AGAIN_MS = 5_000;

/** Brings the files of skills another device put in the list, from whichever device has them. */
export function startSkillFiles(link: Pick<DeviceLink, "devices" | "call" | "handle">, arrived: () => void): void {
  link.handle(filesRoute, async ({ revision }) => {
    const text = appSkillsEver().filter((skill) => skill.revision === revision).map(readKeptText).find((one) => one !== null);
    return { text: text ? { skillMd: text.skillMd, files: [...text.files] } : null };
  });
  const missing = () => appSkills().filter((skill) => !filesHere(skill));
  async function fetchFiles(skill: AppSkill): Promise<void> {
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
