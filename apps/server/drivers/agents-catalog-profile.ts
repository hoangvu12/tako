// The TAKO_* switches the harness gives the agents proxy, read into the profile agents-catalog.ts lists tools for.
import { takoSurfaceFromEnv, type TakoSurface } from "./tako-commands.ts";

/** Which tools a conversation is shown, the same on every one of its turns. Presentation only: the server still
 * authenticates and scopes every call. */
export interface CatalogProfile {
  skillAuthoring: boolean;
  voiceNotes: boolean;
  /** This bot's research switch is on: x_search is mounted (its free routes need no key). Absent means off. */
  xResearch?: boolean;
  research?: boolean;
  memoryEnabled?: boolean;
  /** This bot may read other bots' chats: session_search takes bot. Absent means off; the server sets it unless the
   * person turned it off. */
  readsOtherChats?: boolean;
  /** The section's Chief of Staff; the server refuses Chief-only tools to every other bot. */
  chief: boolean;
  /** Only for Watcher's own tool. Never written into a schema: a list that names its bot can't share a prompt cache with other bots. */
  botId: string;
  /** The person's Tako with a Chief's powers: its notification tools are mounted. */
  tako?: boolean;
  /** A direct chat whose bot may pick where it works (Works on is not Off and no team computer is its own): select_computer
   * is mounted, and the harness refuses a pick on any turn but a person's own message. */
  computerSelection?: boolean;
  /** The engine searches the web on its own at no cost to the person (Claude Code, Codex): the paid web_search_many is
   * not mounted. Absent means off. */
  nativeWeb?: boolean;
  /** The engine has no fetch of its own: read_pages is mounted. Absent means off. */
  pageReader?: boolean;
  devices?: boolean;
  builtInBrowser?: boolean;
  workerThread?: boolean;
  takoCli?: TakoSurface;
}

/** Everything is off unless the harness says "1". */
export function catalogProfileFromEnv(env: NodeJS.ProcessEnv): CatalogProfile {
  const takoCli = takoSurfaceFromEnv(env);
  return {
    skillAuthoring: env.TAKO_SKILL_AUTHORING_ENABLED === "1",
    voiceNotes: env.TAKO_VOICE_NOTES === "1",
    xResearch: env.TAKO_X_RESEARCH === "1",
    research: env.TAKO_RESEARCH === "1",
    memoryEnabled: env.TAKO_MEMORY_ENABLED !== "0",
    readsOtherChats: env.TAKO_READS_OTHER_CHATS === "1",
    chief: env.TAKO_CHIEF_OF_STAFF === "1",
    botId: env.TAKO_BOT_ID ?? "",
    tako: env.TAKO_DEFAULT_BOT === "1",
    computerSelection: env.TAKO_COMPUTER_SELECTION === "1",
    nativeWeb: env.TAKO_NATIVE_WEB === "1",
    pageReader: env.TAKO_PAGE_READER === "1",
    ...(env.TAKO_DEVICES === "1" ? { devices: true } : {}), ...(env.TAKO_BUILT_IN_BROWSER === "1" ? { builtInBrowser: true } : {}), ...(env.TAKO_OPENED_THREAD === "1" ? { workerThread: true } : {}),
    ...(takoCli ? { takoCli } : {}),
  };
}
