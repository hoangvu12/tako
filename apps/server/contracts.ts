// Ported from upstream's provider contracts with Promises for Effect and listeners for Stream; shapes and names are kept.

import type { ApprovalMode } from "../../packages/shared/approval-mode.ts";
import type { WireCommand } from "../../packages/shared/bot-work.ts";
import type { ToolIdentity, ToolScope } from "../../packages/shared/tool-scope.ts";
import type { EffortLevel } from "../../packages/shared/wire.ts";
import type { ModelsProblem } from "../../packages/shared/models-problem.ts";
import type {
  DriverKind, InstanceId, ModelVariantOption, RuntimeEventListener, ThreadId, TurnId,
} from "../../packages/shared/runtime-events.ts";
import type { ProviderIcon } from "../../packages/shared/provider-icon.ts";
import type { ChatBackup, ChatCompletion } from "./drivers/chat-fallback.ts";

export type { CloudBackend, EffortLevel, ModelSelection } from "../../packages/shared/wire.ts";
export type {
  DriverKind, InstanceId, ModelVariantOption, ModelVariantState, RuntimeEvent,
  RuntimeEventBase, RuntimeEventListener, ThreadId, TurnId,
} from "../../packages/shared/runtime-events.ts";


export type ProviderErrorCode =
  | "missing_cli"
  | "invalid_credentials"
  | "inactive_subscription"
  /** The account has no credit left for a pay-as-you-go model. */
  | "insufficient_funds"
  | "quota_or_region_restriction"
  | "upstream_outage"
  | "model_catalog_outage";

/** The attempt never reached a prompt or client-side action and its process stopped, so the harness may recover it. */
export class TurnNotStartedError extends Error {
  readonly turnId: TurnId;

  constructor(turnId: TurnId, message: string) {
    super(message);
    this.name = "TurnNotStartedError";
    this.turnId = turnId;
  }
}

/** The CLI refused sign-in before any model or tool activity, and its process stopped. `known`: refused here because the
 * engine is already known to be signed out, so it is no new refusal. */
export class TurnAuthenticationRefusedError extends TurnNotStartedError {
  override readonly name = "TurnAuthenticationRefusedError";
  readonly known: boolean;

  constructor(turnId: TurnId, message: string, known = false) {
    super(turnId, message);
    this.known = known;
  }
}

/** The engine's usage limit refused the turn before any model or tool activity (or is known to be refusing until
 * `resetsAt`), and no process of it is running the turn. `scope`: the limit is the account's on that engine, or one
 * model's own window ("model") or extra usage credits ("credits"), which leave the engine's other models working.
 * `known`: refused here by a limit already noted, so it is no new refusal. */
export class TurnUsageLimitRefusedError extends TurnNotStartedError {
  override readonly name = "TurnUsageLimitRefusedError";
  readonly resetsAt: number | undefined;
  /** "provider": not a limit; the model's provider failed a turn before it did anything, a few minutes ago. */
  readonly scope: "engine" | "model" | "credits" | "provider";
  readonly known: boolean;

  constructor(turnId: TurnId, message: string, resetsAt?: number, scope: "engine" | "model" | "credits" | "provider" = "engine", known = false) {
    super(turnId, message);
    this.resetsAt = resetsAt;
    this.scope = scope;
    this.known = known;
  }
}

/** Variants are opaque provider IDs, not the cross-engine effort enum. */
export function isModelVariant(value: unknown): value is string {
  return typeof value === "string" && value.length > 0 && value.length <= 256 &&
    value.trim() === value && !/\p{Cc}/u.test(value);
}

/** An image already admitted to the private attachment store; drivers get this, never a host path in the prompt. */
export interface TurnImageInput {
  path: string;
  mime: "image/png" | "image/jpeg" | "image/gif" | "image/webp";
  bytes: number;
}

// `driver` is any slug: an unknown driver round-trips as an unavailable shadow snapshot.
export interface InstanceConfig {
  driver: DriverKind;
  displayName?: string;
  accentColor?: string;
  /** Presentation override for this instance only. */
  icon?: ProviderIcon;
  environment?: Record<string, string>;
  enabled?: boolean;
  /** Left out of every model list, picker and automatic choice; the engine itself (its CLI and sign-in) is untouched. */
  hidden?: boolean;
  /** The person said to use this provider. One found on this computer (its CLI and sign-in) without it is offered, never
   * picked on its own; one with a CLI path set, or that a bot, a conversation or the default already uses, counts as chosen. */
  chosen?: boolean;
  /** Picker group over the driver's default: an `openai-compat` instance on a provider's own key is "api". */
  access?: EngineAccess;
  config?: unknown;
}

export type InstanceConfigMap = Record<InstanceId, InstanceConfig>;

/** `allowed-once` grants only the asked-about action; `unavailable` is the fail-closed default: no answerer, no action. */
export type RequestOutcome = "allowed-once" | "rejected" | "answered" | "unavailable";

// Sessions start implicitly on the first turn; resumeCursor carries the provider-native continuation (e.g. a Claude session id).
export interface SendTurnInput {
  threadId: ThreadId;
  /** Drivers namespace process-level resources (broker socket, CLI session) by botId too: threadIds may coincide across bots. */
  botId?: string;
  text: string;
  /** Reasserted every turn so a resumed native session cannot keep a stale, more permissive mode. */
  approvalMode?: ApprovalMode;
  /** The conversation's level right now, which the person may change while the turn runs. A driver that gates its own
   * tool calls reads it before each one; a native engine keeps `approvalMode` until its next turn. */
  approvalModeNow?: () => ApprovalMode;
  /** How long this turn's approval cards wait for an answer; absent, the engine's own rule. */
  approvalWaitMs?: number;
  /** Fresh owner selection, independent of execution approval and resume state. */
  toolScope?: ToolScope;
  /** A guest turn: no shell or command execution, no reads outside its folder. Sent only to drivers whose guestTurns is "confined". */
  guestConfined?: boolean;
  /** Why this turn is confined, in the owner's words, for a refusal to end with. */
  confinedWhy?: string;
  /** Images for this user turn only; kept out of replay transcripts. */
  images?: TurnImageInput[];
  model?: string;
  effort?: EffortLevel;
  variant?: string;
  resumeCursor?: unknown;
  /** Start without the previous native context or retained process; wins over resumeCursor. */
  sessionReset?: boolean;
  /** Drivers with `nativeCompact`: this turn is the engine's own compaction of the resumed session, `focus` what its
   * summary keeps; `text` is ignored. */
  compact?: { focus: string };
  /** Hold the startup ACK until prompt dispatch (Claude: first model activity); a retired transient setup failure or sign-in refusal may reject with TurnNotStartedError. */
  startupRecovery?: boolean;
  /** Given to a driver with `capabilities.engineAdmission`: awaited right before it starts an engine process ("process") or
   * adds this thread's session to the running one whose pid is `joining` ("session"); rejects with TurnNotStartedError when
   * the turn is stopped first. */
  engineAdmission?: (start: "process" | "session", joining?: number) => Promise<void>;
  /** The turn with the conversation replayed inline, sent once on a fresh session when the provider refuses resumeCursor before reading the prompt. */
  recoveryText?: string;
  /** Prior turns for transcript-replay providers (API-backed drivers). */
  transcript?: Array<{ role: "user" | "assistant"; text: string }>;
  /** Bot persona (name/title/description) as a system prompt. */
  system?: string;
  /** `system` without its volatile sections (systemVolatile). A per-thread CLI process keys on this half; request-per-turn drivers
   * carry the volatile half in the newest user message so the cached prefix stays byte-identical. */
  systemStable?: string;
  systemVolatile?: string;
  /** The message tags teammates, so digest-based delivery must not suppress the mentions note even when it is unchanged. */
  mentionTurn?: boolean;
  /** The bot will likely browse, so a driver may load browser tools up front rather than behind tool search. */
  preloadBrowserTools?: boolean;
  /** The bot will likely use its computer, so a driver may load the computer's tools up front rather than behind tool search. */
  preloadComputerTools?: boolean;
  /** Per-bot integrations the driver may hand to the agent as tools. */
  integrations?: {
    /** Tako's own tools for the person's connected apps; each call is checked and asked about on the server. */
    apps?: { command: string; args: string[]; env: Record<string, string> };
    /** Stdio bridge to the selected host desktop, Local VM or sandboxed VPS computer. Provider credentials stay in the harness. */
    localComputer?: { command: string; args: string[]; env: Record<string, string> };
    /** Loopback URL and turn-scoped bearer for the engine's hook helper; hooks observe and inject context, never decide state. */
    hooks?: { url: string; token: string };
    secretRun?: { url: string; tokenFile: string; commandDir: string };
    /** The `tako` command for the engine's own shell: the command tools, under this turn's own bearer. */
    takoCli?: { url: string; tokenFile: string; commandDir: string };
    /** Peer-agent MCP proxy (list_bots / coordinate_bots); the harness owns turns, permissions and recursion limits. */
    agents?: { command: string; args: string[]; env: Record<string, string> };
    /** The built-in browser's MCP proxy: one tab per bot, in its own persistent partition. */
    browser?: { command: string; args: string[]; env: Record<string, string> };
    /** This computer's shell (run_command, find_files) for an engine with none of its own, on the desktop app's own server.
     * `insteadOfVm`: the turn has no Local VM or VPS desktop, so a vm_exec call runs here as run_command, asked as it is. */
    shell?: { command: string; args: string[]; env: Record<string, string>; box?: { rw: string[]; botId?: string }; insteadOfVm?: true };
    /** The Data tools' MCP proxy: DuckDB on this bot's own database. */
    data?: { command: string; args: string[]; env: Record<string, string> };
    /** The Email tools' MCP proxy: the harness holds the passwords and the per-bot verdict. */
    email?: { command: string; args: string[]; env: Record<string, string> };
    /** dweb daemon tools; `url` is the dweb HTTP base. */
    dweb?: { url: string };
    /** The user's MCP servers, mounted without any pre-allow; a driver skips a kind it cannot speak. */
    custom?: Record<string, McpServerSpec>;
    /** The `custom` servers this turn mounts through an MCP Apps observer; `extension`: advertise the
     * UI extension (false once the server refused it). A server not named here is mounted unchanged. */
    mcpApps?: Record<string, { extension: boolean }>;
    /** Characters of one tool result per `custom` server; 0 = never trim, a missing name = the app default. */
    customResultBudgets?: Record<string, number>;
  };
  cwd?: string;
  /** The MCP servers in Codex's own config.toml: whether this bot has each, and the `custom` server that is the same one. */
  codexMcpEntries?: ReadonlyArray<{ theirName: string; on: boolean; standsFor?: string }>;
  /** The servers in `custom` that come from the person's AI apps: a project's own server of the same name goes before them. */
  ownMcpNames?: readonly string[];
  /** The person's Claude Code servers that `custom` holds under another name: theirs, then the one in `custom`. */
  claudeMcpNames?: ReadonlyArray<readonly [string, string]>;
  /** The person's own Claude Code folder (`~/.claude`): the turn also follows its CLAUDE.md, and its settings.json's hooks,
   * attribution, deny and ask rules and env, never what could change its account or model, and what could approve an action only with `ownEngineSetup`. */
  claudeUserSetupDir?: string;
  ownEngineSetup?: boolean;
  /** The bot's own skills, for an engine that lists skills itself: the folder of each, and the folder that links them
   * from its `.claude/skills` and `.agents/skills`. */
  ownSkills?: { folders: readonly string[]; linkedIn: string };
  /** The bot's own Claude Code settings: `.claude/settings.json` in its working folder, else in its own folder. A Claude
   * turn in any other folder takes their hooks, plugins, permission rules and env. */
  botSettingsFile?: string;
  /** The skills of the project folder this turn works in; only an `on` one may the engine use by itself. */
  projectSkills?: readonly { name: string; file: string; on: boolean }[];
  /** Per-call ceiling (ms) for this turn's MCP tools; absent is the driver's default (10 min). */
  mcpCallTimeoutMs?: number;
  /** Times an API-model turn that answers after a failed tool call, without saying what failed, is sent back to fix it
   * (`loopGuard.correctiveRounds`); absent is the driver's default (2); never after a denial. */
  toolErrorCorrectiveRounds?: number;
  /** The chat-completions AIs a chat-engine turn falls back to, best first, when its own AI's provider refuses or drops a
   * request after its retries; read only on such a failure: `limit` for a usage or rate limit, `outage` for anything else. */
  chatBackups?: (why: "limit" | "outage") => readonly ChatBackup[];
}

/** An MCP server this machine starts and talks to over stdio. */
export interface StdioMcpSpec {
  command: string;
  args: string[];
  env: Record<string, string>;
}

/** An MCP server over streamable HTTP (`http`) or the older SSE transport; header values are credentials and never go on argv. */
export interface RemoteMcpSpec {
  type: "http" | "sse";
  url: string;
  headers: Record<string, string>;
}

export type McpServerSpec = StdioMcpSpec | RemoteMcpSpec;

export interface TurnStartResult {
  turnId: TurnId;
}

export interface ProviderAdapter {
  readonly provider: DriverKind;
  /** What the engine runs in its own shell. Absent: it doesn't report its commands. */
  commands?: {
    /** Ended ones included, with their state and end time. */
    list(threadId: ThreadId): readonly WireCommand[];
    /** What a command of the list printed, newest last; null for any other. */
    output(threadId: ThreadId, id: string): Promise<{ text: string; truncated: boolean } | null>;
    stop(threadId: ThreadId, id: string): Promise<boolean>;
    onChange(listener: (threadId: ThreadId) => void): () => void;
  };
  readonly capabilities: {
    sessionModelSwitch: "in-session" | "unsupported";
    /** The driver mounts integrations.agents. Every *Mcp flag guards one rule: never tell a bot about tools its driver cannot mount. */
    agentsMcp?: boolean;
    /** The driver mounts isolated computer MCP descriptors. */
    computerMcp?: boolean;
    /** The driver mounts integrations.apps. */
    appsMcp?: boolean;
    /** The engine's tool search finds an MCP tool by the name its server gives it, dots and all (Claude Code's
     * `select:`), so the connected-app tools are offered as gmail.search_emails rather than gmail_search_emails. */
    mcpToolsFoundByName?: boolean;
    /** The driver can mount the built-in browser MCP. */
    browserMcp?: boolean;
    /** The driver can mount the Data tools MCP. */
    dataMcp?: boolean;
    /** The driver can mount the Email tools MCP. */
    emailMcp?: boolean;
    /** The engine accepts images in the prompt (gates composer paste). */
    images?: boolean;
    /** sendTurn consumes `images` as structured input, so dispatch strips the attachment path from `text`. */
    nativeImageInput?: boolean;
    /** Effort levels the driver can pass to its CLI, ascending; absent hides the control. */
    effortLevels?: readonly EffortLevel[];
    /** Only a model whose catalog entry lists `effortLevels` takes one, and only those levels. */
    effortByModel?: boolean;
    /** A turn's effort is applied to that turn alone: an unset one is the engine's default again, and a change costs no
     *  relaunch or prompt cache. Quick questions then run at low effort (turn-route.ts). */
    effortPerTurn?: boolean;
    /** The driver validates and applies model-specific variant IDs per session. */
    modelVariants?: boolean;
    /** The driver keeps a live session and can take a user message mid-turn (steer). */
    queueing?: boolean;
    /** steer() delivers `images` as structured input; requires queueing and nativeImageInput. */
    steerImages?: boolean;
    /** True only when local MCP calls can reach the human approval channel; full-auto/bypass instances must leave this false. */
    localComputerMcp?: boolean;
    /** The driver mounts integrations.custom. */
    customMcp?: boolean;
    /** A resumeCursor turn runs in that exact native session, or fails, or starts a new one from recoveryText (session.started says
     * `rebuilt`), never a blank one. */
    strictResume?: boolean;
    /** sendTurn can register the harness's hook helper with the engine (integrations.hooks). */
    hooks?: boolean;
    /** sendTurn puts integrations.takoCli's `tako` command in the engine's own shell. */
    takoCli?: boolean;
    /** "confined": sendTurn honours `guestConfined`; absent, a guest turn is refused. */
    guestTurns?: "confined";
    /** false: the engine may stream no reasoning before its first tool call, so a turn's silence is not a sign it is idle. */
    thinkingSignal?: false;
    /** sendTurn calls `engineAdmission` itself before it starts an engine process or joins one. */
    engineAdmission?: boolean;
    /** The tool the model asks the person with: its question and choices become a card they answer with a tap. */
    askTool?: ToolIdentity;
    /** The person can cancel one in-flight tool of the live turn; the turn keeps running and the model sees the cancel. */
    cancelActiveTool?: true;
    /** sendTurn honours `compact` with the engine's own compaction (Claude's /compact, Codex's thread/compact/start, Pi's compact). */
    nativeCompact?: true;
  };
  sendTurn(input: SendTurnInput): Promise<TurnStartResult>;
  /** A chat-completions engine's one streamed request, for another chat engine's turn to fall back to. */
  chatCompletion?: ChatCompletion;
  interruptTurn(threadId: ThreadId, turnId?: TurnId): Promise<void>;
  /** A subagent or command the engine runs in the background is still running, and its end wakes the turn. Absent when
   * the engine never holds a turn for background work. */
  backgroundRunning?(threadId: ThreadId): boolean;
  /** Abort one in-flight tool/command of the live turn; leave the turn running. Absent when the engine cannot. */
  cancelTool?(threadId: ThreadId, itemId: string, turnId?: TurnId): Promise<"cancelled" | "not-running">;
  /** Never throws for a vanished ask: `unavailable` means nobody could take the answer, and the caller treats it as a deny. */
  respondToRequest(
    threadId: ThreadId,
    requestId: string,
    decision: {
      behavior: "allow" | "deny" | "answer";
      message?: string;
      /** "Always allow this session": the provider's own remembered approval; the app keeps no grant of its own. */
      always?: boolean;
    },
  ): Promise<RequestOutcome>;
  /** Deliver a user message into the running turn (drivers with `capabilities.queueing`).
   * - "steered": accepted into the live turn.
   * - "refused": provably not delivered; the caller may queue it.
   * - "indeterminate": maybe delivered; the caller must NOT re-queue, or it could run twice.
   * A driver that cannot read an attached image refuses the whole steer. */
  steer?(threadId: ThreadId, text: string, images?: readonly TurnImageInput[], aside?: SteerAside): Promise<SteerOutcome>;
  /** Whether this thread's live engine writes a quick reply itself to a message steered in with `aside.quickReply`;
   * settles once the engine has said, or false when it never does. */
  quickReplies?(threadId: ThreadId): Promise<boolean>;
  /** Ask the running turn's own model a question beside the turn, answered from everything the turn has read, while the
   * turn carries on. `history` is the conversation's earlier side questions; `messageId` names the steered message the
   * question is about, so the engine can withdraw it once the turn reads that message. Rejects when no turn runs, the
   * engine refuses or `signal` aborts. */
  sideQuestion?(threadId: ThreadId, question: string, history: readonly SideExchange[], signal: AbortSignal, messageId?: string): Promise<string>;
  hasSession(threadId: ThreadId): boolean;
  /** The local process running this thread's engine, while there is one: a long tool call's own processes are under it. */
  enginePid?(threadId: ThreadId): number | undefined;
  /** A Stop this thread's engine never confirmed: end the process that serves this thread alone, its whole tree, so the
   * driver's own close settles the turn. A driver whose process also serves other chats leaves this out: those keep running. */
  forceStop?(threadId: ThreadId): void;
  stopAll(): Promise<void>;
  onEvent(listener: RuntimeEventListener): () => void;
  /** `ping` sends one tool-less forked request without touching the thread's session; `hold` keeps the live session open until
   * `until` (epoch ms; null releases) and says whether one exists. */
  cacheKeepWarm?: {
    ping(threadId: ThreadId, options?: { signal?: AbortSignal }): Promise<CacheWarmPingResult>;
    hold(threadId: ThreadId, until: number | null): boolean;
  };
}

/** Tokens are the ping's own; `costUsd` is notional on a subscription. `busy`: a turn was running and nothing was sent;
 * `limit`: the account's usage limit refused it. */
export type CacheWarmPingResult =
  | { ok: true; input: number; cacheRead: number; cacheWrite: number; output: number; costUsd: number | null; model: string | null }
  | { ok: false; reason: string; busy?: boolean; limit?: boolean };

export type SteerOutcome = "steered" | "refused" | "indeterminate";

/** A person's message steered with its quick reply in mind. `id` is the message's id on the engine. `cancel` fires when
 * a model call takes the message in, or when the engine can no longer answer it; `reply` brings the quick reply an
 * engine writes itself. */
export interface SteerAside {
  id: string;
  quickReply: boolean;
  cancel(): void;
  reply(text: string): void;
}

export interface SideExchange {
  question: string;
  response: string;
}

export interface ProviderSnapshot {
  /** Separate, explicitly authorized ChatGPT-plan billing (not Codex login). */
  chatgptPlan?: boolean;
  /** Ready only through OpenCode's free no-login models (no login, subscription or key of the person's own): a backup that
   * ranks last for a new bot's default and never counts as "an AI already works" in the welcome. */
  freeFallback?: boolean;
  authenticationUnavailableReason?: string;
  state: "available" | "unavailable";
  reason?: string;
  authenticated?: boolean;
  /** Display identity from the provider CLI, never credentials; `method` is a personal login or the workspace API key. */
  account?: { email?: string; organization?: string; method?: "login" | "api-key" };
  version?: string | null;
  /** A non-blocking provider update; the renderer shows the exact terminal command. */
  update?: {
    title: string;
    message: string;
    command: string;
  };
  /** On a subscription a reported cost is notional. */
  billing?: "metered" | "subscription";
  /** A setup condition costing the person without their asking, with nothing to run. */
  warning?: {
    title: string;
    message: string;
  };
}

// How a user installs this engine; onboarding, the picker and settings render from it.
export interface EngineInstall {
  /** Added by the registry: commands run on this server, not its web client. */
  platform?: "darwin" | "win32" | "linux";
  /** One-liner per platform; omit a platform with no such command and the UI falls back to docsUrl. */
  command?: Partial<Record<"darwin" | "win32" | "linux", string>>;
  /** Docs or download page. The only route for GUI-installed engines. */
  docsUrl?: string;
  /** Interactive sign-in run after installing, when install isn't enough. */
  signInCommand?: string;
  /** `command` needs npm on PATH, so the UI can say so when Node is absent. */
  needsNode?: boolean;
  /** The vendor's npm package, for an engine whose `command` is its own installer script: Settings installs it on the
   * server when npm is there, while a terminal keeps the vendor's command. */
  npmPackage?: string;
  /** The vendor's own installer one-liner per platform, run by the app when `command` (npm) can't be: no npm here. */
  installer?: Partial<Record<"darwin" | "win32" | "linux", string>>;
  /** The app downloads and verifies a pinned provider runtime itself. */
  managed?: {
    label: string;
    downloadBytes: number;
  };
  /** The engine needs a key saved in the app rather than a terminal step. */
  settings?: "connections";
  /** The vendor's own build, pinned here, that the app can download, verify and install without Node.js. */
  standalone?: StandaloneRelease;
  /** The app can install this on the server as its own user: the vendor's standalone build when one exists for this
   * platform, otherwise this npm package, otherwise (`script`) the vendor's installer from `command`. Set by the registry,
   * never by a client. */
  server?: { package?: string; standalone?: { version: string; downloadBytes: number }; script?: boolean };
  /** Set by the registry: the CLI runs the copy the app installed, which the person's terminal does not reach. */
  appCopy?: boolean;
}

/** What a client may see of an install descriptor: the standalone pins (URLs, hashes) and installer scripts stay on the server. */
export function clientInstall(install: EngineInstall | undefined): EngineInstall | undefined {
  if (!install) return undefined;
  const { standalone: _pins, installer: _installer, ...shown } = install;
  return shown;
}

/** `${platform}-${arch}`, with `-musl` on a Linux without glibc. */
export type StandalonePlatform =
  | "darwin-arm64" | "darwin-x64"
  | "linux-x64" | "linux-arm64" | "linux-x64-musl" | "linux-arm64-musl"
  | "win32-x64" | "win32-arm64";

export interface StandaloneAsset {
  /** HTTPS, on one of the release's hosts. */
  url: string;
  sha256: string;
  archive: "zip" | "tar.gz" | "raw";
  /** The executable's `/`-separated path inside the archive; a raw download is saved under this name. */
  executable: string;
  /** SHA-256 of the executable itself, checked after unpacking, before reusing a copy and at every start. */
  executableSha256: string;
  /** About how big the download is; a download over twice this is stopped. */
  approxBytes: number;
}

/** One vendor release, written in code and never taken from a request. */
export interface StandaloneRelease {
  /** The AI's display name, for messages. */
  name: string;
  /** Its folder under tools/standalone. */
  engine: string;
  version: string;
  /** Every request, redirects included, must be HTTPS to one of these hosts. */
  hosts: readonly string[];
  /** macOS: the Apple Developer Team ID whose certificate must sign the executable. */
  macTeamId?: string;
  /** Environment for the app's own copy only, such as turning off the vendor's self-updater. */
  runEnv?: Readonly<Record<string, string>>;
  assets: Partial<Record<StandalonePlatform, StandaloneAsset>>;
  /** Program SHA-256s of earlier pinned versions, per platform: a copy of one of those stays usable after the pin moves
   * on, until it is updated. Nothing in the data folder can add to this list. */
  previousPrograms?: Partial<Record<StandalonePlatform, readonly string[]>>;
}

export interface ProviderAuthenticationStart {
  phase: "waiting" | "succeeded";
  flowId: string | null;
  authorizationUrl: string | null;
  expiresAt: string | null;
  /** A short-lived code to enter only at the provider's authorization URL. */
  userCode?: string;
  /** The provider's normal browser sign-in, which returns to http://localhost:`port``path` on the machine running
   * the CLI; a desktop on another machine relays that callback to `completeAuthentication`. */
  loopback?: { authorizationUrl: string; port: number; path: string };
}

export interface ProviderAuthenticationOptions {
  /** The person's browser can return to a loopback here (same machine, or a desktop that relays it): prefer the
   * provider's normal browser sign-in over a device code. */
  browser?: boolean;
}

export interface ProviderAuthenticationStatus extends Omit<ProviderAuthenticationStart, "phase"> {
  phase: "waiting" | "succeeded" | "failed" | "expired" | "cancelled";
  /** Safe, actionable copy; never unfiltered CLI output or credentials. */
  message?: string;
}

export interface ModelCatalog {
  default: string;
  options: Array<{
    id: string;
    label: string;
    custom?: boolean;
    loaded?: boolean;
    /** Upstream provider id (e.g. "zai"), shown as a badge so BYOK duplicates stay distinguishable. */
    provider?: string;
    /** Context window in tokens, when known; sizes the model-facing rebuild. */
    contextWindow?: number;
    /** Takes system messages after the conversation started, so an engine that sends changes that way keeps its start. */
    laterSystemMessages?: true;
    /** Discovery hints; the native session revalidates these before each turn. */
    variants?: ModelVariantOption[];
    /** The levels this model takes, on an engine whose `effortByModel` capability is set. */
    effortLevels?: readonly EffortLevel[];
    /** The organization of the signed-in account turned this model off: the engine would answer with another. */
    orgBlocked?: true;
  }>;
}

/** "gpt-5.4-mini" → "Gpt 5.4 Mini", splitting on the caller's word breaks. */
export function titleCaseModelId(id: string, wordBreaks: RegExp): string {
  return id
    .split(wordBreaks)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

/** A picker label with a second facet (display name, provider host) unless the id already says it. */
export function qualifiedModelLabel(
  id: string,
  qualifier: string | null | undefined,
  options: {
    redundantWhen?: (id: string, qualifier: string) => boolean;
    decorate?: (qualifier: string) => string;
  } = {},
): string {
  const { redundantWhen = () => false, decorate = (facet) => `: ${facet}` } = options;
  if (!qualifier || redundantWhen(id, qualifier)) return id;
  return `${id}${decorate(qualifier)}`;
}

export interface DriverCreateInput<Config> {
  instanceId: InstanceId;
  displayName: string | undefined;
  environment: Record<string, string>;
  enabled: boolean;
  config: Config;
}

export interface TextGenerationUsage {
  model: string;
  input?: number;
  output?: number;
  cachedInput?: number;
  costUsd?: number;
}

export interface TextGenerationOptions {
  signal?: AbortSignal;
  onUsage?: (usage: TextGenerationUsage) => void;
  /** One of this instance's models instead of the driver's quick-call choice: the helper model setting, and the setup
   * card's quick model (side-jobs.ts). */
  model?: string;
  /** How long the caller will wait; drivers with their own process timer use it instead of their default. */
  timeoutMs?: number;
  /** For a bot's own engine whose driver picks a small model of its own. */
  fallback?: SmallModelFallback;
  /** The call fails rather than run unless the driver can prove it has no tools and no MCP servers. */
  toolFree?: true;
}

export interface SmallModelFallback {
  /** The bot's own model on this instance: used instead of a small model the sign-in cannot use, and once more when the provider refuses the small one. */
  model?: string;
  /** Small models this instance refused before: never picked. */
  refused: ReadonlySet<string>;
  onRefused: (model: string) => void;
}

export interface ProviderInstance {
  readonly instanceId: InstanceId;
  readonly driverKind: DriverKind;
  readonly displayName: string | undefined;
  readonly enabled: boolean;
  readonly models: ModelCatalog;
  /** True while the catalog is the driver's fixed list or a failed read's leftover, not a list the engine gave. */
  readonly modelsUnconfirmed?: boolean;
  /** Why its last model list read failed, while it lists no models. */
  readonly modelsProblem?: ModelsProblem;
  /** The models.dev provider (`anthropic`, `openai`, `xai`, `google`) whose names and context windows apply to `models`;
   * unset where the list is fixed by someone else (a company's models, a ChatGPT plan's own list). */
  readonly modelCatalogKey?: string;
  /** Also offer that provider's models released after the newest one `models` lists, for an engine that runs any model id
   * while its own list ships with the app. */
  readonly modelCatalogAdditions?: boolean;
  /** False while the sign-in can refuse a model its catalog lists (Codex on a ChatGPT account): a short message and background text then stay on the bot's own model. */
  readonly quickModelsUsable?: () => boolean;
  /** Refresh a live catalog without recreating the provider instance. */
  readonly refreshModels?: () => Promise<void>;
  /** Reset an account-scoped catalog back to the driver's fixed fallback after sign-out. */
  readonly resetModels?: () => void;
  /** Set while the last run's catalog is still refreshing; a turn awaits it, listen does not. */
  readonly startupModelRefresh?: Promise<void>;
  /** Optional first-party runtime installation and account setup. */
  readonly installRuntime?: (onProgress?: (progress: { phase: "download" | "setup"; received: number; total: number | null }) => void) => Promise<void>;
  readonly startAuthentication?: (options?: ProviderAuthenticationOptions) => Promise<ProviderAuthenticationStart>;
  readonly authenticationMethod?: "browser-pkce" | "paste-code";
  readonly getAuthentication?: (flowId: string) => Promise<ProviderAuthenticationStatus>;
  /** A pasted code or a loopback callback URL; answers the https page to send the browser on to, if any. */
  readonly completeAuthentication?: (flowId: string, callbackUrl: string) => Promise<void | { location?: string }>;
  readonly cancelAuthentication?: () => Promise<void>;
  /** Remove the provider CLI's stored sign-in on this server; never touches another instance's home. */
  readonly signOut?: () => Promise<void>;
  readonly adapter: ProviderAdapter;
  snapshot(): Promise<ProviderSnapshot>;
  /** Cheap one-shot text call (titles, summaries); the signal is a best-effort cap. */
  generateText?(prompt: string, options?: TextGenerationOptions): Promise<string>;
  /** One-shot text for background steps only, on engines whose turns are whole agent processes; never for titles or compaction. */
  generateMemoryText?(prompt: string, options?: TextGenerationOptions): Promise<string>;
  /** Isolated, tool-free permission review; separate from generateText so no security capability is inferred from a generic helper. */
  reviewPermission?(prompt: string, signal?: AbortSignal): Promise<string>;
  dispose(): Promise<void>;
}

/** How an engine is presented in the picker rail.
 *  `subscription`, first-party cloud catalog; Custom is extra.
 *  `custom`, no subscription catalog; Custom is the product.
 *  `api`, a cloud model catalog billed through an API key. */
export type EngineAccess = "subscription" | "custom" | "api";

export interface ProviderDriver<Config = unknown> {
  readonly driverKind: DriverKind;
  readonly metadata: {
    displayName: string;
    supportsMultipleInstances?: boolean;
    access?: EngineAccess;
  };
  /** Omit for engines that need no local binary (API-key drivers). */
  readonly install?: EngineInstall;
  /** Decode the opaque config envelope; throw on invalid (→ shadow). */
  decodeConfig(raw: unknown): Config;
  defaultConfig(): Config;
  readonly models: ModelCatalog;
  /** Owns all per-instance state; must reject, never throw synchronously (a rejection becomes an unavailable shadow snapshot). */
  create(input: DriverCreateInput<Config>): Promise<ProviderInstance>;
}

export type AnyProviderDriver = ProviderDriver<any>;

let eventCounter = 0;
export const newEventId = () => `ev-${Date.now().toString(36)}-${(eventCounter++).toString(36)}`;
export const newId = () => crypto.randomUUID();
