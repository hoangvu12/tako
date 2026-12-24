/** What an engine tells its model by itself, without rewriting the start of the conversation, when a skill is linked or unlinked. */
export type SkillNews = "changes" | "additions" | "nothing";

/** Engines that take the folder with the bot's skills beside the turn's folder: Claude Code (2.1.354) with `--add-dir`,
 * Codex (0.179.0) with `skills/extraRoots/set`, Pi (1.11.0) with `--skill`, Grok (1.0.41 to 1.0.116) with a plugin folder. */
const LISTS_FROM_ANY_FOLDER: Readonly<Record<string, SkillNews>> = { claudeAgent: "additions", codex: "changes", grokAgent: "changes", piAgent: "nothing" };

/** Engines that list the `.agents/skills` or `.claude/skills` of the turn's own folder only: DeepSeek Harness 0.3.0,
 * Kimi 2.11.0, Copilot 1.0.129, Gemini 0.74.1, OpenCode 1.19.6, Qwen 0.31.1. Antigravity, Cline, Cursor, Droid, Hermes and Muse Code were not checked. */
const LISTS_FROM_TURN_FOLDER: Readonly<Record<string, SkillNews>> = {
  deepseekAgent: "changes", kimiAgent: "changes", copilotAgent: "nothing", geminiAgent: "nothing", opencodeGo: "nothing", qwenAgent: "nothing",
};

/** Null for an engine that does not list the bot's skills there. Pi announces changes to a model that takes later system messages. */
export function engineSkillNews(driverKind: string, inPrivateFolder: boolean, laterSystemMessages: boolean): SkillNews | null {
  if (driverKind === "piAgent" && laterSystemMessages) return "changes";
  return LISTS_FROM_ANY_FOLDER[driverKind] ?? (inPrivateFolder ? LISTS_FROM_TURN_FOLDER[driverKind] : undefined) ?? null;
}
