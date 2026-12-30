import { serverVersion } from "../environment.ts";
import { codexToolSurfaceArgs } from "./codex-tool-surface.ts";
import { chatgptPlanCodexArgs, managedCodexArgs } from "./codex-launch-args.ts";
import { CALL_CODEX_ARGS, codexHasOnly, codexOpensNoLivePage, codexShellDisabled, GUEST_CONFINED_CODEX_ARGS } from "./codex-guest.ts";
import { TEAM_TOOLS_FAILED, teamToolsFailed } from "./team-tools.ts";
import { enabledMcpMounts, mcpStartupTracker, supportsMcpStartup } from "./codex-mcp-startup.ts";
import { codexMountsOwnMcpOverHttp, codexParallelMcpArgs, type McpApprovalMode, mountMcpServer, OWN_MCP_ENV_FAMILY } from "./codex-mcp-mount.ts";
import { codexDynamicToolReply, codexDynamicToolParams } from "./codex-dynamic-tools.ts"; import { harnessClientFromEnv } from "./agents-client.ts";
import { reportUnsupportedCalls, rolloutMark, type RolloutMark } from "./codex-unsupported-calls.ts";
// The `codex` CLI headless over its app-server JSON-RPC (NDJSON on stdio): completion is
// `turn/completed`, approvals arrive as server→client requests, resumeCursor is the codex thread id.
import { EventEmitter } from "node:events";
import { mkdirSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { homedir } from "node:os";
import { codexConfigChoices, codexConfigMcp, mountedMcpServerName } from "./codex-mcp-names.ts";

import { DATA_DIR, stripWorkspaceCredentialEnv } from "../config.ts";
import { secretRunEnv } from "../secret-run-command.ts";
import { engineReadScope } from "./engine-read-scope.ts";
import { assertProfileApplied, callApprovalParams, namedApprovalParams, withResolvedSandbox, type CodexApprovalParams } from "./codex-read-profile.ts";
import { laterStartup, openStartupModelCatalog, unconfirmedModelCatalog, writeStartupModelCache } from "../startup-model-catalog.ts";
import { ChatGptPlanAuthController } from "./chatgpt-plan-auth.ts";
import { captureCliTree, cliVersionReader, describeSpawnFailure, execCli, killCliTree, spawnCli, waitForExit } from "../procs.ts";
import { CodexAppServerPool, codexSpawnKey, codexWarmEnabled, type CodexUsageTotal } from "./codex-app-server-pool.ts";
import { codexSkillsOff } from "./codex-skills.ts";
import { compactedSize, noteCompactedSize } from "./codex-context.ts"; import { codexCommands } from "./codex-commands.ts"; import { createEngineCommands } from "./engine-commands.ts";
import { codexLaunch, codexLaunchSlot, codexRpcTimeoutMs, keepStopping, RELAUNCH_EXIT_WAIT_MS, spawnHoldingSlot, tryCodexLaunchSlot } from "./codex-process.ts";
import { isReservedMcpEnvEntry } from "../mcp-registry.ts";
import { HARNESS_SET_MCP_ENV } from "../mcp-app-catalog.ts";

import type {
  DriverCreateInput,
  McpServerSpec,
  ModelCatalog,
  ProviderDriver,
  ProviderInstance,
  ProviderSnapshot,
  RuntimeEvent,
  RuntimeEventListener,
  SendTurnInput,
  SideExchange,
  StdioMcpSpec,
  SteerOutcome,
  TextGenerationOptions,
} from "../contracts.ts";
import { newEventId, newId } from "../contracts.ts";
import { CODEX_FAST_TIER, codexProviderArgs, codexUsableModel, decodeCodexSelection, OFFICIAL_CODEX_PROVIDER, readCodexModelCatalog, STATIC_CODEX_MODELS } from "./codex-catalog.ts";
import { codexLocalProviderArgs } from "./local-inject.ts";
import { codexBackgroundRoute, runCodexBackgroundRoute, runCodexOneShot } from "./codex-background-text.ts";
import { codexSideForks, mcpCatalog, type McpCatalog } from "./codex-side-fork.ts";
import { augmentedPath } from "../env-path.ts";
import { classifyError, computeBackoff, interruptibleDelay, RETRY_MAX_ATTEMPTS } from "./retry.ts";
import { appendNative } from "./native.ts";
import { permissionLaunchCwd, shellRequest } from "./permission-command.ts";
import { commandSummary, toolDetailPreview } from "../tool-summary.ts";
import { codexDeveloperInstructions, forgetCodexVolatile, syncCodexInstructions } from "./codex-instructions.ts";
import { volatileContextNote, withContextNote } from "./prompt-split.ts";
import type { TurnMode } from "../../../packages/shared/permissions.ts";
import { cliExitCode } from "../../../packages/shared/usage-signals.ts";
import { CodexDeviceAuthController } from "./codex-device-auth.ts";
import { codexAccountEmail, codexHome } from "./codex-identity.ts";
import { boundedLabel, mcpAppApprovalForm, plainRecord } from "./codex-app-approval.ts";
import { archivedNativeCodexThread, CODEX_MISSING_CREDENTIALS, CODEX_SIGN_IN_EXPIRED, codexLimitFacts, codexNotSignedIn, CodexRpcError, codexSignInExpired, codexAccountRefusedModel, codexSignInDead, codexSignInRefused, codexErrorCode, codexPolicyRefusal, codexRequestFailureCode, codexUsageCode, codexUserError, missingNativeCodexThread, type CodexRoute } from "./codex-errors.ts";
import { codexLoginCheck, codexLoginStatus, enterCodexRenewal, codexSignInIdentity, isChatGptLogin, storedCodexLogin } from "./codex-login.ts";
import { keyRejected, noteKeyAccepted, noteKeyRejected } from "../key-rejections.ts";
import { classifyResumeFailure, mayReplay, rebuiltSessionNotice, recoveryPromptFor } from "../resume-recovery.ts";
import { codexImageInputs } from "./codex-images.ts";
import { codexNativeIncomingLogMessage, codexNativeLogMessage } from "./codex-native-log.ts";
import { parseProtocolAskQuestions, questionChoices } from "../../../packages/shared/ask-question.ts";
import { codexQuestionReply, openAsyncQuestion, type CodexAsk } from "./codex-questions.ts";
import { AllowedSteps, answerStepsDuringTurn, CODEX_STEPS_UNASKED, codexStepHook, DENY_TIMEOUT_NOTE } from "./codex-steps.ts";
import type { OwnServer } from "../../../packages/shared/mcp-name.ts";
import { ownTool } from "../permissions/own-tool.ts";
import { refusalNote } from "./refusal-note.ts";
import { codexReleaseUpdate } from "./codex-update.ts";
import { answeredButNotHandedBack, createSteeredMessages, userMessageText } from "./steered-messages.ts";
import { additionalPermissionSummary, grantedPermissions, whatCodexAsks } from "./codex-approval-config.ts"; import { AGENTS_TOOL_TIMEOUT_SECONDS } from "./agents-tool-limit.ts"; import { APPS_TOOL_TIMEOUT_SECONDS, COMPUTER_TOOL_TIMEOUT_SECONDS } from "../harness-budget.ts";
import { canUseMcpServer } from "../../../packages/shared/tool-scope.ts";
import { assertToolScopeSupported } from "../../../packages/shared/tool-scope-support.ts";
import { appMountFor, gateServer, mcpStdioServer } from "../mcp-gate-config.ts";
import { CALL_TOOL, DESCRIBE_TOOL, SEARCH_TOOL, directoryCallTarget } from "../mcp-directory.ts"; import { codexCommandOutput, codexPatchProgress } from "./tool-progress.ts";

const DRIVER_KIND = "codex";
const CALL_TURN_START_MS = 5_000;
const CODEX_TOOL_ITEMS = new Set(["commandExecution", "fileChange", "mcpToolCall", "webSearch", "dynamicToolCall"]);

/** codex-cli 0.177.4 names a spawned agent only by its path ("/root/check_alpha"); the ask itself never reaches the stream. */
function codexSubagentTitle(agentPath: unknown): string {
  const name = typeof agentPath === "string" ? agentPath.split("/").filter(Boolean).at(-1) : undefined;
  return name?.replace(/[_-]+/g, " ").trim() || "Subagent";
}

class StaleWarmThread extends Error {}

export interface CodexConfig {
  cli: string;
  fullAuto: boolean;
  authMode?: "chatgpt-plan";
  managed?: { url: string; models: string[] };
}

function decodeConfig(raw: unknown): CodexConfig {
  const o = (raw ?? {}) as Record<string, unknown>;
  if (o.authMode !== undefined && o.authMode !== "chatgpt-plan") throw new Error("Unknown Codex sign-in mode.");
  if (o.authMode && o.managed) throw new Error("ChatGPT plan and Company billing cannot be combined.");
  return {
    cli: typeof o.cli === "string" ? o.cli : "codex",
    fullAuto: o.fullAuto === true,
    ...(o.authMode === "chatgpt-plan" ? { authMode: "chatgpt-plan" as const } : {}),
    ...(o.managed && typeof o.managed === "object" ? { managed: decodeManagedCodex(o.managed) } : {}),
  };
}

function decodeManagedCodex(raw: object): NonNullable<CodexConfig["managed"]> {
  const value = raw as { url?: unknown; models?: unknown };
  if (typeof value.url !== "string" || !Array.isArray(value.models) || !value.models.length || value.models.some(model => typeof model !== "string" || !/^[\w][\w./+-]*$/.test(model))) {
    throw new Error("Invalid Company Codex configuration.");
  }
  const url = new URL(value.url);
  // Plain HTTP leaks the Company API key; allow it only on loopback.
  const loopback = url.hostname === "localhost" || url.hostname === "[::1]" || /^127(?:\.\d{1,3}){3}$/.test(url.hostname);
  if (url.username || url.password || url.search || url.hash || (url.protocol !== "https:" && !(url.protocol === "http:" && loopback))) throw new Error("Invalid Company Codex endpoint.");
  return { url: url.href.replace(/\/$/, ""), models: value.models as string[] };
}

const PRIVATE_ENV_FAMILIES = ["TAKO_GATE_CONFIG_", "TAKO_REMOTE_MCP_CONFIG_", OWN_MCP_ENV_FAMILY];
const PROXY_LITERAL_ENV = ["NODE_USE_ENV_PROXY", "NO_PROXY", "no_proxy"];
const SHELL_ESSENTIALS = new Set(["PATH", "HOME", "USER", "LOGNAME", "SHELL", "TMPDIR", "TERM", "LANG", "TZ"]);

const renamedMcpServers = new Set<string>();
function noteRenamedMcpServer(name: string, mountName: string): void {
  if (renamedMcpServers.has(name)) return;
  renamedMcpServers.add(name);
  console.error(`codex: MCP server ${JSON.stringify(name)} is also declared in Codex's own config.toml: mounted as ${JSON.stringify(mountName)} for this bot so the two do not merge`);
}

/** Thread-config overrides adding `patterns` to the person's shell exclusions. Codex keeps two
 * representations, the `exclude`/`include_only` lists and the `filters` table, and a higher layer
 * that writes one drops the other below it (codex-cli 0.160, which reports unset fields as null). */
function extendShellExclusions(policy: Record<string, unknown>, patterns: readonly string[]): Record<string, unknown> {
  const unconfirmed = () => new Error("Codex could not confirm its shell environment exclusions. No prompt was sent.");
  const exclude = policy.exclude ?? undefined;
  const filters = policy.filters ?? undefined;
  if (exclude !== undefined && (!Array.isArray(exclude) || exclude.some(name => typeof name !== "string"))) throw unconfirmed();
  if (filters === undefined) {
    return { "shell_environment_policy.exclude": [...new Set([...(exclude ?? []) as string[], ...patterns])] };
  }
  const table = plainRecord(filters);
  if (!table || Object.values(table).some(action => action !== "exclude" && action !== "include")) throw unconfirmed();
  // One Codex layer cannot mix the two; writing filters would drop the lists.
  if (exclude !== undefined || (policy.include_only ?? undefined) !== undefined) throw unconfirmed();
  // Patterns match, merge across layers, and must be unique ignoring case.
  const ours = new Set(patterns.map(pattern => pattern.toLowerCase()));
  return { "shell_environment_policy.filters": Object.fromEntries([
    ...Object.entries(table).filter(([pattern]) => !ours.has(pattern.toLowerCase())),
    ...patterns.map(pattern => [pattern, "exclude"]),
  ]) };
}

function permissionProfileUnsupported(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error);
  return /(?:experimental api|invalid params|unknown field|unknown.*permissions|permissions.*(?:unsupported|sandbox)|cannot.*permissions)/i.test(message);
}

const UNSEEN_ITEMS = new Set(["reasoning", "contextCompaction", "hookPrompt"]);

export const CodexDriver: ProviderDriver<CodexConfig> = {
  driverKind: DRIVER_KIND,
  metadata: { displayName: "Codex", supportsMultipleInstances: true },
  install: {
    command: {
      darwin: "npm install -g @openai/codex", linux: "npm install -g @openai/codex",
      win32: "npm install -g @openai/codex",
    },
    installer: { win32: "irm https://github.com/openai/codex/releases/latest/download/install.ps1 | iex" },
    needsNode: true,
    docsUrl: "https://github.com/openai/codex",
    signInCommand: "codex login",
  },
  models: STATIC_CODEX_MODELS,
  decodeConfig,
  defaultConfig: () => decodeConfig({}),

  async create(input: DriverCreateInput<CodexConfig>): Promise<ProviderInstance> {
    const { instanceId, config } = input;
    const plan = config.authMode === "chatgpt-plan";
    const planDirectory = join(DATA_DIR, "providers", "chatgpt-plan", createHash("sha256").update(instanceId).digest("hex"));
    const childEnv = (): Record<string, string | undefined> => {
      const env: Record<string, string | undefined> = {
        ...process.env,
        ...input.environment,
        PATH: augmentedPath(),
        NPM_CONFIG_LOGLEVEL: "error",
      };
      // A leaked API key silently flips Codex's own ChatGPT login to pay-as-you-go.
      delete env.OPENAI_API_KEY;
      stripWorkspaceCredentialEnv(env);
      delete env.TAKO_CHATGPT_TOKEN;
      if (plan) env.CODEX_HOME = join(planDirectory, "codex");
      return env;
    };
    const planAuth = plan ? new ChatGptPlanAuthController({ directory: planDirectory }) : null;
    let planGeneration = 0;
    let planSigningOut = false;
    let disposed = false;
    let planWarning: string | undefined;
    // Models OpenAI refused for Codex's own ChatGPT sign-in during this run; Codex's model/list still offers them.
    const ownRefused = new Set<string>();
    let ownRefusedBy: string | null = null;
    const forgetOwnRefused = (): boolean => {
      if (!ownRefused.size) return false;
      ownRefused.clear();
      ownRefusedBy = null;
      return true;
    };
    const withoutOwnRefused = (catalog: ModelCatalog): ModelCatalog => {
      if (!ownRefused.size) return catalog;
      const options = catalog.options.filter(option => !ownRefused.has(option.id));
      return { default: ownRefused.has(catalog.default) ? options[0]?.id ?? "" : catalog.default, options };
    };
    let models = plan ? { default: "", options: [] } : config.managed ? { default: config.managed.models[0], options: config.managed.models.map(id => ({ id, label: id })) } : STATIC_CODEX_MODELS;
    const refreshModels = async (preserveExisting = false) => {
      if (config.managed) return;
      if (planAuth) {
        const generation = planGeneration;
        const kept = preserveExisting && models.options.length > 0 ? models : null;
        if (!kept) models = { default: "", options: [] };
        try {
          if (!planSigningOut && !disposed) {
            const catalog = await planAuth.models();
            if (generation === planGeneration && !planSigningOut && !disposed && (!kept || catalog.options.length)) models = catalog;
          }
        } catch (error) {
          if (!kept) throw error; unconfirmedModelCatalog(kept);
        }
      } else {
        try {
          const resolved = await readCodexModelCatalog(childEnv(), fetch, config.cli);
          if (resolved.options.length) models = withoutOwnRefused(resolved); else unconfirmedModelCatalog(models);
        } catch { unconfirmedModelCatalog(models); }
      }
      try { writeStartupModelCache(instanceId, models); } catch {}
    };
    const hideAccountRefusedModel = (model: string | undefined, raw: string, route: CodexRoute) => {
      if (!model || config.managed || !codexAccountRefusedModel(raw, route)) return;
      if (!planAuth) {
        ownRefusedBy = codexSignInIdentity(storedCodexLogin(childEnv()));
        ownRefused.add(model);
        models = withoutOwnRefused(models);
        return;
      }
      const options = models.options.filter(option => option.id !== model);
      models = { default: models.default === model ? options[0]?.id ?? "" : models.default, options };
      void planAuth.refuseModel(model).then(() => refreshModels(true)).catch(() => {});
    };
    const currentOwnRefused = (): ReadonlySet<string> => {
      const identity = ownRefused.size ? codexSignInIdentity(storedCodexLogin(childEnv())) : null;
      if (identity !== null && identity !== ownRefusedBy && forgetOwnRefused()) void refreshModels().catch(() => {});
      return ownRefused;
    };
    // Codex's model list ships with the CLI: updating 0.155.1 to 0.162.1 in place adds gpt-6.1-sol.
    let modelsCliVersion: string | null = null, cliVersionSeen: string | null = null;
    let startupModelRefresh: Promise<void> | null = null;
    if (config.managed) {
      await refreshModels();
    } else {
      startupModelRefresh = (await openStartupModelCatalog({
        instanceId,
        use: (catalog) => { models = catalog; },
        current: () => models,
        refresh: async () => {
          if (planAuth) {
            try { await refreshModels(laterStartup()); } catch {}
          } else await refreshModels();
        },
      }))?.pending ?? null;
    }
    // OpenAI can refuse Codex's own ChatGPT login while `codex login status` still reports it. Only a
    // stored ChatGPT login is marked: an API-key login cannot be fixed by a ChatGPT sign-in.
    const ownLogin = !plan && !config.managed;
    const loginCheck = codexLoginCheck(config.cli);
    const loginMark = (): [string, string] | null => {
      const env = childEnv();
      const home = ownLogin ? codexHome(env) : null;
      const stored = home ? storedCodexLogin(env) : null;
      if (!home || stored === null || !isChatGptLogin(stored)) return null;
      return [`codex-login:${home}`, stored];
    };
    const smallModelsUsable = () => !plan && loginMark() === null;
    const loginRefused = () => { const mark = loginMark(); if (mark) noteKeyRejected(...mark); };
    const loginAccepted = (mark = loginMark()) => { if (mark) noteKeyAccepted(...mark); };
    const loginRejected = () => { const mark = loginMark(); return mark !== null && keyRejected(...mark); };
    const authentication = new CodexDeviceAuthController({
      cli: config.cli,
      environment: childEnv,
      signInRejected: loginRejected,
      onAuthenticated: async () => { loginAccepted(); forgetOwnRefused(); await refreshModels(); },
    });
    const listeners = new Set<RuntimeEventListener>();
    interface Turn {
      stop: (replySent?: boolean) => Promise<boolean>;
      steer?: (text: string, unread?: () => void) => Promise<SteerOutcome>;
      sideQuestion?: (question: string, history: readonly SideExchange[], signal: AbortSignal) => Promise<string>;
      turnId: string;
      asks: Map<string, CodexAsk>;
      pid?: number; compactedTo?: number;
    }
    const active = new Map<string, Turn>();
    const engineCommands = createEngineCommands(), shellCommands = codexCommands(engineCommands);
    const appServers = new CodexAppServerPool({ label: instanceId, compacted: (server, nativeThreadId, phase) => {
      const takoThreadId = server.threads.get(nativeThreadId)?.takoThreadId;
      if (!takoThreadId) return;
      if (phase === "ended") forgetCodexVolatile(takoThreadId, nativeThreadId);
      emit({ ...base(takoThreadId, active.get(takoThreadId)?.turnId), type: "context.compaction", phase, ...compactedSize(phase, active.get(takoThreadId)) });
    } });

    const emit = (event: RuntimeEvent) => {
      for (const l of Array.from(listeners)) l(event);
    };
    const base = (threadId: string, turnId: string | undefined) => ({
      eventId: newEventId(),
      provider: DRIVER_KIND,
      threadId,
      turnId,
      createdAt: new Date().toISOString(),
    });

    const sendTurn = async (turn: SendTurnInput) => {
      if (startupModelRefresh) await startupModelRefresh;
      turn = { ...turn, toolScope: assertToolScopeSupported(DRIVER_KIND, turn.toolScope) };
      const generation = planGeneration;
      const assertPlanCurrent = () => {
        if (disposed) throw new Error("This provider was removed. Select a connected account and send again.");
        if (planAuth && (planSigningOut || generation !== planGeneration)) throw new Error("The ChatGPT account changed while this message was preparing. Select a connected account and send again.");
      };
      assertPlanCurrent();
      const planToken = planAuth ? await planAuth.accessToken() : undefined;
      assertPlanCurrent();
      if (planAuth) {
        const refused = planAuth.refusedModels();
        if (turn.model && refused.includes(turn.model)) {
          if (!models.options.length) { await refreshModels(); assertPlanCurrent(); }
          const usable = models.options.find(option => !refused.includes(option.id));
          if (usable) turn = { ...turn, model: usable.id };
        }
        if (!turn.model || !models.options.some(model => model.id === turn.model)) {
          await refreshModels();
          assertPlanCurrent();
          if (!turn.model || !models.options.some(model => model.id === turn.model)) throw new Error("This model is not available to the selected ChatGPT plan. Refresh models and choose a listed model; API billing will not be used.");
        }
        mkdirSync(join(planDirectory, "codex"), { recursive: true, mode: 0o700 });
      }
      if (config.managed) {
        if (!turn.model) {
          throw new Error("Company model access is unavailable: no model is selected. Reconnect your organization; personal billing will not be used.");
        }
        if (!config.managed.models.includes(turn.model)) {
          throw new Error("Company model access is unavailable: " + turn.model + " is not approved for your organization. Reconnect your organization; personal billing will not be used.");
        }
        if (!input.environment.TAKO_COMPANY_API_KEY) {
          throw new Error("Company model access is unavailable: TAKO_COMPANY_API_KEY is missing. Reconnect your organization; personal billing will not be used.");
        }
        if (!input.environment.CODEX_HOME) {
          throw new Error("Company model access is unavailable: CODEX_HOME is missing. Reconnect your organization; personal billing will not be used.");
        }
      }
      let stopRequested = false;
      let promptSubmitted = false;
      let recoveredMissingSession = false;
      let loginRaceRetried = false, refusedModelRetried = false;
      let warmRetried = false;
      const stopSignal = new AbortController();
      const { threadId } = turn;
      const approvalMode: TurnMode = turn.approvalMode ?? (config.fullAuto ? "full" : "supervised");
      for (const [name, server] of Object.entries(turn.integrations?.custom ?? {})) {
        if ("url" in server) continue;
        const reserved = Object.entries(server.env).find(([key, value]) => !HARNESS_SET_MCP_ENV.has(key) && isReservedMcpEnvEntry(key, value));
        if (reserved) {
          throw new Error(`Custom MCP server “${name}” cannot set reserved environment variable “${reserved[0]}”`);
        }
      }
      let autoAcceptPermissions = approvalMode === "full";
      const engineToolsOff = turn.guestConfined || turn.onCall;
      const stepHook = approvalMode === "full" || turn.onCall ? null : await codexStepHook();
      const chatgptTurn = ownLogin &&
        decodeCodexSelection(turn.model || models.default).modelProvider === OFFICIAL_CODEX_PROVIDER;
      const route: CodexRoute = plan ? "plan" : chatgptTurn ? "own" : "other";
      if (route === "own" && turn.model && currentOwnRefused().has(turn.model)) turn = { ...turn, model: codexUsableModel(models, ownRefused) ?? turn.model };
      const hideRefusedModel = (raw: string) => hideAccountRefusedModel(turn.model, raw, route);
      const signedOut = chatgptTurn && await loginCheck.check(childEnv()) === "missing";
      assertPlanCurrent();
      if (active.has(threadId)) throw new Error("a turn is already running on this thread");
      const turnId = newId();
      if (signedOut) {
        emit({ ...base(threadId, turnId), type: "turn.started" });
        emit({ ...base(threadId, turnId), type: "runtime.error", message: codexNotSignedIn(), setup: true });
        emit({ ...base(threadId, turnId), type: "turn.completed", ok: false, stopReason: "auth_required", cost: null });
        return { turnId };
      }
      const retryScale = Number(process.env.FAKE_CODEX_RETRY_SCALE ?? "1");
      let announced = false;
      const untilStopped = <T>(work: Promise<T>) => Promise.race([work, new Promise<null>((resolve) => { stopSignal.signal.addEventListener("abort", () => resolve(null), { once: true }); })]);
      const waitStoppably = async <T>(attempt: number, wait: () => Promise<T | null>, giveBack: (got: T) => void): Promise<T | null> => {
        const waiting: Turn = { stop: async () => { stopRequested = true; stopSignal.abort(); return true; }, turnId, asks: new Map() };
        active.set(threadId, waiting);
        if (attempt === 0 && !announced) emit({ ...base(threadId, turnId), type: "turn.started" });
        announced = true;
        const got = await wait();
        if (got && !stopRequested) return got;
        if (got) giveBack(got);
        if (active.get(threadId) === waiting) {
          active.delete(threadId);
          emit({ ...base(threadId, turnId), type: "turn.completed", ok: false, stopReason: "interrupted", cost: null });
        }
        return null;
      };
      const launch = (attempt: number, cold = false) => void launchAttempt(attempt, cold).catch((error: Error) => {
        const ours = active.get(threadId)?.turnId === turnId;
        if (announced && !ours) return;
        if (ours) active.delete(threadId);
        if (!announced) emit({ ...base(threadId, turnId), type: "turn.started" });
        emit({ ...base(threadId, turnId), type: "runtime.error", ...describeSpawnFailure(error, config.cli, turn.cwd ?? homedir()) });
        emit({ ...base(threadId, turnId), type: "turn.completed", ok: false, stopReason: "spawn_error", cost: null });
      });
      const launchAttempt = async (attempt: number, cold = false): Promise<void> => {
        const env = childEnv();
        const launchedLogin = chatgptTurn ? storedCodexLogin(env) : null;
        if (planToken) env.TAKO_CHATGPT_TOKEN = planToken;
        const appServerArgs = ["app-server", ...(plan ? chatgptPlanCodexArgs() : config.managed ? managedCodexArgs(config.managed) : codexLocalProviderArgs(env, turn.model)), ...codexToolSurfaceArgs(),
          // Native shell snapshots can restore variables the shell policy removed.
          ...(turn.toolScope === undefined ? [] : ["-c", "features.shell_snapshot=false"]),
          // A guest-driven turn: no shell, no file reads (-c wins over config files).
          ...(turn.onCall ? CALL_CODEX_ARGS : turn.guestConfined ? GUEST_CONFINED_CODEX_ARGS : []), ...(stepHook?.args ?? [])];
        if (stepHook) env.PATH = stepHook.addToPath(env.PATH);
        const baseEnv = new Map(Object.entries(env).filter(([, value]) => value !== undefined));
        const mountedNames = new Set<string>();
        const selectedMcp = new Map<string, StdioMcpSpec>();
        const selectedApprovals = new Map<string, McpApprovalMode>();
        const directoryMounts = new Set<string>(), takoMounts = new Map<string, OwnServer>(), customMounts = new Map<string, string>();
        const literalEnvs = new Map<string, Record<string, string>>();
        const scopedServer = (name: string, mountName: string, server: McpServerSpec): StdioMcpSpec | null => {
          if (!canUseMcpServer(turn.toolScope, name)) return null;
          // Every URL server goes through Tako's remote proxy: Codex's own client adds fields
          // strict servers refuse (codex-cli 0.160.1 sends elicitation.form/url; rmcp 3.2 can add
          // schemaValidation), and Codex does not speak SSE. A plan turn has no tool_search, so its URL
          // servers use the proxy's tool directory.
          const directory = plan && !turn.onCall && "url" in server;
          const apps = appMountFor(name, turn);
          if (turn.toolScope === undefined && !("url" in server) && !apps) return server;
          const hash = createHash("sha256").update(mountName).digest("hex");
          // Codex starts MCP children with only a few env names.
          const proxy = turn.toolScope === undefined && "url" in server
            ? mcpStdioServer(server, { nodeEnv: { ELECTRON_RUN_AS_NODE: "1" }, ...(directory ? { directory: { name } } : {}), configEnvName: `TAKO_REMOTE_MCP_CONFIG_${hash}`, sourceEnv: env, apps })
            : gateServer({ name, server, botId: turn.botId, threadId, budget: 0, toolScope: turn.toolScope, nodeEnv: { ELECTRON_RUN_AS_NODE: "1" }, configEnvName: `TAKO_GATE_CONFIG_${hash}`, directory, sourceEnv: env, apps });
          if (proxy && directory) directoryMounts.add(mountName);
          if (!proxy) return null;
          const shared = { ...proxy.env };
          if (turn.toolScope === undefined) {
            const literal = Object.fromEntries(Object.entries(shared).filter(([key]) => PROXY_LITERAL_ENV.includes(key)));
            for (const key of PROXY_LITERAL_ENV) delete shared[key];
            if (Object.keys(literal).length) literalEnvs.set(mountName, literal);
          }
          return { command: proxy.command, args: proxy.args ?? [], env: shared };
        };
        const mountOwn = (name: OwnServer, mountName: string, server: McpServerSpec, approval: McpApprovalMode, toolTimeoutSeconds: number) => {
          takoMounts.set(mountName, name);
          mountSelected(name, mountName, server, approval, toolTimeoutSeconds);
        };
        const mountSelected = (name: string, mountName: string, server: McpServerSpec, approval: McpApprovalMode = "auto", toolTimeoutSeconds?: number) => {
          const selected = scopedServer(name, mountName, server);
          if (selected) {
            selectedMcp.set(mountName, selected);
            selectedApprovals.set(mountName, approval);
            mountMcpServer(appServerArgs, env, mountName, selected, approval, literalEnvs.get(mountName), mountedNames, turn.toolScope === undefined && codexMountsOwnMcpOverHttp(cliVersionSeen) ? name : undefined);
            if (turn.toolScope !== undefined && approval === "prompt") appServerArgs.push("-c", `mcp_servers.${mountName}.default_tools_approval_mode="prompt"`);
            appServerArgs.push(...codexParallelMcpArgs(name, mountName, cliVersionSeen));
            if (toolTimeoutSeconds) appServerArgs.push("-c", `mcp_servers.${mountName}.tool_timeout_sec=${toolTimeoutSeconds}`);
          }
        };
        if (turn.integrations?.apps) mountOwn("apps", "tako_apps", turn.integrations.apps, "approve", APPS_TOOL_TIMEOUT_SECONDS);
        if (turn.integrations?.agents) {
          // Tako's own coordination tools never ask: "auto" quiets only read-only tools.
          mountOwn("agents", "agents", turn.integrations.agents, "approve", AGENTS_TOOL_TIMEOUT_SECONDS);
        }
        if (turn.integrations?.localComputer) {
          // OpenAI refuses a tool namespace named "computer" (400 reserved namespace, 2026-11); codex ends an mcp call after 60 s by default, and waking a computer can take longer
          mountOwn("computer", "tako_computer", turn.integrations.localComputer, "auto", COMPUTER_TOOL_TIMEOUT_SECONDS);
        }
        if (turn.integrations?.browser) {
          // OpenAI's Responses API refuses a tool namespace named "browser" (400 "reserved namespace 'browser'", 2026-11).
          // codex ends an mcp call after 60 s by default, while Tako may take up to its 120 s budget to answer one; a
          // call codex gave up on still holds the browser, so every next call waited behind it and was refused as busy
          mountOwn("browser", "tako_browser", turn.integrations.browser, "auto", COMPUTER_TOOL_TIMEOUT_SECONDS);
        }
        if (turn.integrations?.email) { mountOwn("email", "email", turn.integrations.email, "auto", COMPUTER_TOOL_TIMEOUT_SECONDS); }
        // A `-c` override merges with a same-named server in config.toml, and stdio over url is
        // "invalid configuration" that kills the turn, so such a server mounts under its own name.
        const codexConfig = codexConfigMcp(env), declaredInCodexConfig = codexConfig.names;
        const { off, startedByCodex } = codexConfigChoices(codexConfig, turn);
        for (const name of off) appServerArgs.push("-c", `mcp_servers.${name}.enabled=false`);
        for (const [name, server] of Object.entries(turn.integrations?.custom ?? {}).filter(([name, server]) => !startedByCodex(name, server))) {
          const mountName = mountedMcpServerName(name, declaredInCodexConfig);
          if (mountName !== name) noteRenamedMcpServer(name, mountName);
          customMounts.set(mountName, name);
          mountSelected(name, mountName, server, "prompt");
        }

        // Codex gives MCP children their variables from the environment it runs shell commands in, so
        // every variable a mount writes is excluded from that shell (snapshots are off).
        const mountedEnv = [...mountedNames].filter((name) => env[name] !== undefined && !SHELL_ESSENTIALS.has(name) && !name.startsWith("LC_")
          && (name === "ELECTRON_RUN_AS_NODE" || baseEnv.get(name) !== env[name]));
        const privateEnv = [...new Set([
          ...(turn.toolScope !== undefined ? ["TAKO_GATE_CONFIG_*"] : []),
          ...PRIVATE_ENV_FAMILIES.filter((family) => mountedEnv.some((name) => name.startsWith(family))).map((family) => `${family}*`),
          ...mountedEnv.filter((name) => !PRIVATE_ENV_FAMILIES.some((family) => name.startsWith(family))).sort(),
        ])];
        // Records this turn writes never run without proof that shell snapshots are off.
        const provenPrivateEnv = turn.toolScope !== undefined || directoryMounts.size > 0;
        if (privateEnv.length && turn.toolScope === undefined) appServerArgs.push("-c", "features.shell_snapshot=false");

        const selectionConfig: { config?: Record<string, unknown> } = turn.toolScope === undefined ? {} : { config: { mcp_servers: Object.fromEntries(
          [...selectedMcp].map(([name, server]) => [name, {
            command: server.command, args: server.args, env_vars: Object.keys(server.env), env: {}, default_tools_approval_mode: selectedApprovals.get(name) ?? "prompt",
          }]),
        ) } };
        Object.assign(env, secretRunEnv(turn.integrations?.secretRun));
        const commandCwd = permissionLaunchCwd(turn.cwd ?? homedir());
        // A guest's turn never shares a process with another turn.
        const warm = codexWarmEnabled() && !turn.guestConfined;
        const spawnKey = codexSpawnKey({ cli: config.cli, args: appServerArgs, env, cwd: turn.cwd ?? homedir(), login: launchedLogin });
        const reused = warm && !cold ? appServers.take(spawnKey, typeof turn.resumeCursor === "string" ? turn.resumeCursor : null) : null;
        if (typeof turn.resumeCursor === "string") await appServers.released(turn.resumeCursor);
        const releaseSlot = reused ? () => {} : tryCodexLaunchSlot() ?? await waitStoppably(attempt, () => codexLaunchSlot(stopSignal.signal), (slot) => slot());
        if (!releaseSlot) return;
        const entering = reused || !chatgptTurn ? null : enterCodexRenewal(env);
        const renewal = entering && await waitStoppably(attempt, () => untilStopped(entering), (hold) => hold.release());
        if (entering && !renewal) {
          releaseSlot();
          void entering.then((hold) => hold.release());
          return;
        }
        let server: NonNullable<typeof reused>;
        try {
          server = reused ?? appServers.adopt(spawnKey, spawnHoldingSlot(releaseSlot, () => spawnCli(...codexLaunch(config.cli, appServerArgs), {
            cwd: turn.cwd ?? homedir(), env, stdio: ["pipe", "pipe", "pipe"],
          }, "bot")));
        } catch (error) { renewal?.release(); throw error; }
        if (!reused) shellCommands.watch(server);
        renewal?.track(server.child);
        if (!warm) server.retiring = true;
        const child = server.child;

      let abandoned = false;
      let codexThreadId: string | null = null;
      let codexTurnId: string | null = null;
      let startingNativeTurn = false;
      let nativeCompacted = false;
      const earlyNotifications: any[] = [];
      // Startup states are this turn's own: a warm process reports them again for every thread it starts or resumes.
      const processExit = new EventEmitter();
      const mcpStartup = mcpStartupTracker(processExit);
      let warmThread = false;
      const state = {
        settled: false,
        lastError: "",
        lastErrorSetup: false, signInRefused: false, policyRefused: false,
        retryError: "",
        authRecovery: false,
        lastText: "",
        sawStreamDelta: false,
        streamed: false,
        // codex reports token usage as a running total for the app-server process.
        usage: undefined as { input: number; output: number; cachedInput?: number } | undefined,
        usageBaseline: undefined as CodexUsageTotal | undefined,
        usageTotal: undefined as CodexUsageTotal | undefined,
      };

      const asks = new Map<string, CodexAsk>();
      const allowedSteps = new AllowedSteps();
      let stopAskingSteps = () => {};
      const sensitiveResponseIds = new Set<number>();
      const rpcPending = new Map<number, {
        resolve: (v: any) => void;
        reject: (e: Error) => void;
      }>();

      const send = (obj: unknown) => {
        server.write(obj);
        appendNative(threadId, {
          dir: "out",
          source: "codex.app-server",
          msg: codexNativeLogMessage(obj),
        });
      };
      const request = (method: string, params: unknown, timeoutMs = codexRpcTimeoutMs(method)) =>
        new Promise<any>((resolve, reject) => {
          const id = server.id();
          if (method === "config/read" || method === "thread/fork") sensitiveResponseIds.add(id);
          // A wedged app-server can accept stdin and never reply.
          const timer = setTimeout(() => {
            if (rpcPending.delete(id)) reject(new Error(`codex ${method} timed out after ${timeoutMs}ms`));
          }, timeoutMs);
          timer.unref();
          rpcPending.set(id, {
            resolve: (v) => {
              clearTimeout(timer);
              if (method === "thread/start" || method === "thread/resume") {
                // Notifications can follow the thread response in one stdout chunk.
                const returnedId = v?.thread?.id;
                const requestedId = method === "thread/resume"
                  && params && typeof params === "object" && "threadId" in params
                  ? params.threadId : null;
                if (typeof returnedId === "string" && returnedId) codexThreadId = returnedId;
                else if (typeof requestedId === "string" && requestedId) codexThreadId = requestedId;
              }
              if (method === "turn/start" && (params as { threadId?: unknown }).threadId === codexThreadId) {
                if (typeof v?.turn?.id !== "string" || !v.turn.id) {
                  reject(new Error("Codex did not return a native turn id"));
                  return;
                }
                // Bind synchronously: one stdout chunk can hold the response, events, completion and a late request.
                codexTurnId = v.turn.id;
                startingNativeTurn = false;
                for (const notification of earlyNotifications.splice(0)) {
                  if (state.settled || abandoned) break;
                  handleNotification(notification);
                }
              }
              resolve(v);
            },
            reject: (e) => {
              clearTimeout(timer);
              reject(e);
            },
          });
          send({ jsonrpc: "2.0", id, method, params });
        });

      const sideForks = codexSideForks(request, server.sideForks);
      let forkMcpServers: McpCatalog | null = null;
      const askSideFork = (question: string, history: readonly SideExchange[], signal: AbortSignal): Promise<string> => {
        if (state.settled || abandoned || stopRequested || !codexThreadId || !codexTurnId) return Promise.reject(new Error("no running turn"));
        if (!forkMcpServers) return Promise.reject(new Error("Codex's MCP servers are not known"));
        return sideForks.ask({ threadId: codexThreadId, mcpServers: forkMcpServers, question, history, signal });
      };

      let stopping: Promise<boolean> | undefined;
      const terminate = () => stopping ??= killCliTree(child).then((stopped) => {
        if (!stopped) stopping = undefined;
        return stopped;
      });
      let completeStoppedTurn: (() => void) | undefined;
      let interruptRequested = false;
      let reusable = true;
      let released = false;
      const untilNativeTurn = async () => {
        for (const deadline = Date.now() + CALL_TURN_START_MS; !codexTurnId && !state.settled && !abandoned && Date.now() < deadline;) await new Promise((wake) => setTimeout(wake, 15));
      };
      const interruptNativeTurn = async (timeoutMs: number, until: number): Promise<void> => {
        try {
          await request("turn/interrupt", { threadId: codexThreadId, turnId: codexTurnId }, timeoutMs);
        } catch (error) {
          // codex-cli 0.180.0 answers "no active turn to interrupt" between acknowledging a turn and running it.
          if (!turn.onCall || !(error instanceof CodexRpcError) || state.settled || Date.now() >= until) return;
          await new Promise((wake) => setTimeout(wake, 15));
          return interruptNativeTurn(timeoutMs, until);
        }
      };
      const stopNextAttempt = async (): Promise<boolean> => {
        for (;;) {
          const running = active.get(threadId);
          if (running?.turnId !== turnId) return true;
          if (running.stop !== stop) return running.stop(true);
          await new Promise((wake) => setTimeout(wake, 15));
        }
      };
      const stop = async (replySent = false): Promise<boolean> => {
        if (turn.onCall && replySent) {
          await untilNativeTurn();
          if (abandoned) return stopNextAttempt();
        }
        if (released) return true;
        reusable &&= replySent;
        captureCliTree(child);
        stopRequested = true;
        stoppedByPerson ||= !replySent;
        stopSignal.abort();
        if (!state.settled && !interruptRequested && codexThreadId && codexTurnId &&
            child.exitCode === null && child.signalCode === null) {
          interruptRequested = true;
          const graceMs = Math.max(1, Number(process.env.FAKE_CODEX_INTERRUPT_GRACE_MS ?? 750) || 750);
          await interruptNativeTurn(graceMs, Date.now() + graceMs);
          const deadline = Date.now() + graceMs;
          while (!state.settled && Date.now() < deadline) {
            await new Promise((wake) => setTimeout(wake, 15));
          }
          // Sign-out must wait until the child holding its token has exited.
        }
        if (released) return true;
        reusable = false;
        const stopped = await terminate();
        if (stopped) completeStoppedTurn?.();
        return stopped;
      };

      const steered = createSteeredMessages();
      let stoppedByPerson = false;
      const settle = async (ok: boolean, stopReason: string | null, keep = false) => {
        if (state.settled) return;
        state.settled = true;
        if (!stoppedByPerson) steered.turnOver();
        stopAskingSteps();
        for (const finish of Array.from(asks.values())) finish("deny", "Tako: the turn ended", "system");
        for (const p of rpcPending.values()) p.reject(new Error("turn settled"));
        rpcPending.clear();
        const complete = () => {
          if (active.get(threadId)?.stop !== stop) return;
          active.delete(threadId);
          emit({ ...base(threadId, turnId), type: "turn.completed", ok, stopReason, cost: null, ...(state.usage ? { usage: state.usage } : {}) });
        };
        completeStoppedTurn = complete;
        // A sign-in problem may be the process's own stale credentials: the next turn starts a new one.
        const leftRunning = interruptRequested && (shellCommands.running(server) || subagentThreads.size > 0);
        if (keep && !abandoned && reusable && !leftRunning && !state.lastErrorSetup && !server.retiring && server.alive()) {
          server.detach(sink);
          const loaded = codexThreadId ? server.threads.get(codexThreadId) : undefined;
          if (loaded) {
            loaded.lastUsed = Date.now();
            if (state.usageTotal) loaded.usage = state.usageTotal;
          }
          released = true;
          appServers.release(server, turn.onCall);
          complete();
          return;
        }
        if (await stop()) return;
        emit({ ...base(threadId, turnId), type: "runtime.error", message: "codex did not shut down after termination was requested" });
        await keepStopping(terminate, () => active.get(threadId)?.stop === stop);
        complete();
      };

      const restartCold = async () => {
        warmRetried = true;
        abandoned = true;
        server.detach(sink);
        for (const p of rpcPending.values()) p.reject(new Error("warm app-server replaced"));
        rpcPending.clear();
        await appServers.closeForWaitingMessage(server);
        if (stopRequested) return settle(false, "interrupted");
        launch(attempt, true);
      };
      const warmRestartable = () => reused !== null && !warmRetried && !stopRequested && !state.settled && !abandoned
        && codexTurnId === null && earlyNotifications.length === 0 && !state.sawStreamDelta;

      const relaunch = async (reason: string, failure: string, failedStop: string, errorCode?: string, quiet = false) => {
        const delayMs = computeBackoff(attempt);
        attempt++;
        if (!quiet) emit({ ...base(threadId, turnId), type: "turn.retrying", attempt, delayMs, reason });
        abandoned = true;
        steered.turnOver();
        releaseSlot();
        const exited = child.exitCode !== null || child.signalCode !== null;
        if (!exited && !(await terminate()) && !(await waitForExit(child, RELAUNCH_EXIT_WAIT_MS))) {
          emit({ ...base(threadId, turnId), type: "runtime.error", message: failure, ...(errorCode ? { errorCode } : {}) });
          return settle(false, failedStop);
        }
        await interruptibleDelay(Math.max(1, Math.round(delayMs * retryScale)), stopSignal.signal).promise;
        if (!stopRequested) launch(attempt);
        else await settle(false, "interrupted");
      };

      const steerActiveTurn = async (text: string, unread?: () => void): Promise<SteerOutcome> => {
        if (state.settled || abandoned || stopRequested || !codexThreadId || !codexTurnId) return "refused";
        if (child.exitCode !== null || child.signalCode !== null) return "refused";
        return steered.deliver(text, unread, async () => {
          try {
            const steerTimeoutMs = Math.max(1, Number(process.env.FAKE_CODEX_STEER_TIMEOUT_MS ?? 10_000) || 10_000);
            await request("turn/steer", {
              threadId: codexThreadId,
              input: [{ type: "text", text }],
              expectedTurnId: codexTurnId,
            }, steerTimeoutMs);
            return "steered";
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            if (state.settled || message.includes("timed out")) return "indeterminate";
            return "refused";
          }
        });
      };

      const handleServerRequest = (msg: any) => {
        if (sideForks.endsOnRequest(msg)) {
          send({ jsonrpc: "2.0", id: msg.id, error: { code: -32000, message: "declined" } });
          return;
        }
        const method = msg.method as string;
        const params = msg.params ?? {};
        const legacy = method === "execCommandApproval" || method === "applyPatchApproval";
        const isMcpElicitation = method === "mcpServer/elicitation/request";
        const isLegacyMcpPermission =
          isMcpElicitation &&
          params?._meta?.codex_approval_kind === "mcp_tool_call";
        const mcpAppApproval = isMcpElicitation && !turn.onCall ? mcpAppApprovalForm(params) : null;
        const isMcpPermission = isLegacyMcpPermission || mcpAppApproval !== null;
        const isQuestion = method === "item/tool/requestUserInput";
        const isAdditionalPermission = method === "item/permissions/requestApproval";
        const isPermission = legacy || isMcpPermission || isAdditionalPermission ||
          method === "item/commandExecution/requestApproval" ||
          method === "item/fileChange/requestApproval";
        if (method === "item/tool/call") {
          void codexDynamicToolReply(params, harnessClientFromEnv(turn.integrations?.agents?.env ?? {})).then((reply) => send({ jsonrpc: "2.0", id: msg.id, ...reply }));
          return;
        }
        // An MCP elicitation asks for real input, not permission; unknown server requests fail closed instead of being accepted by Full access.
        if (!isQuestion && !isPermission) {
          if (isMcpElicitation) {
            send({ jsonrpc: "2.0", id: msg.id, result: { action: "decline" } });
            emit({ ...base(threadId, turnId), type: "runtime.notice", message: `${boundedLabel(params.serverName) ?? "An app"} asked for something that can't be shown here yet, so it was skipped.` });
          } else {
            send({
              jsonrpc: "2.0",
              id: msg.id,
              error: { code: -32601, message: `Unsupported server request: ${method}` },
            });
          }
          return;
        }
        const protocolQuestions = isQuestion ? parseProtocolAskQuestions(params.questions) : null;
        if (isQuestion && !protocolQuestions) {
          send({
            jsonrpc: "2.0",
            id: msg.id,
            error: {
              code: -32602,
              message: Array.isArray(params.questions)
                ? "ask needs at least one answerable question: a string id and question text each; this request sent none."
                : "ask needs params.questions to be an array of questions, each with a string id and question text.",
            },
          });
          return;
        }
        // Codex asks 'Allow the <server> MCP server to run tool "<tool>"?'. The tool runs from the
        // first quote to the closing `"?`, so `web_search" …` cannot pass for web_search.
        const mcpMessage = typeof params.message === "string" ? params.message : "";
        const mcpTool = isLegacyMcpPermission ? / to run tool "(.*)"\?$/.exec(mcpMessage)?.[1] : undefined;
        const searchedServer = isLegacyMcpPermission && typeof params.serverName === "string" && directoryMounts.has(params.serverName);
        const asksAbout = (tool: string) => mcpMessage === `Allow the ${params.serverName} MCP server to run tool "${tool}"?`;
        if (searchedServer && (asksAbout(SEARCH_TOOL) || asksAbout(DESCRIBE_TOOL))) {
          send({ jsonrpc: "2.0", id: msg.id, result: { action: "accept", content: {} } });
          return;
        }
        const runs = searchedServer && asksAbout(CALL_TOOL) ? directoryCallTarget(CALL_TOOL, params._meta?.tool_params) : undefined;
        const tool =
          mcpAppApproval
            ? mcpAppApproval.tool
            : isLegacyMcpPermission
            ? (runs ?? (turn.onCall && mcpTool ? `mcp__${customMounts.get(params.serverName)}__${mcpTool}` : mcpTool) ?? "mcp")
            : isAdditionalPermission
              ? "permissions"
            : method === "item/fileChange/requestApproval" || method === "applyPatchApproval"
            ? "edit"
            : isQuestion
              ? "ask_user"
              : "shell";
        const permissionResult = (allow: boolean) =>
          isMcpPermission
            ? allow
              ? (mcpAppApproval?.allowResult ?? { action: "accept", content: {} })
              : { action: "decline" }
            : isAdditionalPermission
              ? { permissions: allow ? grantedPermissions(params.permissions) : {}, scope: "turn" }
              : { decision: allow ? (legacy ? "approved" : "accept") : legacy ? "denied" : "decline" };
        const shell = method === "execCommandApproval" || method === "item/commandExecution/requestApproval" ? params.command : undefined;
        const requiresExplicitApproval = isAdditionalPermission || (
          (method === "execCommandApproval" || method === "item/commandExecution/requestApproval") &&
          (params.additionalPermissions != null || params.networkApprovalContext != null)
        );
        const stepAllowed = !requiresExplicitApproval && allowedSteps.has(params.itemId);
        if (isPermission && (stepAllowed || autoAcceptPermissions)) {
          return send({
            jsonrpc: "2.0",
            id: msg.id,
            result: permissionResult(true),
          });
        }
        const ownServer = takoMounts.get(params.serverName), own = ownServer && mcpTool ? ownTool(ownServer, mcpTool) : undefined;
        const requestId = newId();
        const summary =
          isAdditionalPermission
            ? additionalPermissionSummary(params.permissions, params.reason)
            : isMcpPermission
            ? (mcpAppApproval?.summary ?? (runs ? `Allow the ${params.serverName} MCP server to run tool ${JSON.stringify(runs)}?`
              : typeof params.message === "string" ? params.message : "MCP access requested"))
            : typeof params.command === "string"
            ? params.command
            : protocolQuestions
              ? protocolQuestions.map(({ question }) => question.question).join(" · ")
            : typeof params.reason === "string"
              ? params.reason
              : tool;
        const choices =
          isQuestion && protocolQuestions ? questionChoices(protocolQuestions.map(({ question }) => question)) : undefined;
        const finish = (behavior: "allow" | "deny" | "answer", message?: string, source: "user" | "timeout" | "system" = "user") => {
          if (!asks.delete(requestId)) return;
          clearTimeout(timer);
          if (isQuestion) {
            send({ jsonrpc: "2.0", id: msg.id, result: codexQuestionReply(behavior, message, source, protocolQuestions ?? []) });
          } else {
            if (behavior === "deny" && message && source === "system") void steerActiveTurn(refusalNote(message));
            send({
              jsonrpc: "2.0",
              id: msg.id,
              result: permissionResult(behavior === "allow"),
            });
          }
          emit({ ...base(threadId, turnId), type: "request.resolved", requestId, behavior, source });
        };
        const timer = isQuestion ? undefined : setTimeout(() => finish("deny", DENY_TIMEOUT_NOTE, "timeout"), turn.approvalWaitMs ?? 15 * 60_000);
        timer?.unref?.();
        asks.set(requestId, finish);
        emit({
          ...base(threadId, turnId),
          type: "request.opened",
          requestId,
          requestType: isQuestion ? "question" : "permission",
          tool,
          summary,
          ...shellRequest(shell, params.cwd ?? (
            !params.threadId || params.threadId === codexThreadId ? commandCwd : undefined
          )),
          choices,
          ...(isPermission ? { input: isMcpPermission ? { asks: params.message, arguments: params._meta?.tool_params } : whatCodexAsks(params) } : {}),
          ...(own ? { ownTool: own } : {}),
          ...(protocolQuestions ? { questions: protocolQuestions.map((pair) => pair.question) } : {}),
          requiresExplicitApproval: requiresExplicitApproval || undefined,
        });
      };

      const seenReviews = new Set<string>();
      const subagentThreads = new Set<string>();
      let reviewWarning = false;
      let teamToolsNoticed = false;
      let rolloutAt: RolloutMark | null = null; // where the native rollout ended when this turn began: a refused call's only trace
      let timedOutReview = false;
      const retryMode = approvalMode[0].toUpperCase() + approvalMode.slice(1);
      const reviewNotice = (status: "warning" | "timedOut" | "denied", action?: any) => {
        if (status === "warning") {
          emit({ ...base(threadId, turnId), type: "runtime.error",
            message: `Codex automatic review reported a timeout. Check what ran before retrying. Retry stays ${retryMode}. Pick Supervised in Settings to approve each step yourself.`,
          });
          return;
        }
        const command = action?.type === "command" ? commandSummary({ command: action.command }) : undefined;
        const target = command ? `: "${command.slice(0, 30)}"` : " for the requested action";
        const outcome = status === "timedOut" ? "timed out" : "denied";
        emit({ ...base(threadId, turnId), type: "runtime.error",
          message: `Codex automatic review ${outcome}${target}. Action did not run. Retry stays ${retryMode}. Pick Supervised in Settings to approve each step yourself.`,
        });
      };
      // Each bot's Codex reads auth.json when it starts, possibly while another one rewrites it.
      const retryLoginRace = (raw: string, refused: boolean): boolean => {
        const missing = CODEX_MISSING_CREDENTIALS.test(raw);
        if (!chatgptTurn || loginRaceRetried || state.streamed || attempt >= RETRY_MAX_ATTEMPTS - 1 || !(refused || missing)) return false;
        const mark = loginMark();
        if (!mark || (!missing && mark[1] === launchedLogin && codexSignInDead(raw))) return false;
        loginRaceRetried = true;
        void relaunch("auth", raw, "auth_required").catch(() => {});
        return true;
      };
      const turnError = (error: { message?: unknown; codexErrorInfo?: unknown }) => {
        const raw = String(error.message), policy = codexPolicyRefusal(error.codexErrorInfo);
        const refused = !policy && chatgptTurn && loginMark() !== null && (codexSignInRefused(error) ||
          (state.authRecovery && !/\b403\b|forbidden/i.test(raw) && /\b401\b|unauthorized/i.test(raw)));
        if ((abandoned && refusedModelRetried) || retryLoginRace(raw, refused)) return; // a relaunched attempt's last words
        if (refused) state.signInRefused = true; else if (policy) { state.policyRefused = true; console.warn(`codex: OpenAI refused a request under a usage policy: ${raw.slice(0, 300)}`); }
        else if (route === "own" && !refusedModelRetried && !state.streamed && attempt < RETRY_MAX_ATTEMPTS - 1 && codexAccountRefusedModel(raw, route)) {
          hideRefusedModel(raw);
          const usable = codexUsableModel(models, ownRefused);
          if (usable) { refusedModelRetried = true; turn = { ...turn, model: usable }; return void relaunch("model", codexUserError(raw, route), "rpc_error", undefined, true).catch(() => {}); }
        }
        if (refused) loginRefused(); else if (chatgptTurn && CODEX_MISSING_CREDENTIALS.test(raw)) loginCheck.forget();
        const message = refused ? codexSignInExpired(raw) : codexUserError(raw, route, error.codexErrorInfo);
        const setup = refused || (!policy && classifyError({ text: raw }).reason === "auth");
        if (message === state.lastError && (state.lastErrorSetup || !setup)) return;
        state.lastError = message;
        state.lastErrorSetup ||= setup;
        hideRefusedModel(raw);
        const errorCode = codexUsageCode(raw, message, codexErrorCode(error.codexErrorInfo));
        emit({ ...base(threadId, turnId), type: "runtime.error", message, ...(setup ? { setup: true } : {}), ...(errorCode ? { errorCode } : {}), ...codexLimitFacts(raw, route, error.codexErrorInfo),
          ...(nativeCompacted ? { nativeCompacted: true as const } : {}) });
      };
      const toolStarted = (item: any, subagentId?: string) => {
        const runs = item.type === "mcpToolCall" && item.tool === CALL_TOOL && typeof item.server === "string" && directoryMounts.has(item.server)
          ? directoryCallTarget(CALL_TOOL, item.arguments) : undefined;
        const title =
          item.type === "commandExecution"
            ? String(item.command ?? "shell")
            : item.type === "fileChange"
              ? "edit"
              : item.type === "mcpToolCall"
                ? (runs ?? item.tool ?? item.name ?? "mcp")
                : item.type === "webSearch"
                  ? "web_search"
                  : item.type === "dynamicToolCall" && typeof item.tool === "string"
                    ? item.tool
                    : null;
        if (!title) return;
        emit({
          ...base(threadId, turnId),
          ...(subagentId ? { subagentId } : {}),
          type: "item.started",
          itemType: "tool",
          itemId: item.id,
          title,
          summary: item.type === "commandExecution" ? commandSummary({ command: item.command }) : undefined,
          input: toolDetailPreview(item.type === "commandExecution" ? { command: item.command, cwd: item.cwd } : item.type === "mcpToolCall" || item.type === "dynamicToolCall" ? (runs ? item.arguments?.arguments ?? {} : item.arguments) : item.type === "fileChange" ? item.changes : item.query),
        });
      };
      const toolCompleted = (item: any, subagentId?: string) => { allowedSteps.ended(item); emit({
        ...base(threadId, turnId),
        ...(subagentId ? { subagentId } : {}),
        type: "item.completed",
        itemType: "tool",
        itemId: item.id,
        ok: item.status !== "failed" && item.status !== "declined",
        output: toolDetailPreview(item.type === "commandExecution" ? { output: item.aggregatedOutput, exitCode: item.exitCode } : item.type === "mcpToolCall" ? item.error ?? item.result : item.type === "fileChange" ? item.changes : item.type === "dynamicToolCall" ? item.contentItems : item.action),
      }); };
      const subagentActivity = (item: any) => {
        const id = typeof item.agentThreadId === "string" ? item.agentThreadId : undefined;
        if (!id) return;
        if (item.kind === "started" && !subagentThreads.has(id)) {
          subagentThreads.add(id);
          emit({ ...base(threadId, turnId), type: "subagent.started", subagentId: id, title: codexSubagentTitle(item.agentPath) });
        } else if (item.kind === "completed" && subagentThreads.delete(id)) {
          emit({ ...base(threadId, turnId), type: "subagent.completed", subagentId: id, ok: true });
        }
      };
      const subagentItem = (method: string, item: any, subagentId: string) => {
        if (method === "item/started") toolStarted(item, subagentId);
        else if (item.type === "agentMessage" && typeof item.text === "string" && item.text.trim()) {
          emit({ ...base(threadId, turnId), type: "subagent.text", subagentId, text: item.text });
        } else if (CODEX_TOOL_ITEMS.has(item.type)) toolCompleted(item, subagentId);
      };
      const handleNotification = (msg: any) => {
        if (sideForks.consumesNotification(msg)) return;
        const p = msg.params ?? {};
        // MCP servers start with the thread, before it has an id; this process serves this turn alone.
        if (msg.method === "mcpServer/startupStatus/updated") {
          mcpStartup.record(p);
          if (!teamToolsNoticed && teamToolsFailed(p)) {
            teamToolsNoticed = true;
            emit({ ...base(threadId, turnId), type: "runtime.notice", message: TEAM_TOOLS_FAILED });
          }
          return;
        }
          // The app-server also notifies for native helper threads; only this request's parent writes or settles.
        const connectionError = msg.method === "error" &&
          !("threadId" in p) && !("turnId" in p);
        const subagentId = codexTurnId && subagentThreads.has(p.threadId) ? p.threadId as string : undefined;
        if (subagentId) {
          if (msg.method === "item/started" || msg.method === "item/completed") subagentItem(msg.method, p.item ?? {}, subagentId);
          else if (msg.method === "turn/completed" && p.turn?.status !== "completed" && subagentThreads.delete(subagentId)) {
            emit({ ...base(threadId, turnId), type: "subagent.completed", subagentId, ok: false });
          }
          return;
        }
        if (!connectionError) {
          if (!codexThreadId || p.threadId !== codexThreadId) return;
          if (!codexTurnId && msg.method === "thread/tokenUsage/updated" && p.tokenUsage?.total) {
            // A total reported before this turn exists is what the process carried in: the baseline.
            const t = p.tokenUsage.total;
            state.usageBaseline = { input: t.inputTokens ?? 0, output: t.outputTokens ?? 0, cachedInput: t.cachedInputTokens ?? 0 };
            return;
          }
          if (!codexTurnId && turn.compact && startingNativeTurn && msg.method === "turn/started" && typeof p.turn?.id === "string" && p.turn.id) {
            // thread/compact/start answers {} and names its turn only in turn/started.
            codexTurnId = p.turn.id;
            startingNativeTurn = false;
          }
          if (!codexTurnId) {
            // Some servers stream before acknowledging turn/start.
            if (startingNativeTurn) {
              if (earlyNotifications.length >= 1024) {
                void settle(false, "too_many_events_before_turn_start");
              } else {
                earlyNotifications.push(msg);
              }
            }
            return;
          }
          const eventTurnId = msg.method === "turn/started" || msg.method === "turn/completed"
            ? p.turn?.id : p.turnId;
          // guardianWarning is thread-scoped in Codex 0.147.
          if (eventTurnId !== codexTurnId && !(msg.method === "guardianWarning" && eventTurnId === undefined)) return;
        }
        if (msg.method.startsWith("item/")) {
          if (p.item?.type === "userMessage") {
            if (msg.method === "item/completed") {
              const { owedAnswer } = steered.read(userMessageText(p.item.content));
              if (owedAnswer) emit({ ...base(threadId, turnId), type: "message.read" });
            }
          } else {
            state.streamed = true;
            if (!UNSEEN_ITEMS.has(p.item?.type) && !msg.method.startsWith("item/reasoning/")) steered.answered();
          }
        }
        switch (msg.method) {
          case "guardianWarning":
            if (typeof p.message === "string" && /automatic approval review.*timed out/i.test(p.message)) reviewWarning = true;
            break;
          case "item/autoApprovalReview/completed": {
            const status = p.review?.status;
            if (status !== "timedOut" && status !== "denied") break;
            if (typeof p.reviewId !== "string" || !p.reviewId) break;
            if (!seenReviews.has(p.reviewId)) {
              seenReviews.add(p.reviewId);
              if (status === "timedOut") timedOutReview = true;
              reviewNotice(status, p.action);
            }
            break;
          }
          // item/completed follows with the whole message, so a delta is only a fallback.
          case "item/agentMessage/delta": {
            const delta = typeof p.delta === "string" ? p.delta : "";
            if (delta) {
              state.sawStreamDelta = true;
              emit({ ...base(threadId, turnId), type: "content.delta", streamKind: "assistant_text", delta });
            }
            break;
          }
          case "item/reasoning/textDelta":
          case "item/reasoning/summaryTextDelta": {
            if (typeof p.delta === "string" && p.delta) emit({ ...base(threadId, turnId), type: "content.delta", streamKind: "reasoning_text", delta: p.delta });
            break;
          }
          case "item/fileChange/patchUpdated": { const draft = codexPatchProgress(p); if (draft) emit({ ...base(threadId, turnId), ...draft }); break; }
          case "item/commandExecution/outputDelta": { const output = codexCommandOutput(p); if (output) emit({ ...base(threadId, turnId), ...output }); break; }
          case "item/started": {
            const item = p.item ?? {};
            if (item.type === "subAgentActivity") {
              subagentActivity(item);
              break;
            }
            toolStarted(item);
            break;
          }
          case "item/completed": {
            const item = p.item ?? {};
            if (item.type === "agentMessage") {
              if (item.text?.trim()) {
                state.lastText = item.text;
                if (!state.sawStreamDelta) {
                  emit({ ...base(threadId, turnId), type: "content.delta", streamKind: "assistant_text", delta: item.text });
                }
                state.sawStreamDelta = false;
                emit({ ...base(threadId, turnId), type: "item.completed", itemType: "assistant_text", text: item.text });
              }
              openAsyncQuestion(item, asks, (text) => steerActiveTurn(text, answeredButNotHandedBack), (event) => emit({ ...base(threadId, turnId), ...event }));
            } else if (item.type === "imageGeneration" && item.status !== "failed") {
              // The app-server returns the generated raster as base64 `result` and may expose a local
              // `savedPath`; use the bytes, never the provider-owned path.
              if (typeof item.result === "string" && item.result.trim()) {
                emit({
                  ...base(threadId, turnId),
                  type: "item.completed",
                  itemType: "assistant_image",
                  itemId: item.id,
                  data: item.result,
                  alt: typeof item.revisedPrompt === "string" ? item.revisedPrompt : undefined,
                });
              }
            } else if (CODEX_TOOL_ITEMS.has(item.type)) {
              toolCompleted(item);
            } else if (item.type === "reasoning") {
              emit({ ...base(threadId, turnId), type: "item.updated", itemType: "reasoning", tokens: null });
            } else if (item.type === "contextCompaction") {
              nativeCompacted = true;
            }
            break;
          }
          case "thread/compacted":
            nativeCompacted = true;
            break;
          case "thread/tokenUsage/updated": {
            // `total` covers this app-server process, `last` the latest model call; codex's inputTokens
            // already includes cachedInputTokens.
            const t = p.tokenUsage?.total;
            const last = p.tokenUsage?.last;
            const shape = (u: { inputTokens?: number; outputTokens?: number; cachedInputTokens?: number }) => ({
              input: u.inputTokens ?? 0, output: u.outputTokens ?? 0, cachedInput: u.cachedInputTokens ?? 0,
            });
            if (t) {
              const b = state.usageBaseline ?? { input: 0, output: 0, cachedInput: 0 };
              const now = shape(t);
              state.usageTotal = now;
              state.usage = {
                input: Math.max(0, now.input - b.input),
                output: Math.max(0, now.output - b.output),
                ...(typeof t.cachedInputTokens === "number" ? { cachedInput: Math.max(0, now.cachedInput - b.cachedInput) } : {}),
              };
            } else if (last) {
              state.usage = { input: last.inputTokens ?? 0, output: last.outputTokens ?? 0, ...(typeof last.cachedInputTokens === "number" ? { cachedInput: last.cachedInputTokens } : {}) };
            }
            if (t) {
              const window = p.tokenUsage?.modelContextWindow; noteCompactedSize(last, active.get(threadId));
              emit({
                ...base(threadId, turnId),
                type: "thread.token-usage.updated",
                input: t.inputTokens ?? 0,
                output: t.outputTokens ?? 0, ...(typeof t.reasoningOutputTokens === "number" ? { reasoning: t.reasoningOutputTokens } : {}),
                ...(typeof t.cachedInputTokens === "number" ? { cachedInput: t.cachedInputTokens } : {}),
                ...(last?.inputTokens ? { contextTokens: last.inputTokens } : {}),
                ...(typeof window === "number" && window > 0 ? { contextWindow: window } : {}),
              });
            }
            break;
          }
          case "turn/completed": {
            if (reviewWarning && !timedOutReview) reviewNotice("warning");
            const t = p.turn ?? {};
            if (t.status === "completed") {
              if (chatgptTurn) loginAccepted();
            } else if (typeof t.error?.message === "string") {
              turnError(t.error);
            } else if (t.status === "failed" && !state.lastError && state.retryError) {
              turnError({ message: state.retryError });
            }
            if (abandoned) break;
            reportUnsupportedCalls(rolloutAt, (message) => emit({ ...base(threadId, turnId), type: "runtime.notice", message }));
            void settle(t.status === "completed", t.status === "completed" ? null : state.signInRefused ? "auth_required" :
              (state.policyRefused || classifyError({ text: state.lastError }).reason === "provider_safety" ? "provider_safety" : (state.lastError || t.status || "failed")), true);
            break;
          }
          case "error": {
            // 0.144 sends {message}; 0.139 and 0.160 nest {error:{message, codexErrorInfo}}.
            const error = p.error && typeof p.error === "object" ? p.error : { message: p.message };
            if (!error.message) break;
            // 0.160 reports each of its own reconnects ("Reconnecting... 1/5") with willRetry: true.
            if (p.willRetry === true) {
              state.retryError = String(error.message);
              break;
            }
            turnError(error);
            break;
          }
          case "modelProvider/authRecoveryStarted":
            state.authRecovery = true;
            break;
          case "modelProvider/authRecoveryCompleted":
            state.authRecovery = false;
            break;
        }
      };

      const onMessage = (msg: any) => {
        if (abandoned || state.settled) return;
        stderrSinceOutput = "";
        const loggedMessage = codexNativeIncomingLogMessage(msg, sensitiveResponseIds);
        appendNative(threadId, { dir: "in", source: "codex.app-server", msg: loggedMessage });
        if (msg.id !== undefined && (msg.result !== undefined || msg.error !== undefined)) {
          const pend = rpcPending.get(msg.id);
          if (pend) {
            rpcPending.delete(msg.id);
            if (msg.error) pend.reject(new CodexRpcError(msg.error));
            else pend.resolve(msg.result);
          }
        } else if (msg.id !== undefined && msg.method) {
          handleServerRequest(msg);
        } else if (msg.method) {
          handleNotification(msg);
        }
      };

      let stderr = "";
      // Only stderr after the last protocol message can explain an exit; older bytes are context.
      let stderrSinceOutput = "";
      const onStderr = (c: string) => {
        stderr += c;
        stderrSinceOutput += c;
        if (stderr.length > 8192) stderr = stderr.slice(-8192);
        if (stderrSinceOutput.length > 2048) stderrSinceOutput = stderrSinceOutput.slice(-2048);
      };
      const onError = (e: Error) => {
        if (abandoned) return;
        emit({ ...base(threadId, turnId), type: "runtime.error", ...describeSpawnFailure(e, config.cli, turn.cwd ?? homedir()) });
        void settle(false, "spawn_error");
      };
      const onClose = (code: number | null, signal: NodeJS.Signals | null) => {
        if (abandoned) return;
        if (state.settled) {
          void stop();
          return;
        }
        if (stopRequested) {
          void settle(false, "interrupted");
          return;
        }
        if (warmRestartable()) {
          void restartCold();
          return;
        }
        const recentStderr = stderrSinceOutput.trim();
        const hadStreamedOutput = codexTurnId !== null || state.sawStreamDelta;
        // A signal exit (OOM, kill -9) is terminal whatever the stderr says; classifyError cannot see it.
        const verdict =
          signal !== null
            ? { transient: false, reason: "interrupted" }
            : classifyError({ exitCode: code, stderr: recentStderr });
        const exitMessage = `codex exited ${code}${signal ? ` (signal ${signal})` : ""} before turn/completed${
          recentStderr ? `: ${recentStderr.slice(-300)}` : hadStreamedOutput && stderr.trim() ? "; no stderr after the last app-server output" : ""
        }`;
        // Relaunch only when turn/start was never acknowledged: a replay could re-run tools the user saw.
        if (!stopRequested && codexTurnId === null && earlyNotifications.length === 0 && verdict.transient && attempt < RETRY_MAX_ATTEMPTS - 1) {
          void relaunch(verdict.reason, exitMessage, "exit_before_result", cliExitCode({ code, signal, output: hadStreamedOutput, version: cliVersionSeen })).catch(() => {});
          return;
        }
        emit({ ...base(threadId, turnId), type: "runtime.error", message: exitMessage, errorCode: cliExitCode({ code, signal, output: hadStreamedOutput, version: cliVersionSeen }) });
        void settle(false, "exit_before_result");
      };
      const sink = { message: onMessage, stderr: onStderr, error: onError, close: onClose, exit: () => processExit.emit("exit") };
      server.attach(sink);
      if (!server.alive()) processExit.emit("exit");

      active.set(threadId, { stop, turnId, asks, steer: steerActiveTurn, sideQuestion: askSideFork, pid: child.pid });
      if (attempt === 0 && !announced) {
        announced = true;
        emit({ ...base(threadId, turnId), type: "turn.started" });
      }

      try {
        let initialized = server.initialized as { userAgent?: unknown } | undefined;
        if (initialized === undefined) {
          // Named permission profiles are an experimental app-server field in Codex 0.151.
          initialized = await request("initialize", { clientInfo: { name: "tako", title: "Tako", version: serverVersion() }, capabilities: { experimentalApi: true } });
          send({ jsonrpc: "2.0", method: "initialized", params: {} });
          server.initialized = initialized ?? null;
        }
        if (turn.ownSkills && turn.ownSkills.linkedIn !== turn.cwd) await request("skills/extraRoots/set", { extraRoots: [join(turn.ownSkills.linkedIn, ".agents", "skills")] });
        // developerInstructions replaces, rather than appends to, native config.
        let effectiveConfig: unknown;
        try {
          const configured = await request("config/read", {
            cwd: turn.cwd ?? homedir(),
            includeLayers: false,
          });
          effectiveConfig = configured?.config;
          const servers = (effectiveConfig as { mcp_servers?: unknown } | null)?.mcp_servers;
          forkMcpServers = servers === undefined ? null : mcpCatalog(servers, selectionConfig.config?.mcp_servers);
        } catch (error) {
          // Never expose a possibly secret-bearing config error; codex's "invalid configuration" carries none.
          const invalid = error instanceof CodexRpcError && /^invalid configuration\b/i.test(error.message);
          throw new Error(
            invalid
              ? "Codex rejected its configuration as invalid. Check ~/.codex/config.toml (or CODEX_HOME) for a broken entry, then retry."
              : "Could not read Codex configuration; cannot safely update bot instructions. Retry after checking Codex.",
          );
        }
        if (privateEnv.length) {
          const snapshot = (effectiveConfig as { features?: { shell_snapshot?: unknown } } | null)?.features?.shell_snapshot;
          if (provenPrivateEnv ? snapshot !== false : snapshot === true) {
            throw new Error("Codex could not disable inherited shell snapshots. No prompt was sent.");
          }
        }
        if (privateEnv.length || plan) {
          const rawPolicy = (effectiveConfig as { shell_environment_policy?: unknown } | null)?.shell_environment_policy;
          if (rawPolicy !== undefined && (!rawPolicy || typeof rawPolicy !== "object" || Array.isArray(rawPolicy))) {
            throw new Error("Codex could not confirm its shell environment policy. No prompt was sent.");
          }
          selectionConfig.config = { ...selectionConfig.config,
            ...extendShellExclusions((rawPolicy ?? {}) as Record<string, unknown>, [...(plan ? ["TAKO_CHATGPT_TOKEN"] : []), ...privateEnv]) };
        }
        if (turn.toolScope !== undefined) {
          const catalog = (effectiveConfig as { mcp_servers?: unknown } | null)?.mcp_servers;
          if (!catalog || typeof catalog !== "object" || Array.isArray(catalog)) throw new Error("Codex could not confirm its selected MCP configuration. No prompt was sent.");
          for (const [name, entry] of Object.entries(catalog)) {
            if (entry && typeof entry === "object" && (entry as { enabled?: unknown }).enabled === false) continue;
            const expected = selectedMcp.get(name);
            const actual = entry as { command?: unknown; args?: unknown; env_vars?: unknown; env?: unknown; default_tools_approval_mode?: unknown; tools?: unknown } | null;
            if (!expected || actual?.command !== expected.command
              || JSON.stringify(actual?.args ?? []) !== JSON.stringify(expected.args ?? [])
              || !Array.isArray(actual?.env_vars) || JSON.stringify([...actual.env_vars].sort()) !== JSON.stringify(Object.keys(expected.env).sort())
              || actual.default_tools_approval_mode !== (selectedApprovals.get(name) ?? "prompt")
              || (actual.env != null && (typeof actual.env !== "object" || Array.isArray(actual.env) || Object.keys(actual.env).length > 0))
              || (actual.tools != null && (typeof actual.tools !== "object" || Array.isArray(actual.tools) || Object.keys(actual.tools).length > 0))) {
              throw new Error("Codex has an MCP server outside the selected configuration. Disable native MCP entries for this account before using tool selection. No prompt was sent.");
            }
          }
        }
        if (turn.onCall && !codexHasOnly(new Set(selectedMcp.keys()), effectiveConfig)) {
          throw new Error("Codex has tools or tool servers (MCP) of its own switched on that Tako can't turn off for a call. Switch off its tool servers in Codex, update Codex, or pick another AI for calls.");
        }
        // A Codex that did not take the overrides runs nothing for a guest.
        if (engineToolsOff && !codexShellDisabled(effectiveConfig)) {
          throw new Error(`This Codex could not turn its shell off, so it can't run this turn. Update Codex, or switch this bot to Claude.${turn.confinedWhy ? ` ${turn.confinedWhy}` : ""}`);
        }
        if (turn.guestConfined && !codexOpensNoLivePage(effectiveConfig)) {
          throw new Error(`This Codex could not be kept from opening live web pages, so it can't run this turn. Update Codex, or switch this bot to Claude.${turn.confinedWhy ? ` ${turn.confinedWhy}` : ""}`);
        }
        const stableInstructions = typeof turn.systemStable === "string" && typeof turn.systemVolatile === "string"
          ? turn.systemStable
          : null;
        const promptSplit = stableInstructions !== null;
        const developerInstructions = turn.onCall ? turn.system ?? "" : codexDeveloperInstructions(
          effectiveConfig,
          stableInstructions ?? turn.system ?? "",
        );
        let approvalParams: CodexApprovalParams = turn.onCall ? callApprovalParams() : namedApprovalParams(approvalMode, approvalMode === "full" ? undefined : engineReadScope({
          dataDir: DATA_DIR, home: homedir(), cwd: turn.cwd ?? homedir(), botId: turn.botId, threadId,
        }), effectiveConfig);
        const skillsOff = codexSkillsOff(env, turn);
        const stepTrust = await stepHook?.trustConfig(request, turn.cwd ?? homedir());
        const threadConfig = () => ({ config: { ...selectionConfig.config, ...skillsOff, ...approvalParams.config, ...stepTrust } });
        // Codex's `never` means "do not ask to escalate", not "grant every requested permission":
        // only Full may synthesize approvals.
        autoAcceptPermissions = approvalMode === "full";
        const selection = config.managed
          ? { model: turn.model, modelProvider: "tako_company" }
          : config.authMode === "chatgpt-plan"
            ? { model: turn.model, modelProvider: "openai_chatgpt_plan" }
            : decodeCodexSelection(turn.model);
        const cursor = typeof turn.resumeCursor === "string" ? turn.resumeCursor : null;
        let startedModel: string | null = null;
        let resumedNativeThread = false;
        let rebuiltFromReplay = false;
        let promptText = turn.text;
        const contract = JSON.stringify([turn.onCall ? { ...selectionConfig.config, ...approvalParams.config } : threadConfig(), approvalParams.thread, selection]);
        const loaded = cursor ? server.threads.get(cursor) : undefined;
        if (loaded && loaded.contract !== contract) throw new StaleWarmThread();
        const remember = (id: string, path: unknown) => server.threads.set(id, {
          takoThreadId: threadId, contract, approval: approvalParams, ...(typeof path === "string" ? { rolloutPath: path } : {}), lastUsed: Date.now(),
        });
        if (cursor && loaded) {
          // Still loaded here with these settings: resuming would only rejoin it.
          codexThreadId = cursor;
          approvalParams = loaded.approval as CodexApprovalParams;
          rolloutAt = rolloutMark(loaded.rolloutPath);
          resumedNativeThread = true;
          warmThread = true;
          state.usageBaseline = loaded.usage;
        } else if (cursor) {
          const resumeThread = () => request("thread/resume", {
            ...threadConfig(),
            threadId: cursor,
            developerInstructions,
            model: selection.model,
            ...(selection.modelProvider ? { modelProvider: selection.modelProvider } : {}),
            ...approvalParams.thread,
          });
          // An archived session is unarchived and resumed; if that fails it is rebuilt like a missing one.
          const resumeUnarchived = () => resumeThread().catch((error) => !archivedNativeCodexThread(error, cursor) ? Promise.reject(error)
            : request("thread/unarchive", { threadId: cursor }).then(resumeThread, () => Promise.reject(error)));
          try {
            let resumed;
            try {
              resumed = await resumeUnarchived();
            } catch (error) {
              if (!approvalParams.fallback || !permissionProfileUnsupported(error)) throw error;
              approvalParams = approvalParams.fallback;
              resumed = await resumeUnarchived();
            }
            assertProfileApplied(approvalParams, resumed);
            approvalParams = withResolvedSandbox(approvalParams, resumed);
            codexThreadId = resumed?.thread?.id ?? cursor;
            rolloutAt = rolloutMark(resumed?.thread?.path);
            resumedNativeThread = true;
            remember(codexThreadId!, resumed?.thread?.path);
          } catch (error) {
            const failure = classifyResumeFailure({
              attempted: true,
              rejected: error instanceof CodexRpcError,
              promptSubmitted,
              producedOutput: state.sawStreamDelta,
            });
            if (recoveredMissingSession || stopRequested || state.settled ||
                !turn.recoveryText?.trim() || !(missingNativeCodexThread(error, cursor) || archivedNativeCodexThread(error, cursor)) || !mayReplay(failure)) throw error;
            recoveredMissingSession = true;
            const rebuild = recoveryPromptFor({ recoveryText: turn.recoveryText, currentText: turn.text });
            rebuiltFromReplay = rebuild.replayed;
            promptText = rebuild.text;
          }
        }
        if (turn.compact && !resumedNativeThread) throw new Error("this conversation has no Codex thread to compact yet");
        if (!codexThreadId) {
          const startThread = () => request("thread/start", {
              ...threadConfig(),
              developerInstructions,
              cwd: turn.cwd ?? homedir(),
              model: selection.model,
              ...(selection.modelProvider ? { modelProvider: selection.modelProvider } : {}),
              ...approvalParams.thread,
              ...(engineToolsOff ? { environments: [] } : {}),
              ...(turn.onCall ? {} : codexDynamicToolParams(cliVersionSeen)),
              ephemeral: false,
            });
          let started;
          try {
            started = await startThread();
          } catch (error) {
            if (!approvalParams.fallback || !permissionProfileUnsupported(error)) throw error;
            approvalParams = approvalParams.fallback;
            started = await startThread();
          }
          assertProfileApplied(approvalParams, started);
          approvalParams = withResolvedSandbox(approvalParams, started);
          codexThreadId = started?.thread?.id ?? null;
          rolloutAt = rolloutMark(started?.thread?.path);
          startedModel = started?.model ?? null;
          if (codexThreadId) remember(codexThreadId, started?.thread?.path);
        }
        if (!codexThreadId) throw new Error("Codex did not return a native thread id");
        if (stepHook) {
          stopAskingSteps = answerStepsDuringTurn(codexThreadId, { asks, allowed: allowedSteps, waitMs: turn.approvalWaitMs ?? 15 * 60_000, emit: (event) => emit({ ...base(threadId, turnId), ...event }) });
          if (!warmThread && !turn.guestConfined && !await stepHook.asksEveryTime(request, codexThreadId, initialized?.userAgent)) emit({ ...base(threadId, turnId), type: "runtime.notice", message: CODEX_STEPS_UNASKED });
        }
        const { deliverVolatile, hadVolatile, commitVolatile } = await syncCodexInstructions(
          threadId,
          codexThreadId,
          developerInstructions,
          promptSplit ? turn.systemVolatile ?? "" : "",
          resumedNativeThread,
          request,
          Boolean(turn.mentionTurn),
        );
        if (deliverVolatile) {
          promptText = withContextNote(
            volatileContextNote(promptSplit ? turn.systemVolatile ?? "" : "", hadVolatile),
            promptText,
          );
        }
        emit({ ...base(threadId, turnId), type: "session.started", sessionId: codexThreadId, model: startedModel ?? turn.model ?? null, ...(rebuiltFromReplay ? { rebuilt: true } : {}) });
        if (rebuiltFromReplay) emit({ ...base(threadId, turnId), type: "runtime.notice", message: rebuiltSessionNotice() });
        const turnInput = [
          ...(promptText ? [{ type: "text" as const, text: promptText }] : []),
          ...await codexImageInputs(turn.images),
        ];
        if (warmThread && !turn.onCall) await request("skills/list", { cwds: [turn.cwd ?? homedir()], forceReload: true });
        const startTurn = () => {
          promptSubmitted = true;
          startingNativeTurn = true;
          if (turn.compact) return request("thread/compact/start", { threadId: codexThreadId });
          return request("turn/start", {
            threadId: codexThreadId,
            input: turnInput,
            ...approvalParams.turn,
            // No environment: exec_command, apply_patch and view_image are refused (codex-cli 0.159.0).
            // Without the experimental API the field is rejected, not ignored.
            ...(engineToolsOff ? { environments: [] } : {}),
            // Spread, not `effort ?? null`: codex-cli 0.146.0 treats null as absent (the thread keeps
            // its effort), rejects "", and thread/start takes no effort, so a thread keeps its last level.
            ...(turn.effort ? { effort: turn.effort } : {}),
            // codex-cli 0.179.0 keeps a thread's tier until sent another; "default" is standard speed.
            ...(turn.fastMode === undefined ? {} : { serviceTier: turn.fastMode ? CODEX_FAST_TIER : "default" }),
          });
        };
        const waitNames = !warmThread && supportsMcpStartup(initialized?.userAgent) ? enabledMcpMounts([...selectedMcp.keys()], effectiveConfig, turn.toolScope !== undefined) : [];
        const mcpReady = await mcpStartup.settled(waitNames, stopSignal.signal);
        if (!mcpReady || stopRequested || state.settled) return releaseSlot();
        try {
          await startTurn();
        } catch (error) {
          if (!approvalParams.fallback || !permissionProfileUnsupported(error)) throw error;
          approvalParams = approvalParams.fallback;
          await startTurn();
        }
        if (commitVolatile && !turn.compact) commitVolatile();
        releaseSlot();
      } catch (e) {
        const failure = e instanceof Error ? e : { text: String(e) };
        const raw = e instanceof Error ? e.message : String(e);
        const refused = chatgptTurn && loginMark() !== null && codexSignInRefused({ message: raw });
        hideRefusedModel(raw);
        const message = refused ? codexSignInExpired(raw) : codexUserError(raw, route);
        const needsAuth = refused || /(?:\b401\b|unauthorized|missing bearer|authentication required)/i.test(raw);
        const verdict = classifyError(failure);
        if (warmRestartable() && (e instanceof StaleWarmThread || !server.alive() || /\btimed out after\b/.test(raw))) return restartCold();
        if (!state.settled && !abandoned && !recoveredMissingSession && !stopRequested && !needsAuth && codexTurnId === null && earlyNotifications.length === 0 && verdict.transient && attempt < RETRY_MAX_ATTEMPTS - 1 && state.sawStreamDelta === false) {
          return relaunch(verdict.reason, message, "rpc_error");
        }
        if (!state.settled && !abandoned) {
          if (refused) loginRefused(); else if (chatgptTurn && CODEX_MISSING_CREDENTIALS.test(raw)) loginCheck.forget();
          emit({
            ...base(threadId, turnId), type: "runtime.error",
            message: earlyNotifications.some((event) => ["commandExecution", "fileChange", "mcpToolCall", "webSearch"].includes(event.params?.item?.type))
              ? `${message} A tool action may have run. Check its effects before trying again.` : message,
            ...(needsAuth ? { setup: true } : codexLimitFacts(raw, route)), ...codexRequestFailureCode(e, raw, message),
          });
          await settle(false, needsAuth ? "auth_required" : verdict.reason === "provider_safety" ? "provider_safety" : "rpc_error");
        }
      }
    };

    launch(0);
    return { turnId };
  };

  const versionOf = cliVersionReader(config.cli, config.cli === "codex"
    ? "Tako can't find Codex on this computer. Install your own copy with npm install -g @openai/codex, then check again." : undefined);
  const snapshot = async (): Promise<ProviderSnapshot> => {
    const env = childEnv();
    const probe = await new Promise<ReturnType<typeof versionOf>>((resolve) => {
      execCli(config.cli, ["--version"], { timeout: 8000, env }, (err, stdout) => resolve(versionOf(err, stdout)));
    });
    if (!("version" in probe)) return { state: "unavailable", reason: probe.reason, ...(plan ? { chatgptPlan: true } : {}) };
    const { version } = probe; cliVersionSeen = version;
    if (planAuth) return { state: "available", version, chatgptPlan: true, billing: "subscription", ...await planAuth.snapshot(), update: await codexReleaseUpdate(version, config.cli),
      ...(planWarning ? { warning: { title: "Check ChatGPT connection", message: planWarning } } : {}) };
    if (config.managed) return { state: "available", version, authenticated: Boolean(input.environment.TAKO_COMPANY_API_KEY && input.environment.CODEX_HOME), billing: "metered" };
    const previousCliVersion = modelsCliVersion;
    modelsCliVersion = version;
    if (previousCliVersion !== null && previousCliVersion !== version) { await appServers.closeIdle(); await refreshModels(); }
    const authenticated = await codexLoginStatus(config.cli, env) === "signed-in";
    currentOwnRefused();
    if (authenticated && loginRejected()) {
      return { state: "available", version, authenticated: false, reason: CODEX_SIGN_IN_EXPIRED,
        update: await codexReleaseUpdate(version, config.cli), billing: "subscription" };
    }
    const email = authenticated ? await codexAccountEmail(config.cli, env) : null;
    return {
      state: "available",
      version,
      authenticated,
      ...(email ? { account: { email } } : {}),
      update: await codexReleaseUpdate(version, config.cli),
      billing: "subscription",
    };
  };

  const oneShotText = async (prompt: string, options: TextGenerationOptions, instructions?: string): Promise<string> => {
    if (startupModelRefresh) await startupModelRefresh;
    if (disposed) throw new Error("This provider was removed.");
    const env = childEnv();
    let providerArgs: string[] = [];
    if (planAuth) {
      if (planSigningOut) throw new Error("This ChatGPT account is being disconnected.");
      if (!models.options.length) await refreshModels();
      env.TAKO_CHATGPT_TOKEN = await planAuth.accessToken();
      if (planSigningOut || disposed) throw new Error("This ChatGPT account is being disconnected.");
      mkdirSync(join(planDirectory, "codex"), { recursive: true, mode: 0o700 });
      providerArgs = chatgptPlanCodexArgs();
    } else if (config.managed) {
      if (!input.environment.TAKO_COMPANY_API_KEY || !input.environment.CODEX_HOME) {
        throw new Error("Company model access is unavailable. Reconnect your organization; personal billing will not be used.");
      }
      providerArgs = managedCodexArgs(config.managed);
    }
    const route = options.model ? { model: options.model } : codexBackgroundRoute(models, smallModelsUsable(), options.fallback);
    if (!route) throw new Error("Codex lists no model for background calls. Refresh models in Settings → Models → ChatGPT.");
    return runCodexBackgroundRoute(route, (id) => {
      const selection = planAuth || config.managed ? { model: id, modelProvider: null } : decodeCodexSelection(id);
      return runCodexOneShot({
        spawn: spawnCli, kill: killCliTree, cli: config.cli, env, prompt, instructions, options,
        model: selection.model ?? id,
        modelProvider: selection.modelProvider,
        providerArgs: planAuth || config.managed ? providerArgs : [...codexLocalProviderArgs(env, id), ...codexProviderArgs(env, selection.modelProvider)],
        describeError: (message) => {
          const route: CodexRoute = planAuth ? "plan" : selection.modelProvider === OFFICIAL_CODEX_PROVIDER ? "own" : "other";
          if (route === "plan") hideAccountRefusedModel(selection.model ?? id, message, route);
          return route === "own" && codexAccountRefusedModel(message, route) ? message.slice(0, 400) : codexUserError(message, route);
        },
      });
    }, options);
  };

  return {
    instanceId,
    driverKind: DRIVER_KIND,
    displayName: input.displayName,
    enabled: input.enabled,
    get models() {
      return models;
    },
    ...(plan || config.managed ? {} : { modelCatalogKey: "openai" }),
    quickModelsUsable: smallModelsUsable,
    refreshModels,
    ...(startupModelRefresh ? { startupModelRefresh } : {}),
    generateMemoryText: (prompt, options = {}) => oneShotText(prompt, options),
    reviewPermission: ({ instructions, question }, options) => oneShotText(question, options, instructions),
    ...(plan ? { authenticationMethod: "browser-pkce" as const } : {}),
    startAuthentication: async (options) => {
      if (planSigningOut || disposed) throw new Error("This account is being disconnected. Wait before signing in again.");
      return planAuth ? planAuth.start() : authentication.start(options);
    },
    ...(planAuth ? {} : { completeAuthentication: (flowId: string, callbackUrl: string) => authentication.complete(flowId, callbackUrl) }),
    getAuthentication: async (flowId) => {
      const result = await (planAuth ?? authentication).get(flowId);
      if (planAuth && result.phase === "succeeded") planWarning = undefined;
      if (planAuth && result.phase === "succeeded" && !models.options.length) await refreshModels();
      return result;
    },
    cancelAuthentication: () => (planAuth ?? authentication).cancel(),
    signOut: async () => {
      if (!planAuth) {
        const mark = loginMark();
        await appServers.closeIdle();
        await authentication.signOut();
        loginAccepted(mark);
        if (forgetOwnRefused()) await refreshModels();
        return;
      }
      planSigningOut = true;
      planGeneration++;
      try {
        const stopped = await Promise.all([...active.values()].map(({ stop }) => stop()));
        if (stopped.some(value => !value) || !await appServers.closeIdle()) throw new Error("A ChatGPT task could not stop safely. Stop the task before signing out.");
        models = { default: "", options: [] };
        await planAuth.signOut();
        planWarning = undefined;
      } catch (error) {
        if ((error as { code?: string }).code !== "chatgpt_revocation_unconfirmed") throw error;
        planWarning = (error as Error).message;
      } finally { planSigningOut = false; }
    },
    snapshot,
    adapter: {
      provider: DRIVER_KIND,
      capabilities: {
        sessionModelSwitch: "unsupported",
        guestTurns: "confined",
        queueing: true,
        nativeCompact: true,
        computerMcp: true,
        localComputerMcp: true,
        appsMcp: true,
        agentsMcp: true,
      customMcp: true,
        browserMcp: true,
        emailMcp: true,
        images: true,
        nativeImageInput: true,
        effortLevels: ["low", "medium", "high", "xhigh", "max"],
        strictResume: true,
      },
      sendTurn,
      interruptTurn: async (threadId, _turnId, reason) => {
        await active.get(threadId)?.stop(reason === "reply-sent");
      },
      steer: async (threadId, text, _images, _aside, unread) => {
        const turn = active.get(threadId);
        return turn?.steer ? await turn.steer(text, unread) : "refused";
      },
      sideQuestion: async (threadId, question, history, signal) => {
        const turn = active.get(threadId);
        if (!turn?.sideQuestion) throw new Error("no running turn");
        return turn.sideQuestion(question, history, signal);
      },
      commands: engineCommands.commands,
      respondToRequest: async (threadId, requestId, decision) => {
        const turn = active.get(threadId);
        const finish = turn?.asks.get(requestId);
        if (!finish) return "unavailable";
        return (await finish(decision.behavior, decision.message, decision.byTako ? "system" : "user"))
          ?? (decision.behavior === "allow" ? "allowed-once" : decision.behavior === "answer" ? "answered" : "rejected");
      },
      hasSession: (threadId) => active.has(threadId),
      enginePid: (threadId) => active.get(threadId)?.pid,
      stopAll: async () => {
        await Promise.all([...active.values()].map(({ stop }) => stop()));
        await appServers.closeIdle();
      },
      onEvent: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    },
    dispose: async () => {
      disposed = true;
      planGeneration++;
      await authentication.dispose();
      await planAuth?.dispose();
      await Promise.all([...active.values()].map(({ stop }) => stop()));
      await appServers.closeIdle();
      listeners.clear();
    },
  };
},
};
