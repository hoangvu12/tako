// Security invariant: a Bot API turn acts on a stranger's words with a key anyone may have copied, and a chat-app group's
// turn on the words of anyone in that group, so for both everything is allow-only, for the turn and for whatever comes after it in that conversation:
// - the engine runs confined (no shell, no reads outside the thread's own empty folder) and at Ask, whatever the bot's
//   level, with no saved allowance; an engine that cannot be confined doesn't take the call;
// - of a turn's tools only the engine's hooks are mounted: no computer, browser, phone, connected apps, MCP servers, data
//   or dusk bot's own tools, so it can start, schedule, change or remember nothing;
// - of dusk bot's own routes it may reach only the engine's hooks and the paging of its own long results;
// - its system prompt keeps the bot's standing instructions, its saved memory and the rules for reading who sent a line,
//   and nothing about the person or their work;
// - what it says never reaches the person's other conversations, and its problems are no report to a Chief, whose turn has
//   tools and would read its words.
import type { WireTask } from "../../packages/shared/wire.ts";

export const BOT_API_TOOLS: ReadonlySet<string> = new Set(["hooks"]);
export const BOT_API_PARTS: ReadonlySet<string> = new Set(["memory", "memory-changes", "webhook", "coordination", "channel"]);
const ROUTES: ReadonlySet<string> = new Set([
  "GET /api/internal/read-file",
  "POST /api/internal/tool-output",
  "POST /api/internal/hook",
]);

export const BOT_API_REFUSAL = "This call came in through the Bot API, so it can only answer from what this bot already knows.";

/** What a person hears on typing into an API thread whose engine can't be confined: the thread is why, not their Cloud. */
const BOT_API_ENGINE_REFUSAL = "This thread came in through the Bot API, and this bot's AI can't work in it. Start a new conversation.";

const GROUP_REFUSAL = "Everybody in this group can write here, so it can only answer from what this bot already knows and the web.";
const GROUP_ENGINE_REFUSAL = "I can't answer in a group with the AI I run on now: it can't be kept away from my owner's things. My owner can pick Claude or Codex for me in Tako.";

export function lockWords(task: Pick<WireTask, "chatGroup"> | null | undefined): { refusal: string; engine: string } {
  return task?.chatGroup ? { refusal: GROUP_REFUSAL, engine: GROUP_ENGINE_REFUSAL } : { refusal: BOT_API_REFUSAL, engine: BOT_API_ENGINE_REFUSAL };
}

export function botApiRouteRefused(method: string, path: string): boolean {
  return !ROUTES.has(`${method.toUpperCase()} ${path}`);
}
