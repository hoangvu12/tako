import { ACTION_KINDS, type ActionKind } from "../../../packages/shared/action-kinds.ts";

const UNASKED_UNTIL_THE_SECOND_AI: ReadonlySet<ActionKind> = new Set<ActionKind>(["make-bot", "own-work", "your-words"]);
const UNASKED_THOUGH_THEIR_KIND_ASKS: ReadonlySet<string> = new Set([
  "provider.connect", "engine.unhide", "mcp.sign-out", "desktop.add-workspace", "browser-engine.install", "voice.local-prepare",
]);

export const asksToday = ({ id, kind }: { id: string; kind: ActionKind }): boolean =>
  ACTION_KINDS[kind].asks !== "never" && !UNASKED_UNTIL_THE_SECOND_AI.has(kind) && !UNASKED_THOUGH_THEIR_KIND_ASKS.has(id);
