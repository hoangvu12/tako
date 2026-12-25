import { TOOL_BRIDGE_ENV } from "./agents-bridge.ts";
import { TAKO_CLI_ENV } from "./tako-commands.ts";
import { TOOL_LIMIT_ENV } from "../tool-count-limit.ts";
import { TOOL_SCHEMA_PROFILE_ENV } from "../tool-schema-profile.ts";

/** "1" from the Claude driver: only the hot tools load up front, the rest wait behind Claude Code's tool search. */
export const AGENTS_DEFER_ENV = "TAKO_AGENTS_DEFER";

/** The settings the harness gives the agents MCP server, and the only ones a request may carry over HTTP. */
export const AGENTS_MCP_ENV = ["TAKO_BOT_ID", "TAKO_THREAD_ID", "TAKO_TURN_DEPTH", "TAKO_EXTERNAL_RUNTIME", "TAKO_CHIEF_OF_STAFF",
  "TAKO_SKILL_AUTHORING_ENABLED", "TAKO_MEMORY_ENABLED", "TAKO_VOICE_NOTES",
  "TAKO_X_RESEARCH", "TAKO_RESEARCH", "TAKO_DEFAULT_BOT", "TAKO_COMPUTER_SELECTION", "TAKO_NATIVE_WEB", "TAKO_PAGE_READER", "TAKO_READS_OTHER_CHATS", "TAKO_DEVICES", "TAKO_BUILT_IN_BROWSER", "TAKO_OPENED_THREAD", AGENTS_DEFER_ENV, TOOL_BRIDGE_ENV, TOOL_LIMIT_ENV, TOOL_SCHEMA_PROFILE_ENV, TAKO_CLI_ENV] as const;
