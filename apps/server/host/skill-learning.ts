import { checkSkillDraft, type DraftNeighbour } from "../skill-draft-check.ts";
import { askedForSkill } from "../skill-learn.ts";
import { listSkills, readSkillFile, STAGED_SKILL_FILE_MAX_BYTES } from "../skills.ts";

export interface SkillLearningDeps {
  teamSkills: (botId: string) => readonly DraftNeighbour[];
  /** The text of the conversation's latest message from the person. */
  lastAsk: (threadId: string) => string;
  routineRun: (threadId: string) => boolean;
}

export interface SkillDraft {
  action: "create" | "update";
  skillMd: string;
  targetName?: string;
}

export function createSkillLearning(deps: SkillLearningDeps) {
  return {
    /** Why skill_manage may not save this draft in this conversation, said to the bot, or null when it may. */
    refusal(botId: string, threadId: string, draft: SkillDraft): string | null {
      if (draft.action === "create" && deps.routineRun(threadId)) return "A routine run saves no new skill. Finish the run without it.";
      const refusedWhenStaged = Buffer.byteLength(draft.skillMd, "utf8") > STAGED_SKILL_FILE_MAX_BYTES;
      if (refusedWhenStaged) return null;
      const skills = [...listSkills(botId), ...deps.teamSkills(botId)].filter((skill) => skill.name !== draft.targetName);
      const previous = draft.action === "update" && draft.targetName ? readSkillFile(botId, draft.targetName) : null;
      const verdict = checkSkillDraft({ action: draft.action, skillMd: draft.skillMd, previous, skills, asked: askedForSkill(deps.lastAsk(threadId)) });
      return verdict.ok ? null : `Not saved: ${verdict.reason}.`;
    },
  };
}
