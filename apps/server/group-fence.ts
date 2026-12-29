// Security invariant: a chat-app group's turn acts on the words of anyone in that group, so everything is allow-only, for
// the turn and for whatever comes after it in that conversation:
// - the engine runs confined (no shell, no reads outside the thread's own empty folder) and at Ask, whatever the bot's
//   level, with no saved allowance; only the web search of Claude and Codex runs without asking, and no page is opened live unasked
//   (a Read-only bot is not asked for either: it may look, and is refused the rest);
//   Codex's search takes addresses too, so it reads only the copies its maker stored of public pages;
//   an engine that cannot be confined doesn't take the call;
// - of a turn's tools only the engine's hooks are mounted: no computer, browser, phone, connected apps, MCP servers, data
//   or Tako's own tools, so it can start, schedule, change or remember nothing;
// - of Tako's own routes it may reach only the engine's hooks and the paging of its own long results;
// - its system prompt keeps the bot's standing instructions, its saved memory and the rules for reading who sent a line,
//   and nothing about the person or their work;
// - what it says never reaches the person's other conversations, and its problems are no report to a Chief, whose turn has
//   tools and would read its words.
export const GROUP_ALLOWED_TOOLS: ReadonlySet<string> = new Set(["hooks"]);
export const GROUP_ALLOWED_PARTS: ReadonlySet<string> = new Set(["memory", "memory-changes", "webhook", "coordination", "channel"]);
const GROUP_ALLOWED_ROUTES: ReadonlySet<string> = new Set([
  "GET /api/internal/read-file",
  "POST /api/internal/tool-output",
  "POST /api/internal/hook",
]);

export const GROUP_REFUSAL = "Everybody in this group can write here, so it can only answer from what this bot already knows and the web.";
export const GROUP_ENGINE_REFUSAL = "I can't answer in a group with the AI I run on now: it can't be kept away from my owner's things. My owner can pick Claude or Codex for me in Tako.";

export const groupSearchesTheWeb = ({ provider, tool }: { provider: string; tool: string }): boolean => provider === "claudeAgent" && tool === "WebSearch";

export function groupRouteRefused(method: string, path: string): boolean {
  return !GROUP_ALLOWED_ROUTES.has(`${method.toUpperCase()} ${path}`);
}
