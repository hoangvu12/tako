import { useMemo } from "react";
import { useThreadSkills, useThreadSkillsAhead, type SkillsOwner } from "@/state/server-data/bot-skills";
import type { SlashSkill } from "./composer-commands";

const YAML_BLOCK_MARKER = /^[>|][+-]?\d?[+-]?$/;

interface SkillsResponse {
  skills?: Array<{ name?: unknown; description?: unknown; enabled?: unknown; project?: unknown }>;
  engineSkills?: Array<{ name: string; description: string }>;
}

export function enabledSlashSkills(body: SkillsResponse | null | undefined): SlashSkill[] {
  const listed = body?.skills ?? [], names = new Set(listed.map((skill) => skill.name));
  const fromEngine = (body?.engineSkills ?? []).filter((skill) => !names.has(skill.name)).map((skill) => ({ ...skill, enabled: true, project: true }));
  return [...listed, ...fromEngine].flatMap((skill) => {
    if (skill.enabled !== true || typeof skill.name !== "string") return [];
    const description = typeof skill.description === "string" && !YAML_BLOCK_MARKER.test(skill.description.trim()) ? skill.description : "";
    return [{ name: skill.name, description, ...(skill.project === true ? { fromTools: true as const } : {}) }];
  });
}

const NONE: SlashSkill[] = [];

export function useSlashSkills(bot: SkillsOwner | undefined, threadId: string, { isWanted, isTyping }: { isWanted: boolean; isTyping: boolean }): { skills: SlashSkill[]; failed: boolean; askAgain(): Promise<void> } {
  useThreadSkillsAhead(bot, threadId, isTyping);
  const { value, failed, askAgain } = useThreadSkills(bot, threadId, isWanted);
  const skills = useMemo(() => enabledSlashSkills(value), [value]);
  return { skills: isWanted ? skills : NONE, failed, askAgain };
}
