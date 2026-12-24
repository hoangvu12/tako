export type EngineAnnounces = "on-and-off" | "on-only" | "neither";

/** Engines that take the folder with the bot's skills beside the turn's folder: Claude Code (2.1.354) with `--add-dir`,
 * Codex (0.179.0) with `skills/extraRoots/set`, Pi (1.11.0) with `--skill`, Grok (1.0.41 to 1.0.116) with a plugin folder. */
const LISTS_FROM_ANY_FOLDER: Readonly<Record<string, EngineAnnounces>> = { claudeAgent: "on-only", codex: "on-and-off", grokAgent: "on-and-off", piAgent: "neither" };

/** Engines that list the `.agents/skills` or `.claude/skills` of the turn's own folder only: DeepSeek Harness 0.3.0,
 * Kimi 2.11.0, Copilot 1.0.129, Gemini 0.74.1, OpenCode 1.19.6, Qwen 0.31.1. */
const LISTS_FROM_TURN_FOLDER: Readonly<Record<string, EngineAnnounces>> = {
  deepseekAgent: "on-and-off", kimiAgent: "on-and-off", copilotAgent: "neither", geminiAgent: "neither", opencodeGo: "neither", qwenAgent: "neither",
};

export function announcedByEngine(driverKind: string, inPrivateFolder: boolean, systemMessagesMidConversation: boolean): EngineAnnounces | "not-listed" {
  if (driverKind === "piAgent" && systemMessagesMidConversation) return "on-and-off";
  return LISTS_FROM_ANY_FOLDER[driverKind] ?? (inPrivateFolder ? LISTS_FROM_TURN_FOLDER[driverKind] : undefined) ?? "not-listed";
}
