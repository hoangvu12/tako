import { appSkill, appSkillText } from "../app-skills/list.ts";
import { learned, STAGED_SKILL_FILE_MAX_BYTES } from "../app-skills/written.ts";
import { checkSkillDraft } from "../skill-draft-check.ts";
import { askedForSkill } from "../skill-learn.ts";
import type { BotRecord } from "../store.ts";
import type { SkillListing } from "./app-skills.ts";

export interface SkillLearningDeps {
  /** The text of the conversation's latest message from the person. */
  lastAsk: (threadId: string) => string;
  routineRun: (threadId: string) => boolean;
  skills: (bot: BotRecord) => SkillListing[];
}

export interface SkillDraft {
  action: "create" | "update";
  skillMd: string;
  targetName?: string;
}

export function createSkillLearning(deps: SkillLearningDeps) {
  return {
    /** Why skill_manage may not save this draft in this conversation, said to the bot, or null when it may. */
    refusal(bot: BotRecord, threadId: string, draft: SkillDraft): string | null {
      if (draft.action === "create" && deps.routineRun(threadId)) return "A routine run saves no new skill. Finish the run without it.";
      const target = draft.action === "update" && draft.targetName ? appSkill(draft.targetName) : undefined;
      if (target && !learned(target)) return null;
      const refusedWhenStaged = Buffer.byteLength(draft.skillMd, "utf8") > STAGED_SKILL_FILE_MAX_BYTES;
      if (refusedWhenStaged) return null;
      const skills = deps.skills(bot).filter((skill) => skill.name !== draft.targetName);
      const previous = target ? appSkillText(target.id)?.skillMd ?? null : null;
      const verdict = checkSkillDraft({ action: draft.action, skillMd: draft.skillMd, previous, skills, asked: askedForSkill(deps.lastAsk(threadId)) });
      return verdict.ok ? null : `Not saved: ${verdict.reason}.`;
    },
  };
}
