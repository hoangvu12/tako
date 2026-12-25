export const takoBotCliOn = (): boolean => process.env.TAKO_BOT_CLI === "1";
export const takoBotCliKeepsTools = (): boolean => process.env.TAKO_BOT_CLI_KEEP_TOOLS === "1";
export const takoBotScriptOn = (): boolean => process.env.TAKO_BOT_SCRIPT === "1";

export const TAKO_CLI_ENV = "DUSK_TAKO_CLI";
export const TAKO_SCRIPT_ENV = "DUSK_TAKO_SCRIPT";
export const TAKO_SCRIPT_TOOL = "run_tako_script";

export type TakoSurface = "tools" | "commands";

export function takoSurfaceFromEnv(env: NodeJS.ProcessEnv): TakoSurface | undefined {
  const value = env[TAKO_CLI_ENV];
  return value === "tools" || value === "commands" ? value : undefined;
}

export const TAKO_COMMAND_TOOL_NAMES: ReadonlySet<string> = new Set([
  "read_file", "assignment_status", "assignment_control", "list_bots", "get_bot", "usage_limits",
  "create_document", "update_document", "list_documents", "list_threads", "close_thread", "start_thread",
  "message_thread", "read_thread", "stop_thread", "list_engines", "list_models", "create_tracked_tasks", "list_tracked_tasks",
  "update_tracked_tasks", "create_bot", "list_team_setup", "list_team_library", "web_search_many", "x_search",
  "research_search", "research_endpoint", "research_call", "tell_me_about", "commitment",
  "manage_bot_skills", "list_devices", "memory_update", "retry_thread", "recall_memory", "session_search",
  "trigger_info", "trigger", "delete_trigger", "wait_until", "list_waits", "cancel_wait", "background_job", "read_skill",
  "skills_list", "skill_manage", "read_pages", "list_unread_notifications", "mark_notifications_read",
]);

export const TAKO_ACTION_TOOL = "tako_action";

export const TAKO_COMMANDS: ReadonlySet<string> = new Set([...TAKO_COMMAND_TOOL_NAMES, TAKO_ACTION_TOOL]);

export function listedOn(surface: TakoSurface | undefined, name: string): boolean {
  if (surface === undefined) return true;
  return surface === "tools" ? !TAKO_COMMAND_TOOL_NAMES.has(name) : TAKO_COMMANDS.has(name);
}

export const TAKO_REFUSED_CODE = -32003;

export const commandName = (tool: string): string => tool.replaceAll("_", "-");
export const toolName = (command: string): string => command.replaceAll("-", "_");
