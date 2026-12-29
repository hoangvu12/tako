import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { SKILLS_FRAME, type SkillChange, type SkillListing } from "../../../../../packages/shared/app-skills";
import { snapshotArrays } from "../api";
import { sendTo, useChanges, type Changes } from "./changes";
import { makeDueOn, useKeptAnswers } from "./kept-answers";
import type { Due, Read } from "./read";
import { useReadAhead } from "./read-ahead";
import { useAskedDevice, useRead, type Shown } from "./use-read";

export type BotSkill = Pick<SkillListing, "name" | "description" | "enabled" | "warnings" | "waiting" | "personOnly" | "project" | "changes">;
interface BotSkills {
  skills: BotSkill[];
  engineSkills?: { name: string; description: string }[];
}
interface SkillText {
  text: string | null;
  files: { path: string; content: string }[];
}
export type SkillsOwner = Pick<Bot, "id" | "device" | "skillsOff" | "engineSkills" | "modelSelection" | "cwd">;

const FOLDERS_ON_DISK_SEND_NO_EVENT_MS = 60_000;
const DUE: Due = { on: [SKILLS_FRAME], afterMs: FOLDERS_ON_DISK_SEND_NO_EVENT_MS };
const pathOf = (botId: string) => `/api/bots/${botId}/skills`;

const skillsOf = (bot: SkillsOwner, threadId?: string): Read<BotSkills> => ({
  path: threadId === undefined ? pathOf(bot.id) : `${pathOf(bot.id)}?threadId=${encodeURIComponent(threadId)}`,
  due: DUE,
  answer: (body) => snapshotArrays(body as BotSkills, "skills"),
  workedOutFrom: JSON.stringify([bot.skillsOff, bot.engineSkills, bot.modelSelection.instanceId, bot.cwd]),
});

const textOf = (botId: string, name: string): Read<SkillText> => ({
  path: `${pathOf(botId)}/${name}`,
  due: DUE,
  answer: (body) => snapshotArrays(body as SkillText, "files"),
  neverRemembered: true,
});

const changesOf = (botId: string, name: string): Read<{ changes: SkillChange[] }> => ({
  path: `${pathOf(botId)}/${name}/changes`,
  due: DUE,
  answer: (body) => snapshotArrays(body as { changes: SkillChange[] }, "changes"),
  neverRemembered: true,
});

export const useBotSkills = (bot: SkillsOwner): Shown<BotSkills> => useRead(skillsOf(bot));
export const useThreadSkills = (bot: SkillsOwner | undefined, threadId: string, isWanted: boolean): Shown<BotSkills> => useRead(isWanted && bot ? skillsOf(bot, threadId) : null);
export const useThreadSkillsAhead = (bot: SkillsOwner | undefined, threadId: string, isTyping: boolean): void => useReadAhead(bot ?? {}, bot && isTyping ? skillsOf(bot, threadId) : null);
export const useSkillText = (bot: SkillsOwner, name: string): Shown<SkillText> => useRead(textOf(bot.id, name));
export const useSkillChanges = (bot: SkillsOwner, name: string): Shown<{ changes: SkillChange[] }> => useRead(changesOf(bot.id, name));

export const fileSave = (name: string, file: string) => `${name}/${file}`;

export interface SkillSaves extends Pick<Changes<BotSkills>, "busy" | "failed"> {
  switchTo(name: string, enabled: boolean): Promise<boolean>;
  markRead(name: string): Promise<boolean>;
  writeFile(name: string, file: string, text: string): Promise<boolean>;
  rollBack(name: string, change: string): Promise<boolean>;
  remove(name: string): Promise<boolean>;
}

export function useSkillSaves(bot: SkillsOwner): SkillSaves {
  const { busy, failed, save } = useChanges(skillsOf(bot), SKILLS_FRAME, t("appSkills.notSaved"));
  const change = (name: string, body: object) => ({ of: name, path: `${pathOf(bot.id)}/${name}`, method: "PATCH", body }) as const;
  return {
    busy,
    failed,
    switchTo: (name, enabled) => save({
      ...change(name, { enabled }),
      undoable: true,
      applied: (kept) => ({ ...kept, skills: kept.skills.map((one) => (one.name === name ? { ...one, enabled } : one)) }),
    }),
    markRead: (name) => save(change(name, { read: true })),
    writeFile: (name, file, text) => save({ of: fileSave(name, file), path: `${pathOf(bot.id)}/${name}/file`, method: "PUT", body: { file, text } }),
    rollBack: (name, one) => save({ of: one, path: `${pathOf(bot.id)}/${name}/roll-back`, method: "POST", body: { change: one } }),
    remove: (name) => save({
      of: name, path: `${pathOf(bot.id)}/${name}`, method: "DELETE",
      applied: (kept) => ({ ...kept, skills: kept.skills.filter((one) => one.project || one.name !== name) }),
    }),
  };
}

export function useAddSkillsFromLink(bot: SkillsOwner): (source: string) => Promise<{ errors: string[] }> {
  const device = useAskedDevice(), answers = useKeptAnswers();
  return async (source) => {
    try {
      return await sendTo<{ errors: string[] }>(device, { path: pathOf(bot.id), method: "POST", body: { source } });
    } finally {
      void makeDueOn(answers, SKILLS_FRAME);
    }
  };
}
