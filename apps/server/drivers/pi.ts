// The pi coding agent (@earendil-works/pi-coding-agent) over its own stdio JSON-RPC mode
// (`pi --mode rpc`), not ACP. pi is BYOK and reads ~/.pi/agent/auth.json itself, so
// this driver holds no key; resumeCursor is pi's `sessionFile` (switch_session).
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

import { piAgentDir } from "../app-skills/project-skills.ts";
import { PROVIDER_CREDENTIAL_ENV, stripWorkspaceCredentialEnv } from "../config.ts";
import { openStartupModelCatalog, unconfirmedModelCatalog, writeStartupModelCache } from "../startup-model-catalog.ts";
import { augmentedPath } from "../env-path.ts";
import { describeSpawnFailure, execCli, killCliTree, spawnCli } from "../procs.ts"; import { secretRunEnv } from "../secret-run-command.ts";
import {
  deletePromptSplitReceipt,
  promptHalves,
  readPromptSplitReceipt,
  splitSessionPrompt,
  writePromptSplitReceipt,
} from "./prompt-split.ts";
import type { PromptSplitReceipt } from "./prompt-split.ts";
import { piSkillArgs } from "./pi-skills.ts";
import { SPAWNED_PROXIES } from "../proxy-paths.ts";
import { commandSummary, toolDetailPreview } from "../tool-summary.ts";
import { rebuiltSessionNotice } from "../resume-recovery.ts";

import type {
  DriverCreateInput,
  EffortLevel,
  ModelCatalog,
  ProviderDriver,
  ProviderInstance,
  ProviderSnapshot,
  RuntimeEvent,
  RuntimeEventListener,
  SendTurnInput,
  SteerOutcome,
} from "../contracts.ts";
import { EFFORT_LEVELS } from "../../../packages/shared/wire.ts";
import { newEventId, newId, reviewAsOnePrompt } from "../contracts.ts";
import { ASK_USER_TOOL, MAX_QUESTION_TEXT, parseAskQuestions, parseChoices, questionAnswersByQuestion } from "../../../packages/shared/ask-question.ts";
import {
  decodeInjectId,
  encodeInjectId,
  hostApiKey,
  localHost,
  mergeLocalInject,
} from "./local-inject.ts";
import { appendNative } from "./native.ts";
import { createHiddenTurns, HIDDEN_TURN_PREFIX, type HiddenTurnRunner } from "./hidden-turn-text.ts";
import { allowsTool, parseToolScope } from "../../../packages/shared/tool-scope.ts";
import { buildMcpServers } from "./pi-mcp-servers.ts";

import { decodePiFrame, PiRpcChunks, piLineReader, readPiPromptImages, withoutImageBytes } from "./pi-rpc.ts";
import { piCatalogFromFrame, piModelId, splitPiModel } from "./pi-catalog.ts";
import { PiRunUsage, piPromptTokens, type PiUsage, type TurnUsage } from "./pi-usage.ts";
import { permissionLaunchCwd } from "./permission-command.ts";
import { refusalNote } from "./refusal-note.ts";
import { piStepRequest, type PiStepRequest } from "./pi-step-request.ts";
import { compactPiSession, piCompactionConfirmed, piCompactionUpdates, type PiCompactionFrame } from "./pi-compaction.ts";
import { answeredButNotHandedBack, createSteeredMessages, userMessageText } from "./steered-messages.ts";
import { piIsIdle, reopenOrRebuildPiSession, PiRpcRefusalError, type PiSession } from "./pi-session.ts";
import { startPi, type PiProcess } from "./pi-process.ts";

type PiAnswer = "allow" | "deny" | "answer";

const DRIVER_KIND = "piAgent";
const PI_ARGS = ["--mode", "rpc"];
const PI_UNSAVED_ARGS = [...PI_ARGS, "--no-session"];
const CALL_PI_ARGS = ["--no-extensions", "--no-context-files", "--no-prompt-templates", "--append-system-prompt", ""];
const PI_MODEL_UPDATE_ARGS = ["update", "--models", "--no-approve"];
/** omp's RPC transport caps a frame at 1 MiB and chunks bigger ones only after the client
 *  negotiates protocol 2. Vanilla pi has no handshake frame to wait for. */
const PI_NEGOTIATE_FRAME = { id: "negotiate", type: "negotiate_protocol", protocolVersion: 2 };
const PI_PROMPT_RE_ANCHOR_TURNS = 8;
/** How long to wait after a finished turn_end for agent_end, which some runtimes never send. */
const PI_AGENT_END_GRACE_MS = 60_000;
const PI_ABORT_CONFIRM_MS = 2_000;
/** A prompt sent before pi answers new_session or switch_session runs on a session pi then replaces, so the turn waits
 *  for that answer however long it takes, and says so in the chat after this long. */
const PI_SESSION_SLOW_MS = 20_000;
const PI_SESSION_SLOW = "Taking longer than usual to start. Press Stop to cancel.";

export function piThinkingLevel(effort: EffortLevel): (typeof EFFORT_LEVELS)[number] | "off" {
  return effort === "none" ? "off" : effort;
}

export function preferPiInjectRows(catalog: ModelCatalog): ModelCatalog {
  const injectIds = new Set(
    catalog.options.filter((option) => decodeInjectId(option.id)).map((option) => option.id),
  );
  if (!injectIds.size) return catalog;
  const options = catalog.options.filter((option) => {
    if (decodeInjectId(option.id)) return true;
    const slash = option.id.indexOf("/");
    if (slash <= 0) return true;
    return !injectIds.has(encodeInjectId(option.id.slice(0, slash), option.id.slice(slash + 1)));
  });
  let def = catalog.default;
  if (def && !options.some((option) => option.id === def)) {
    const slash = def.indexOf("/");
    const mapped = slash > 0 ? encodeInjectId(def.slice(0, slash), def.slice(slash + 1)) : "";
    def = injectIds.has(mapped) ? mapped : (options[0]?.id ?? "");
  }
  return { default: def, options };
}

export async function applyPiLocalCatalog(
  catalog: ModelCatalog,
  env: Record<string, string | undefined> = process.env,
  fetchImpl: typeof fetch = fetch,
): Promise<ModelCatalog> {
  return preferPiInjectRows(await mergeLocalInject(catalog, env, fetchImpl));
}

const piDir = (env: Record<string, string | undefined>) => piAgentDir(env, env.HOME || env.USERPROFILE || homedir());

/** Upsert a live local host into pi's models.json so `set_model` can reach it. */
export function ensurePiInjectModel(
  modelId: string,
  env: Record<string, string | undefined> = process.env,
): { provider: string; modelId: string } | null {
  const split = splitPiModel(modelId);
  if (!split) return null;
  const inject = decodeInjectId(modelId);
  if (!inject) return split;
  const host = localHost(inject.host);
  if (!host) return split;

  const dir = piDir(env);
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "models.json");
  let root: Record<string, unknown> = { providers: {} };
  if (existsSync(path)) {
    try {
      const parsed = JSON.parse(readFileSync(path, "utf8")) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        root = parsed as Record<string, unknown>;
      } else {
        return split;
      }
    } catch {
      return split;
    }
  }

  const providers =
    root.providers && typeof root.providers === "object" && !Array.isArray(root.providers)
      ? { ...(root.providers as Record<string, unknown>) }
      : {};
  const previous = providers[inject.host];
  const existing: Record<string, unknown> =
    previous && typeof previous === "object" && !Array.isArray(previous)
      ? { ...(previous as Record<string, unknown>) }
      : {};
  existing.baseUrl = host.baseUrl;
  existing.api = typeof existing.api === "string" && existing.api ? existing.api : "openai-completions";
  existing.apiKey = hostApiKey(host, env);
  if (!existing.compat) {
    existing.compat = { supportsDeveloperRole: false, supportsReasoningEffort: true };
  }
  const models: Array<Record<string, unknown>> = Array.isArray(existing.models)
    ? existing.models.filter(
        (row): row is Record<string, unknown> => Boolean(row) && typeof row === "object" && !Array.isArray(row),
      )
    : [];
  if (!models.some((row) => row.id === inject.model)) {
    models.push({
      id: inject.model,
      name: inject.model,
      reasoning: true,
      input: ["text"],
      contextWindow: 131072,
      maxTokens: 16384,
    });
  }
  existing.models = models;
  providers[inject.host] = existing;
  root.providers = providers;
  writeFileSync(path, `${JSON.stringify(root, null, 2)}\n`, { mode: 0o600 });
  try {
    chmodSync(path, 0o600);
  } catch {}
  return split;
}

function readPiDefaultModel(env: Record<string, string | undefined>): string {
  try {
    const s = JSON.parse(readFileSync(join(piDir(env), "settings.json"), "utf8")) as {
      defaultProvider?: string;
      defaultModel?: string;
    };
    return s.defaultProvider && s.defaultModel ? `${s.defaultProvider}/${s.defaultModel}` : "";
  } catch {
    return "";
  }
}

export async function fetchPiModels(
  cli: string,
  env: Record<string, string | undefined>,
): Promise<ModelCatalog> {
  const child = spawnCli(cli, PI_UNSAVED_ARGS, { stdio: ["pipe", "pipe", "pipe"], env });
  return new Promise((resolve) => {
    let done = false;
    const fallbackDefault = readPiDefaultModel(env);
    const finish = (catalog: ModelCatalog) => {
      if (done) return;
      done = true;
      try {
        killCliTree(child);
      } catch {}
      resolve(catalog);
    };
    const timer = setTimeout(() => finish({ default: "", options: [] }), 15_000);
    timer.unref?.();
    const chunks = new PiRpcChunks();
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", piLineReader((line) => {
      const frame = decodePiFrame(line, chunks);
      if (frame?.command !== "get_available_models") return false;
      clearTimeout(timer);
      finish(piCatalogFromFrame(frame, fallbackDefault) ?? { default: fallbackDefault, options: [] });
      return true;
    }));
    child.on("error", () => finish({ default: "", options: [] }));
    child.on("close", () => finish({ default: "", options: [] }));
    try {
      child.stdin.write(`${JSON.stringify(PI_NEGOTIATE_FRAME)}\n`);
      child.stdin.write(JSON.stringify({ id: "catalog", type: "get_available_models" }) + "\n");
    } catch {
      finish({ default: "", options: [] });
    }
  });
}

export async function updatePiModelCatalog(
  cli: string,
  env: Record<string, string | undefined>,
): Promise<boolean> {
  return new Promise((resolve) => {
    execCli(
      cli,
      PI_MODEL_UPDATE_ARGS,
      { env, timeout: 60_000, maxBuffer: 1024 * 1024 },
      (error) => resolve(!error),
    );
  });
}

export interface PiConfig {
  cli: string;
}

function decodeConfig(raw: unknown): PiConfig {
  if (raw === null || raw === undefined) return { cli: "pi" };
  if (typeof raw !== "object") throw new Error("pi config must be an object");
  const obj = raw as { cli?: unknown };
  if (obj.cli !== undefined && typeof obj.cli !== "string") throw new Error("pi config `cli` must be a string");
  return { cli: obj.cli && obj.cli.trim() ? obj.cli.trim() : "pi" };
}

const EMPTY: ModelCatalog = { default: "", options: [] };

interface PiEvent {
  type: string;
  command?: string;
  success?: boolean;
  data?: unknown;
  assistantMessageEvent?: { type?: string; delta?: string };
  toolCallId?: string;
  toolName?: string;
  args?: unknown;
  result?: unknown;
  isError?: boolean;
  message?: { role?: string; content?: unknown; stopReason?: string; errorMessage?: string; usage?: PiUsage };
  usage?: PiUsage;
  isTerminal?: boolean;
  willRetry?: boolean;
  aborted?: boolean;
  errorMessage?: string;
  id?: string;
  method?: string;
  options?: unknown[];
  title?: string;
  confirmDetail?: string;
}

function piEnvironment(source: Record<string, string | undefined>): Record<string, string | undefined> {
  const env: Record<string, string | undefined> = { ...source, PATH: augmentedPath() };
  // pi reads provider keys from its env: an inherited key would flip billing, and workspace
  // credentials are the harness's secrets.
  stripWorkspaceCredentialEnv(env);
  for (const key of PROVIDER_CREDENTIAL_ENV) delete env[key];
  return env;
}

export const PiDriver: ProviderDriver<PiConfig> = {
  driverKind: DRIVER_KIND,
  metadata: { displayName: "pi", supportsMultipleInstances: true, access: "custom" },
  install: {
    command: {
      darwin: "npm install -g @earendil-works/pi-coding-agent",
      linux: "npm install -g @earendil-works/pi-coding-agent",
      win32: "npm install -g @earendil-works/pi-coding-agent",
    },
    needsNode: true,
    docsUrl: "https://pi.dev",
  },
  models: EMPTY,
  decodeConfig,
  defaultConfig: () => decodeConfig({}),

  async create(input: DriverCreateInput<PiConfig>): Promise<ProviderInstance> {
    const { instanceId, config } = input;
    const catalogEnv = piEnvironment({ ...process.env, ...input.environment });
    let models = EMPTY;
    const readModels = async () => {
      let base = models, listed = false;
      try {
        const resolved = await fetchPiModels(config.cli, catalogEnv);
        if (resolved.options.length) [base, listed] = [resolved, true];
      } catch {}
      try {
        const next = await applyPiLocalCatalog(base, catalogEnv);
        if (next.options.length) models = next;
      } catch {
        if (base.options.length) models = base;
      }
      try { if (!listed) unconfirmedModelCatalog(models); writeStartupModelCache(instanceId, models); } catch {}
    };
    const refreshModels = async () => {
      await updatePiModelCatalog(config.cli, catalogEnv);
      await readModels();
    };
    const startupModelRefresh = (await openStartupModelCatalog({
      instanceId,
      use: (catalog) => { models = catalog; },
      current: () => models,
      refresh: readModels,
    }))?.pending ?? null;

    const listeners = new Set<RuntimeEventListener>();
    const active = new Map<string, {
      stop: (reason?: "reply-sent") => Promise<void>;
      end: () => Promise<void>;
      turnId: string;
      pending: Map<string, (decision: { behavior: PiAnswer; message?: string }) => PiAnswer>;
      steer?: (text: string, unread?: () => void) => Promise<SteerOutcome>;
    }>();

    const resting = new Map<string, { pi: PiProcess; session: PiSession; model: string | null }>();

    const stopAll = async () => {
      const ends = [...[...active.values()].map(({ end }) => end), ...[...resting.values()].map(({ pi }) => pi.end)];
      resting.clear();
      const results = await Promise.allSettled(ends.map((end) => Promise.resolve().then(end)));
      const failure = results.find((result) => result.status === "rejected");
      if (failure) throw failure.reason;
    };

    const hidden = createHiddenTurns();
    const emit = (event: RuntimeEvent) => {
      if (hidden.take(event)) return;
      for (const l of Array.from(listeners)) l(event);
    };
    const base = (threadId: string, turnId: string) => ({
      eventId: newEventId(),
      provider: DRIVER_KIND,
      providerInstanceId: instanceId,
      threadId,
      turnId,
      createdAt: new Date().toISOString(),
    });

    const sendTurn = async (turn: SendTurnInput) => {
      if (startupModelRefresh) await startupModelRefresh;
      const { threadId } = turn;
      const selection = parseToolScope(turn.toolScope);
      if (!selection.ok) throw new Error(selection.error);
      const toolScope = selection.scope;
      if (active.has(threadId)) throw new Error("a turn is already running on this thread");
      const turnId = newId();
      const pending = new Map<string, (decision: { behavior: PiAnswer; message?: string }) => PiAnswer>();
      const askTimers = new Set<ReturnType<typeof setTimeout>>();
      let settled = false;
      let replySent = false;
      let completion: Promise<void> | null = null;
      let endStopReason: string | undefined;
      const runUsage = new PiRunUsage();
      let completionOutcome: { ok: boolean; stopReason: string; cost?: number; usage?: TurnUsage } | null = null;
      let endErrorMessage: string | undefined;
      let agentEndTimer: ReturnType<typeof setTimeout> | null = null;
      const images = readPiPromptImages(turn);

      // Before any credential-bearing temp file, so a model setup failure leaves nothing to clean up.
      if (typeof turn.model === "string" && turn.model) {
        ensurePiInjectModel(turn.model, { ...process.env, ...input.environment });
      }

      const rested = resting.get(threadId);
      resting.delete(threadId);
      const reused = rested?.pi.running() ? rested : undefined;
      const askUser = toolScope === undefined || allowsTool(toolScope, { kind: "native", name: ASK_USER_TOOL });
      const pi = reused?.pi ?? startPi({
        cli: config.cli,
        args: [...(turn.onCall || threadId.startsWith(HIDDEN_TURN_PREFIX) ? PI_UNSAVED_ARGS : PI_ARGS), ...(turn.onCall ? CALL_PI_ARGS : []), ...piSkillArgs({ ...process.env, ...input.environment }, turn), "-e", SPAWNED_PROXIES.piMcpExtension],
        ...(turn.onCall ? { systemPrompt: turn.system } : {}),
        cwd: turn.cwd,
        env: piEnvironment({ ...process.env, ...input.environment, ...secretRunEnv(turn.integrations?.secretRun) }),
        mcp: { mcpServers: buildMcpServers(turn) ?? {}, toolScope, approvalMode: turn.approvalMode, askUser },
      });
      const { child, scopeReadyPath } = pi;
      let runBegan = !reused, prompted = false, replying = false, runEnded = false, abortWanted = false;
      let abortTimer: ReturnType<typeof setTimeout> | undefined;
      let assistantText = "";
      let session: PiSession | undefined;
      let confirmedModel: string | null = reused?.model ?? null;
      let sessionFile: string | null = null;
      let compactionObserved = false;
      let nativeCompacted = false;
      let compactionEnded = false;
      const responseWaiters = new Map<string, { resolve: (data: unknown) => void; reject: (err: Error) => void; timer?: NodeJS.Timeout }>();
      let steerSeq = 0;
      const steered = createSteeredMessages();
      const rejectWaiters = (err: Error) => {
        for (const waiter of responseWaiters.values()) {
          clearTimeout(waiter.timer);
          waiter.reject(err);
        }
        responseWaiters.clear();
      };
      const awaitResponse = (command: string, timeoutMs = 20_000, key = command) =>
        new Promise<unknown>((resolve, reject) => {
          const timer = timeoutMs === Infinity ? undefined : setTimeout(() => {
            responseWaiters.delete(key);
            reject(new Error(`pi ${command} timed out`));
          }, timeoutMs);
          timer?.unref?.();
          responseWaiters.set(key, { resolve, reject, timer });
        });
      const send = (obj: Record<string, unknown>) => {
        appendNative(threadId, { dir: "out", source: "pi.rpc", msg: withoutImageBytes(obj) });
        child.stdin.write(JSON.stringify(obj) + "\n");
      };
      // Vanilla pi refuses the unknown command; no waiter is keyed for the reply.
      if (!reused) send(PI_NEGOTIATE_FRAME);

      const flushAssistantText = () => {
        const text = assistantText;
        assistantText = "";
        if (!text.trim()) return;
        emit({ ...base(threadId, turnId), type: "item.completed", itemType: "assistant_text", text });
      };

      let saidStarted = false;
      const sayStarted = () => {
        if (saidStarted) return;
        saidStarted = true;
        emit({ ...base(threadId, turnId), type: "turn.started" });
      };

      const cancelGrace = () => {
        if (agentEndTimer) clearTimeout(agentEndTimer);
        agentEndTimer = null;
      };

      const settle = (ok: boolean, stopReason?: string | null): Promise<void> => {
        if (completion) return completion;
        const outcome = completionOutcome ??= {
          ok, stopReason: stopReason ?? (ok ? "end_turn" : "failed"),
          ...(runUsage.usage ? { usage: runUsage.usage } : {}),
          ...(runUsage.cost === undefined ? {} : { cost: runUsage.cost }),
        };
        settled = true;
        const { handedBack } = outcome.stopReason === "cancelled" && !replySent ? { handedBack: false } : steered.turnOver();
        cancelGrace();
        clearTimeout(abortTimer);
        for (const timer of askTimers) clearTimeout(timer);
        askTimers.clear();
        pending.clear();
        const kept = turn.onCall && ok && runEnded && !handedBack && session?.opened && pi.running() ? { pi, session, model: confirmedModel } : undefined;
        if (!kept) {
          try {
            child.stdin.end();
          } catch {}
        }
        completion = (async () => {
          if (kept) {
            pi.listener = undefined;
            resting.set(threadId, kept);
          } else await pi.end();
          rejectWaiters(new Error("pi turn ended"));
          active.delete(threadId);
          flushAssistantText();
          emit({
            ...base(threadId, turnId),
            type: "turn.completed",
            ...outcome,
          });
        })();
        void completion.catch((error: Error) => {
          completion = null;
          emit({ ...base(threadId, turnId), type: "runtime.error", message: error.message });
        });
        return completion;
      };

      const finishRun = () => {
        if (!runBegan) return;
        runEnded = true;
        const sr = endStopReason;
        if (sr === "error" || sr === "failed") {
          emit({
            ...base(threadId, turnId),
            type: "runtime.error",
            message: String(endErrorMessage ?? "pi turn failed").slice(0, 2_000),
            ...(nativeCompacted ? { nativeCompacted: true as const } : {}),
          });
          settle(false, "failed");
          return;
        }
        settle(true, sr === "cancelled" || sr === "aborted" ? "cancelled" : "end_turn");
      };

      const abort = () => {
        try {
          send({ type: "abort" });
        } catch {}
      };
      const end = () => {
        abort();
        return settle(true, "cancelled");
      };
      const stopReply = async () => {
        if (settled || abortWanted) return;
        abortWanted = true;
        if (replying) abort();
        abortTimer = setTimeout(() => void end(), PI_ABORT_CONFIRM_MS);
      };
      const stop = (reason?: "reply-sent") => {
        replySent = reason === "reply-sent" && (replySent || !abortWanted);
        return turn.onCall ? stopReply() : end();
      };

      // pi queues a steer into the running agent without aborting the step, answers success only after
      // session.steer() accepted it, and echoes each frame's id.
      const steerActiveTurn = async (text: string, unread?: () => void): Promise<SteerOutcome> => {
        if (settled || child.exitCode !== null || child.signalCode !== null) return "refused";
        return steered.deliver(text, unread && text.startsWith("/") ? answeredButNotHandedBack : unread, async () => {
          let ack: Promise<unknown>;
          try {
            const id = `steer:${++steerSeq}`;
            ack = awaitResponse("steer", 20_000, id);
            send({ type: "steer", id, message: text });
          } catch {
            return "refused";
          }
          try {
            await ack;
            return "steered";
          } catch (error) {
            return error instanceof PiRpcRefusalError ? "refused" : "indeterminate";
          }
        });
      };
      active.set(threadId, { stop, end, turnId, pending, steer: steerActiveTurn });

      const onEvent = (evt: PiEvent, step?: PiStepRequest) => {
        appendNative(threadId, { dir: "in", source: "pi.rpc", msg: evt });
        if (settled) return;
        switch (evt.type) {
          case "response": {
            const key = typeof evt.id === "string" && responseWaiters.has(evt.id) ? evt.id : evt.command;
            if (key && responseWaiters.has(key)) {
              const waiter = responseWaiters.get(key)!;
              responseWaiters.delete(key);
              clearTimeout(waiter.timer);
              if (evt.success) waiter.resolve(evt.data);
              else waiter.reject(new PiRpcRefusalError(`pi ${evt.command} failed`));
            }
            return;
          }
          case "message_update": {
            const e = evt.assistantMessageEvent;
            if (!e) return;
            if (e.type === "text_delta") steered.answered();
            if (e.type === "text_delta" && typeof e.delta === "string") {
              assistantText += e.delta;
              emit({ ...base(threadId, turnId), type: "content.delta", streamKind: "assistant_text", delta: e.delta });
            } else if (e.type === "thinking_delta" && typeof e.delta === "string") {
              emit({ ...base(threadId, turnId), type: "content.delta", streamKind: "reasoning_text", delta: e.delta });
            }
            return;
          }
          case "tool_execution_start": {
            steered.answered();
            flushAssistantText();
            emit({
              ...base(threadId, turnId),
              type: "item.started",
              itemType: "tool",
              itemId: evt.toolCallId,
              title: String(evt.toolName ?? "tool").slice(0, 80),
              summary: commandSummary(evt.args, evt.toolName),
              input: toolDetailPreview(evt.args),
            });
            return;
          }
          case "tool_execution_end": {
            emit({
              ...base(threadId, turnId),
              type: "item.completed",
              itemType: "tool",
              itemId: evt.toolCallId,
              ok: !evt.isError,
              output: toolDetailPreview(evt.result),
            });
            return;
          }
          case "extension_ui_request": {
            // pi floods setWidget/setStatus; only select/confirm/input wait for an answer.
            if (evt.method === "select" || evt.method === "confirm" || evt.method === "input") {
              flushAssistantText();
              const reqId = evt.id ?? newId();
              const isSelect = evt.method === "select";
              const isQuestion = isSelect || evt.method === "input";
              const selectOptions: string[] = isSelect && Array.isArray(evt.options)
                ? evt.options.filter((option): option is string => typeof option === "string") : [];
              const title = String(evt.title ?? (isQuestion ? "pi has a question" : "pi wants confirmation")).slice(0, isQuestion ? MAX_QUESTION_TEXT : 200);
              const summary = [title, evt.confirmDetail].filter(Boolean).join("\n");
              const question = isSelect
                ? (parseAskQuestions({
                    questions: [{ question: summary, options: selectOptions }],
                  }) ?? [])[0]
                : undefined;
              const choices = question?.options.length ? question.options.map((option) => option.label) : undefined;
              let timer: ReturnType<typeof setTimeout> | undefined;
              pending.set(reqId, (decision) => {
                if (timer) {
                  clearTimeout(timer);
                  askTimers.delete(timer);
                }
                const behavior = isQuestion || decision.behavior === "allow" ? decision.behavior : "deny";
                if (behavior === "deny") send({ type: "extension_ui_response", id: reqId, cancelled: true });
                else if (isQuestion) {
                  const value = question
                    ? questionAnswersByQuestion(decision.message ?? "", [question])[question.question] ?? decision.message ?? ""
                    : decision.message ?? "";
                  // pi expects the original option, not the capped display label; never guess between two.
                  const matched = selectOptions.filter(option => parseChoices([option], 1)?.[0] === value);
                  send(matched.length > 1
                    ? { type: "extension_ui_response", id: reqId, cancelled: true }
                    : { type: "extension_ui_response", id: reqId, value: matched[0] ?? value });
                }
                else send({ type: "extension_ui_response", id: reqId, confirmed: true });
                return behavior;
              });
              if (!isQuestion) {
                timer = setTimeout(() => {
                  if (timer) askTimers.delete(timer);
                  if (!pending.delete(reqId)) return;
                  send({ type: "extension_ui_response", id: reqId, cancelled: true });
                  emit({ ...base(threadId, turnId), requestId: reqId, type: "request.resolved", behavior: "deny", source: "timeout" });
                }, turn.approvalWaitMs ?? 15 * 60_000);
                askTimers.add(timer);
                timer.unref?.();
              }
              emit({
                ...base(threadId, turnId),
                requestId: reqId,
                type: "request.opened",
                requestType: isQuestion ? "question" : "permission",
                tool: String(evt.title ?? "pi"),
                summary,
                ...step,
                ...(choices ? { choices } : {}),
                ...(question ? { questions: [question] } : {}),
              });
            }
            return;
          }
          case "compaction_start":
          case "compaction_end":
          case "auto_compaction_start":
          case "auto_compaction_end": {
            cancelGrace();
            // pi compaction (manual or automatic) can absorb the turn that carried the standing prompt.
            if (sessionFile) {
              compactionObserved = true;
              deletePromptSplitReceipt("pi", JSON.stringify([threadId, sessionFile]));
            }
            if (piCompactionConfirmed(evt as PiCompactionFrame)) nativeCompacted = compactionEnded = true;
            for (const update of piCompactionUpdates(evt as PiCompactionFrame)) emit({ ...base(threadId, turnId), ...update });
            return;
          }
          case "message_end": {
            if (evt.message?.role === "user") {
              const { owedAnswer } = steered.read(userMessageText(evt.message.content));
              if (owedAnswer) emit({ ...base(threadId, turnId), type: "message.read" });
            }
            if (evt.message?.role !== "assistant") return;
            runUsage.add(evt.message.usage);
            const contextTokens = piPromptTokens(evt.message.usage);
            if (contextTokens) emit({ ...base(threadId, turnId), type: "thread.token-usage.updated", input: 0, output: 0, contextTokens });
            return;
          }
          case "turn_end":
          {
            if (!runBegan) return;
            cancelGrace();
            const sr = evt.message?.stopReason;
            runUsage.endTurn(evt.usage ?? evt.message?.usage);
            // toolUse: pi ran a tool and auto-continues; the next turn_end carries the outcome.
            if (sr === "toolUse" || sr === "tool_use" || sr === "tool_calls") return;
            endStopReason = sr;
            endErrorMessage = evt.message?.errorMessage;
            // pi can schedule maintenance (overflow-recovery compaction) after the final turn_end;
            // only agent_end proves the session is done rewriting itself.
            agentEndTimer = setTimeout(finishRun, PI_AGENT_END_GRACE_MS);
            agentEndTimer.unref?.();
            return;
          }
          case "turn_start":
          case "agent_start": {
            if (evt.type === "agent_start" && prompted) {
              runBegan = replying = true;
              sayStarted();
              if (abortWanted) abort();
            }
            cancelGrace();
            return;
          }
          case "agent_end": {
            // Non-terminal agent_end: upstream pi sets willRetry: true before an automatic retry; the omp
            // fork sets isTerminal: false while maintenance or async delivery is scheduled.
            cancelGrace();
            if (evt.isTerminal === false || evt.willRetry === true) return;
            finishRun();
            return;
          }
          case "agent_settled": {
            // upstream pi's explicit fully-settled guarantee: no retry or queued continuation remains.
            cancelGrace();
            finishRun();
            return;
          }
          default:
            return;
        }
      };

      const chunks = new PiRpcChunks();
      const commandCwd = permissionLaunchCwd(turn.cwd ?? process.cwd());
      const failTurn = (message: string, setup?: boolean) => { rejectWaiters(new Error(message)); emit({ ...base(threadId, turnId), type: "runtime.error", message, setup }); return settle(false); };
      pi.listener = {
        line(line) {
          const frame = decodePiFrame(line, chunks);
          if (!frame) return;
          try {
            const { message, ...confirm } = frame;
            onEvent((frame.method === "confirm" ? { ...confirm, confirmDetail: toolDetailPreview(message) } : frame) as unknown as PiEvent, piStepRequest(frame, commandCwd));
          } catch {}
        },
        unwritable: () => rejectWaiters(new Error("pi stdin closed")),
        failed(error) { const fail = describeSpawnFailure(error, config.cli, turn.cwd); failTurn(fail.message, fail.setup); },
        closed(report) { if (!settled) failTurn(report); else if (!completion) void settle(false); },
      };

      if (!turn.onCall) sayStarted();

      session = reused ? { ...reused.session, textToSend: turn.text, rebuilt: false } : await reopenOrRebuildPiSession({
        send,
        awaitResponse,
        sayIfSlow: (answer) => {
          const slow = setTimeout(() => emit({ ...base(threadId, turnId), type: "runtime.notice", message: PI_SESSION_SLOW }), PI_SESSION_SLOW_MS);
          return answer.finally(() => clearTimeout(slow));
        },
      }, turn);
      sessionFile = session.file; if (turn.onCall && !session.opened && !settled) await failTurn("Pi opened no session for the call.");
      if (settled) return { turnId };

      const chosen = typeof turn.model === "string" ? splitPiModel(turn.model) : null;
      const mustRunOnNamed = typeof turn.model === "string" && (turn.onCall || threadId.startsWith(HIDDEN_TURN_PREFIX));
      if (!reused && (chosen || mustRunOnNamed)) {
        try {
          if (!chosen) throw new Error(`Pi cannot select the model ${turn.model}`);
          const modelPromise = awaitResponse("set_model");
          send({ type: "set_model", provider: chosen.provider, modelId: chosen.modelId });
          confirmedModel = piModelId(await modelPromise);
          if (!confirmedModel) throw new Error("Pi did not confirm the selected model");
          if (mustRunOnNamed && confirmedModel !== `${chosen.provider}/${chosen.modelId}`) throw new Error(`Pi selected ${confirmedModel}, not ${turn.model}`);
        } catch (error) {
          if (!settled) await failTurn(String((error as Error).message));
          return { turnId };
        }
      }
      if (!reused && !chosen) {
        try {
          const statePromise = awaitResponse("get_state");
          send({ type: "get_state" });
          const state = await statePromise as { model?: unknown } | undefined;
          confirmedModel = piModelId(state?.model);
        } catch {}
      }
      if (settled) return { turnId };
      if (session.opened) emit({ ...base(threadId, turnId), type: "session.started", sessionId: session.file, model: confirmedModel, ...(session.rebuilt ? { rebuilt: true } : {}) });
      if (session.rebuilt) emit({ ...base(threadId, turnId), type: "runtime.notice", message: rebuiltSessionNotice() });

      // After the model: the supported level set is model-dependent.
      if (!reused && turn.effort) {
        try {
          const levelPromise = awaitResponse("set_thinking_level");
          send({ type: "set_thinking_level", level: piThinkingLevel(turn.effort) });
          await levelPromise;
        } catch {}
      }
      if (settled) return { turnId };

      if (!reused && scopeReadyPath) {
        let ready = false;
        try {
          const receipt = JSON.parse(readFileSync(scopeReadyPath, "utf8")) as { ok?: unknown; toolScope?: unknown };
          ready = receipt.ok === true && JSON.stringify(receipt.toolScope) === JSON.stringify(toolScope);
        } catch { /* Missing or malformed readiness is never a grant. */ }
        if (!ready) {
          const message = "Pi tool selection enforcement is unavailable. Update Pi and check the Tako extension before retrying.";
          emit({ ...base(threadId, turnId), type: "runtime.error", message });
          settle(false);
          throw new Error(message);
        }
      }

      if (turn.compact) {
        try {
          if (typeof turn.resumeCursor !== "string" || !session.opened) throw new Error("this conversation has no Pi session to compact yet");
          const result = await compactPiSession({ send, awaitResponse }, turn.compact.focus);
          if (!compactionEnded) for (const update of piCompactionUpdates({ type: "compaction_end", result })) emit({ ...base(threadId, turnId), ...update });
          await settle(true);
        } catch (err) {
          if (!settled) await failTurn(String((err as Error)?.message ?? err).slice(0, 2_000));
        }
        return { turnId };
      }

      const halves = promptHalves(turn);
      let message: string;
      let pendingReceipt: { key: string; receipt: PromptSplitReceipt } | null = null;
      if (halves.stable !== null && session.file) {
        const receiptKey = JSON.stringify([threadId, session.file]);
        const composed = splitSessionPrompt(
          halves.stable,
          halves.volatile,
          readPromptSplitReceipt("pi", receiptKey),
          turn.system,
          session.textToSend,
          Boolean(turn.mentionTurn),
          PI_PROMPT_RE_ANCHOR_TURNS,
        );
        message = composed.text;
        pendingReceipt = { key: receiptKey, receipt: composed.receipt };
      } else {
        message = turn.system && !reused && !turn.onCall ? `${turn.system}\n\n${session.textToSend}` : session.textToSend;
      }
      try {
        if (reused) await piIsIdle({ send, awaitResponse });
        if (settled) return { turnId };
          // pi answers the prompt only after preflight accepts it, and rejects it while a compaction runs.
        const accepted = awaitResponse("prompt", 120_000);
        prompted = true;
        send({ type: "prompt", message, ...(images.length ? { images } : {}) });
        void accepted.then(
          () => {
            if (!settled) sayStarted();
            if (!pendingReceipt || compactionObserved) return;
            try {
              writePromptSplitReceipt("pi", pendingReceipt.key, pendingReceipt.receipt);
            } catch {}
          },
          (err: Error) => {
            if (!settled) failTurn(String(err?.message ?? err).slice(0, 2_000));
          },
        );
      } catch (err) {
        failTurn(String((err as Error)?.message ?? err).slice(0, 2_000));
      }

      return { turnId };
    };

    const snapshot = async (): Promise<ProviderSnapshot> => {
      const version = await new Promise<string | null>((resolve) => {
        const child = spawnCli(config.cli, ["--version"], {
          stdio: ["ignore", "pipe", "pipe"],
          env: piEnvironment({ ...process.env, ...input.environment }),
        });
        let out = "";
        child.stdout?.setEncoding("utf8");
        child.stdout?.on("data", (c: string) => (out += c));
        const timer = setTimeout(() => {
          try {
            killCliTree(child);
          } catch {}
          resolve(null);
        }, 8000);
        timer.unref?.();
        child.on("error", () => {
          clearTimeout(timer);
          resolve(null);
        });
        child.on("close", () => {
          clearTimeout(timer);
          resolve(out.trim() || null);
        });
      });
      if (!version) return { state: "unavailable", reason: `\`${config.cli}\` CLI not found` };
      // pi manages its own credentials; there is no sign-in to probe.
      return { state: "available", version, authenticated: true };
    };

    const hiddenRunner: HiddenTurnRunner = { send: sendTurn, stop: async (threadId) => { await active.get(threadId)?.stop(); } };
    return {
      instanceId,
      driverKind: DRIVER_KIND,
      displayName: input.displayName,
      enabled: input.enabled,
      get models() {
        return models;
      },
      refreshModels,
      ...(startupModelRefresh ? { startupModelRefresh } : {}),
      snapshot,
      generateMemoryText: (prompt, options = {}) => hidden.text(prompt, options, hiddenRunner),
      reviewPermission: (review, options) => hidden.text(reviewAsOnePrompt(review), options, hiddenRunner),
      adapter: {
        provider: DRIVER_KIND,
        capabilities: {
          sessionModelSwitch: "in-session",
          nativeCompact: true,
          // pi core has no MCP client of its own.
          agentsMcp: true,
          computerMcp: true,
          appsMcp: true,
          customMcp: true,
          browserMcp: true,
          emailMcp: true,
          localComputerMcp: true,
          images: true,
          nativeImageInput: true,
          // pi rejects an unsupported level and the turn keeps the engine default.
          effortLevels: EFFORT_LEVELS,
          queueing: true, askTool: { kind: "native", name: "ask_user" },
        },
        sendTurn,
        interruptTurn: async (threadId, _turnId, reason) => { await active.get(threadId)?.stop(reason); },
        respondToRequest: async (threadId, requestId, decision) => {
          const entry = active.get(threadId);
          const answer = entry?.pending.get(requestId);
          if (!entry || !answer) return "unavailable";
          entry.pending.delete(requestId);
          if (decision.byTako && decision.message) void entry.steer?.(refusalNote(decision.message));
          const behavior = answer({ behavior: decision.behavior, message: decision.message });
          emit({
            ...base(threadId, entry.turnId),
            requestId,
            type: "request.resolved",
            behavior,
            source: "user",
          });
          return behavior === "allow" ? "allowed-once" : behavior === "answer" ? "answered" : "rejected";
        },
        steer: async (threadId, text, _images, _aside, unread) => {
          const entry = active.get(threadId);
          return entry?.steer ? await entry.steer(text, unread) : "refused";
        },
        hasSession: (threadId) => active.has(threadId),
        stopAll,
        onEvent: (listener) => {
          listeners.add(listener);
          return () => listeners.delete(listener);
        },
      },
      dispose: async () => {
        try {
          await stopAll();
        } finally {
          listeners.clear();
        }
      },
    };
  },
};
