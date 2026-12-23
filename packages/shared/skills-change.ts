/** Whom a bot switched skills for: the bots' names, or every bot. */
export type SkillsChangeBots = string[] | "everyone";

/** One thing Undo puts back. `botId` and `device` name the bot whose switch it was. */
export type SkillUndoStep =
  | { step: "added"; id: string; revision: string }
  | { step: "removed"; id: string; revision: string }
  | { step: "text"; id: string; from: string; to: string }
  | { step: "everyBot"; id: string; was: boolean }
  | { step: "switch"; name: string; id?: string; botId: string; device: string; was: boolean };

/** What a bot changed in the app's skills when the person asked, as the chat's one line with Undo says it. */
export interface SkillsChange {
  did: "import" | "add" | "update" | "enable" | "disable" | "remove";
  skills: string[];
  bots?: SkillsChangeBots;
  undo: SkillUndoStep[];
}
