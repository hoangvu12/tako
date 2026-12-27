import { useMemo } from "react";
import { useThreadSkills, type SkillsOwner } from "@/state/server-data/bot-skills";
import type { SlashSkill } from "./composer-commands";

interface SkillsResponse {
  skills?: Array<{ name?: unknown; description?: unknown; enabled?: unknown; project?: unknown }>;
  engineSkills?: Array<{ name: string; description: string }>;
}

export function enabledSlashSkills(body: SkillsResponse | null | undefined): SlashSkill[] {
  const listed = body?.skills ?? [], names = new Set(listed.map((skill) => skill.name));
  const fromEngine = (body?.engineSkills ?? []).filter((skill) => !names.has(skill.name)).map((skill) => ({ ...skill, enabled: true, project: true }));
  return [...listed, ...fromEngine].flatMap((skill) => {
    if (skill.enabled !== true || typeof skill.name !== "string") return [];
    // an older copy can still hold a block scalar's marker (">-") as its words: it reads as nothing rather than a symbol
    const description = typeof skill.description === "string" && !/^[>|][+-]?\d?[+-]?$/.test(skill.description.trim()) ? skill.description : "";
    return [{ name: skill.name, description, ...(skill.project === true ? { fromTools: true as const } : {}) }];
  });
}

const NONE: SlashSkill[] = [];

export function useSlashSkills(bot: SkillsOwner | undefined, threadId: string, active: boolean): { skills: SlashSkill[]; isWaiting: boolean; failed: boolean; askAgain(): Promise<void> } {
  const { value, failed, askAgain } = useThreadSkills(bot, threadId, active);
  const skills = useMemo(() => enabledSlashSkills(value), [value]);
  return { skills: active ? skills : NONE, isWaiting: active && Boolean(bot) && !value && !failed, failed, askAgain };
}
