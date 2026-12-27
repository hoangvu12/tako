export type SkillUndoStep = { name: string; botId: string; device: string } & (
  | { step: "added"; revision: string }
  | { step: "removed"; revision: string }
  | { step: "switch"; was: boolean });

/** What a bot changed in its own or another bot's skills when the person asked, as the chat's one line with Undo says it. */
export interface SkillsChange {
  did: "add" | "enable" | "disable" | "remove";
  skills: string[];
  bots?: string[];
  undo: SkillUndoStep[];
}
