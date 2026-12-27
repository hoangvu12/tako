import { useEffect, useState } from "react";
import { api } from "@/state/store";
import { SKILLS_FRAME } from "../../../../packages/shared/app-skills";
import type { SlashSkill } from "./composer-commands";
import { useRereadOn } from "./list-changes";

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

export function useSlashSkills(botId: string | undefined, threadId: string, active: boolean): SlashSkill[] {
  const [reads, setReads] = useState(0);
  useRereadOn([SKILLS_FRAME], () => setReads((count) => count + 1));
  const [skills, setSkills] = useState<{ botId: string; list: SlashSkill[] } | null>(null);
  useEffect(() => {
    if (!botId || !active) return;
    let cancelled = false;
    api(`/api/bots/${botId}/skills?threadId=${encodeURIComponent(threadId)}`)
      .then((body) => { if (!cancelled) setSkills({ botId, list: enabledSlashSkills(body as SkillsResponse) }); })
      .catch(() => { if (!cancelled) setSkills({ botId, list: [] }); });
    return () => {
      cancelled = true;
    };
  }, [botId, threadId, active, reads]);
  useEffect(() => () => setSkills(null), [botId, threadId, active]);
  return active && skills && skills.botId === botId ? skills.list : [];
}
