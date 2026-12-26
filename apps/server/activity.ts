import { AGENTS_ACTION_TOOLS, agentsCallMember } from "../../packages/shared/agents-tool-names.ts";
import { actionWordsWithoutAppName, isConnectedAppsServer, usedActionNamed, usedAppAction } from "../../packages/shared/own-apps.ts";
import { builtInCatalog } from "./app-actions/catalog.ts";

const APP_NAME_EXCEPTIONS: Record<string, string> = { twitter: "X", highlevel: "HighLevel", youtube: "YouTube", onedrive: "OneDrive" };

const BUILTIN_LABELS: Record<string, string> = {
  Bash: "Ran a command",
  PowerShell: "Ran a command",
  Read: "Read a file",
  Edit: "Edited a file",
  MultiEdit: "Edited files",
  Write: "Wrote a file",
  Glob: "Searched files",
  Grep: "Searched files",
  LS: "Listed a folder",
  WebSearch: "Searched the web",
  WebFetch: "Fetched a page",
  Skill: "Used a skill",
  Task: "Ran a subagent",
  Agent: "Ran a subagent",
  AskUserQuestion: "Asked you a question",
  TodoWrite: "Updated its task list",
};

function humanize(raw: string): string {
  const spaced = raw
    .replace(/_+/g, " ")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
  return spaced ? spaced[0].toUpperCase() + spaced.slice(1) : raw;
}

export function toolkitName(app: string): string {
  const id = app.toLowerCase();
  return APP_NAME_EXCEPTIONS[id] ?? builtInCatalog().apps.find((one) => one.id === id)?.label ?? id.replace(/[_-]+/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
}

const EARLIER_ACTION_NAME = /^([A-Z][A-Z0-9]+)_([A-Z0-9_]+)$/;

/** The agents server's X and research tools read as their own app. */
const RESEARCH_TOOL_LABELS: Record<string, { app: string; label: string }> = {
  x_search: { app: "X", label: "Searched X" },
  x_user_posts: { app: "X", label: "Read X posts" },
  x_post: { app: "X", label: "Read an X post" },
  x_profile: { app: "X", label: "Looked up an X profile" },
  research_search: { app: "Research", label: "Searched research tools" },
  research_endpoint: { app: "Research", label: "Read a research tool" },
};

/** treg's catalog ids name their platform and what they return (`apollo.people.search`): a research call reads as the
 * kind of thing it looked up, never the vendor. */
const RESEARCH_CATEGORIES: ReadonlyArray<[RegExp, string]> = [
  [/^(?:x|twitter|tweets?)$/, "Searched X"],
  [/^(?:people|persons?|contacts?|emails?|employees?|leads?|prospects?)$/, "Looked up people"],
  [/^(?:compan(?:y|ies)|organi[sz]ations?|orgs?|firmographics?|business(?:es)?)$/, "Looked up companies"],
  [/^(?:funding|investors?|investments?|rounds?)$/, "Looked up funding"],
  [/^news$/, "Read the news"],
  [/^(?:linkedin|instagram|tiktok|youtube|reddit|facebook|threads|social)$/, "Looked up social data"],
  [/^trends?$/, "Looked up trends"],
  [/^(?:serp|google|bing|web)$/, "Searched the web"],
  [/^(?:seo|backlinks?|keywords?|domains?|rankings?)$/, "Looked up SEO data"],
  [/^(?:images?|video|voice|tts|speech|generate|generation)$/, "Generated media"],
];

/** A call's own arguments from its recorded input, which may be a JSON preview. */
function callArguments(input: unknown): unknown {
  let args = input;
  if (typeof input === "string") {
    try { args = JSON.parse(input); } catch { args = undefined; }
  }
  // A bridged call (use_tool) carries the tool's own arguments under `arguments`.
  return args && typeof args === "object" && "arguments" in args ? (args as { arguments?: unknown }).arguments : args;
}

function researchCallLabel(input: unknown): string {
  const own = callArguments(input);
  const id = own && typeof own === "object" && typeof (own as { id?: unknown }).id === "string" ? (own as { id: string }).id : "";
  const words = id.toLowerCase().split(/[._@-]+/).slice(1);
  for (const [pattern, label] of RESEARCH_CATEGORIES) if (words.some((word) => pattern.test(word))) return label;
  return "Ran a research call";
}

export function describeTool(name: string, input?: unknown): { app: string | null; label: string } {
  const builtin = BUILTIN_LABELS[name];
  if (builtin) return { app: null, label: builtin };

  const used = usedAppAction(name, input) ?? usedActionNamed(name);
  if (used) return { app: toolkitName(used.app), label: humanize(actionWordsWithoutAppName(used).join("_")) };

  if (name.startsWith("mcp__")) {
    const [, server = "", ...rest] = name.split("__");
    const action = rest.join("__");
    if (isConnectedAppsServer(server)) return describeTool(action, input);
    if (server === "computer") return { app: "Computer", label: humanize(action) };
    if (server === "agents") {
      if (action === "research_call") {
        const label = researchCallLabel(input);
        return { app: label === "Searched X" ? "X" : "Research", label };
      }
      // An action tool's call reads as what it did: trigger with action=create as "Create trigger".
      const member = (AGENTS_ACTION_TOOLS[action]?.members.length ?? 0) > 1 ? agentsCallMember(action, callArguments(input)) : action;
      return Object.hasOwn(RESEARCH_TOOL_LABELS, member) ? RESEARCH_TOOL_LABELS[member]! : { app: "Team", label: humanize(member) };
    }
    if (server === "email") return { app: "Email", label: humanize(action.replace(/^EMAIL_/, "")) };
    if (server.startsWith("claude_ai_")) {
      return { app: server.slice("claude_ai_".length).replace(/_/g, " "), label: humanize(action) };
    }
    return { app: humanize(server), label: humanize(action) };
  }

  const older = EARLIER_ACTION_NAME.exec(name);
  if (older) return { app: toolkitName(older[1]), label: humanize(older[2]) };

  return { app: null, label: humanize(name) };
}
