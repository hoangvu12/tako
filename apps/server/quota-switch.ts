// Security invariants: only an "answer" may name an engine (a decline, or typed words matching no option, is "Not now"),
// so a bot's own shell with decline-only service trust can never switch the engine or resend the person's message.
// A request the job runtime still holds is never sent again: the runtime reruns its root itself.
import { failedTurnCause } from "../../packages/shared/failed-turn.ts";
import { failedReplyReason } from "./failed-reply-reason.ts";
import { randomUUID } from "node:crypto";

import type { LimitMode, LineVia, QuotaSwitchCardData } from "../../packages/shared/wire.ts";
import { recoveryCapabilityError } from "./automatic-recovery.ts";
import type { EngineAccess, ModelCatalog, ModelSelection, ProviderAdapter, ProviderSnapshot } from "./contracts.ts";
import type { Coordinator } from "./coordinator.ts";
import { readyToRun, selectDefaultModelSelection, type SelectableInstance } from "./default-model-selection.ts";
import { limitResetFromWords } from "./drivers/engine-errors.ts";
import { providerFailure } from "./drivers/provider-failover.ts";
import { classifyError } from "./drivers/retry.ts";
import { PROBE_TIMEOUT_MS } from "./engine-install.ts";
import { lineViaFields } from "./live-call-record.ts";
import type { WorkOrigin } from "./peer-provenance.ts";
import type { BotRecord, Message, Store, TaskRecord } from "./store.ts";
import type { TurnStops } from "./turn-outcome.ts";
import { signedOutStop, type LimitTakeover, type TakeoverScope } from "./host/limit-takeover.ts";
import { aiProductName } from "./limit-resets.ts";
import { failoverLine, pickerName } from "./limit-failover.ts";
import { appLine, type AppLine } from "./host/app-line.ts";
import { resumeNote } from "./host/limit-hold.ts";
import { toolReplayLine } from "./context-rebuild.ts";
import { TAKEOVER_CAUSE } from "./limit-resume.ts";
import { serverLine } from "./server-lines.ts";

export interface QuotaSwitchEngine {
  instanceId: string;
  driverKind: string;
  displayName?: string;
  enabled?: boolean;
  models: ModelCatalog;
  adapter: { capabilities: ProviderAdapter["capabilities"] };
  snapshot: () => Promise<ProviderSnapshot>;
}

export interface QuotaRequest {
  generations: ReadonlySet<string>;
  messageId?: string;
  turnId: string | null;
  stopped?: boolean;
  origin?: WorkOrigin;
}

export type SettledTurn = Parameters<TurnStops["failureCause"]>[0];

export interface QuotaSwitchDeps {
  store: Store;
  coordinator: Pick<Coordinator, "active" | "node">;
  registry: { instances(): QuotaSwitchEngine[]; firstReads?(): Promise<void> | null };
  turnStops: Pick<TurnStops, "failureCause"> & Partial<Pick<TurnStops, "read">>;
  takeover?: Pick<LimitTakeover, "backups" | "tell" | "moved"> & Partial<Pick<LimitTakeover, "holdProvider" | "freeSelection">>;
  limitMode?: (botId: string) => LimitMode;
  hold?: (input: { botId: string; threadId: string; from: ModelSelection; resetsAt?: number; request?: string }) => boolean;
  language?: (threadId: string) => string | undefined;
  access?: (instanceId: string) => EngineAccess | undefined;
  gate: (thread: BotRecord, selection: ModelSelection) => { ok: true; selection: ModelSelection } | { ok: false; error: string };
  reset?: (from: ModelSelection, to: ModelSelection) => Partial<TaskRecord> | undefined;
  busy: (botId: string, threadId: string) => boolean;
  request: (threadId: string) => QuotaRequest | undefined;
  /** A line spoken on a Live call is resent as spoken, so its words stay out of the log. */
  resend: (botId: string, threadId: string, message: Message, replyTo: Message | undefined, spoken: { via?: LineVia; callId?: string }) => Promise<unknown>;
  carryOn?: (botId: string, threadId: string, note: string, request: string | undefined) => Promise<unknown>;
  enabled?: () => boolean;
  after?: (ms: number, run: () => void) => { cancel(): void };
}

export interface QuotaSwitch {
  turnFailed(bot: BotRecord, event: SettledTurn, internal: boolean): Promise<Message | null>;
  turnSucceeded(bot: BotRecord, threadId: string): void;
  answer(threadId: string, requestId: string, behavior: "allow" | "deny" | "answer", message: unknown): Promise<QuotaAnswer> | null;
}

export type QuotaAnswer = "answered" | "rejected" | "unavailable";

export const NOT_NOW = "Not now";

const FAILURE_SCAN = 40;
const RESETS: ReadonlySet<TakeoverScope> = new Set<TakeoverScope>(["engine", "model"]);
const LIMITS: ReadonlySet<TakeoverScope> = new Set<TakeoverScope>(["engine", "model", "credits"]);

const ENDED: ReadonlySet<string> = new Set(["completed", "failed", "cancelled"]);

export function turnFailureRow(messages: readonly Message[], afterId: string | undefined): Message | undefined {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const message = messages[i]!;
    if (message.id === afterId || message.role === "user" || message.kind === "text") return undefined;
    const tool = message.kind === "activity" ? message.tool : undefined;
    if (tool && !tool.ok && !tool.partial && failedTurnCause(tool.name) !== null) return tool.resolvedAt ? undefined : message;
  }
  return undefined;
}

export function quotaSwitchEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.TAKO_QUOTA_SWITCH?.trim() !== "0";
}

const nameOf = (engine: QuotaSwitchEngine): string => engine.displayName || engine.driverKind;

const STEPS_SHOWN = 30;

function stepsRan(store: Store, threadId: string, messageId: string | undefined): string {
  const path = store.activePath(threadId);
  const from = messageId ? path.findIndex((message) => message.id === messageId) : -1;
  if (from < 0) return "";
  const lines = path.slice(from + 1).flatMap((message) => message.kind === "activity" && message.tool?.itemId ? [toolReplayLine(message.tool)] : []).slice(-STEPS_SHOWN);
  return lines.length ? `\nThe steps it ran before it was cut off:\n${lines.join("\n")}` : "";
}

/** A line a bot delivered (peerAsk) is never resent in the person's name. */
function resendable(store: Store, threadId: string, messageId: string | undefined): Message | undefined {
  if (!messageId) return undefined;
  const message = store.activePath(threadId).find((candidate) => candidate.id === messageId);
  return message?.role === "user" && message.kind === "text" && message.text && !message.peerAsk ? message : undefined;
}

export function createQuotaSwitch(deps: QuotaSwitchDeps): QuotaSwitch {
  const { store, coordinator } = deps;
  const enabled = deps.enabled ?? (() => quotaSwitchEnabled());
  const after = deps.after ?? ((ms: number, run: () => void) => {
    const timer = setTimeout(run, ms);
    timer.unref?.();
    return { cancel: () => clearTimeout(timer) };
  });
  const limited = new Set<string>();
  const building = new Set<{ threadId: string; stale: boolean }>();
  const answering = new Map<string, Promise<QuotaAnswer>>();
  const rerun = new Map<string, Set<string>>();
  const aiKey = (selection: ModelSelection) => `${selection.instanceId}\n${selection.model}`;
  const retried = new Set<string>();

  const notice = (threadId: string, { english, event }: AppLine, ok = true): void => {
    store.appendMessage(threadId, { role: "bot", kind: "activity", tool: { name: `notice: ${english}`, ok }, event });
  };
  const carriedOn = (threadId: string, { english, event }: AppLine): void => {
    store.appendMessage(threadId, { role: "bot", kind: "activity", tool: { name: `recovery: ${english}`, ok: true }, event });
  };
  const cannotContinue = (threadId: string, why: string) => notice(threadId, appLine({ kind: "ai", state: "cannot-continue" }, why), false);
  const failedOver = (threadId: string, from: string, to: string, resetsAt: number | undefined): AppLine =>
    appLine({ kind: "ai", state: "switched", name: to, ...(resetsAt ? { until: resetsAt } : {}) }, failoverLine(from, to, resetsAt), failoverLine(from, to, resetsAt, deps.language?.(threadId)));

  const openCard = (threadId: string): Message | undefined => store.messagesFor(threadId)
    .find((message) => message.card?.quotaSwitch && !message.card.answered && !message.card.dismissed);

  /** Null on a probe timeout: a hung CLI must hold neither a card nor the request that answers one. */
  const described = async (engine: QuotaSwitchEngine): Promise<SelectableInstance | null> => {
    const snapshot = await new Promise<ProviderSnapshot | null>((resolve) => {
      const wait = after(PROBE_TIMEOUT_MS, () => resolve(null));
      new Promise<ProviderSnapshot>((read) => read(engine.snapshot())).catch((): ProviderSnapshot => ({ state: "unavailable" }))
        .then((read) => { wait.cancel(); resolve(read); });
    });
    if (!snapshot) return null;
    const access = deps.access?.(engine.instanceId);
    return {
      instanceId: engine.instanceId, driverKind: engine.driverKind, snapshot, models: engine.models, enabled: engine.enabled !== false,
      capabilities: { effortLevels: engine.adapter.capabilities.effortLevels, modelVariants: engine.adapter.capabilities.modelVariants === true },
      ...(access ? { access } : {}),
    };
  };

  const takeover = async (engine: QuotaSwitchEngine, current: QuotaSwitchEngine | undefined): Promise<ModelSelection | "timed-out" | null> => {
    if (!current || limited.has(engine.instanceId)) return null;
    if (recoveryCapabilityError(
      { driverKind: current.driverKind, capabilities: current.adapter.capabilities },
      { driverKind: engine.driverKind, capabilities: engine.adapter.capabilities },
    )) return null;
    const instance = await described(engine);
    if (!instance) return "timed-out";
    if (!readyToRun(instance)) return null;
    const selection = selectDefaultModelSelection([instance]);
    return selection.instanceId && selection.model ? selection : null;
  };

  const newestRootOf = (threadId: string, request: QuotaRequest): string | undefined => [...request.generations]
    .flatMap((id) => coordinator.node(id) ?? [])
    .filter((node) => !node.job && node.threadId === threadId)
    .sort((a, b) => a.createdAt - b.createdAt).at(-1)?.id;

  const carryOnWith = async (botId: string, threadId: string, limited: QuotaSwitchEngine, name: string, line: AppLine, asked: string | undefined, messageId: string | undefined): Promise<void> => {
    carriedOn(threadId, line);
    try {
      await deps.carryOn!(botId, threadId, resumeNote({ engineName: aiProductName(limited, limited.instanceId), ...(asked ? { request: asked } : {}) }, null, TAKEOVER_CAUSE) + stepsRan(store, threadId, messageId), asked);
    } catch (error) {
      if (store.taskByThread(botId, threadId)) cannotContinue(threadId, `could not continue on ${name}: ${(error instanceof Error ? error.message : String(error)).slice(0, 200)}`);
    }
  };

  const continueOn = async (botId: string, threadId: string, selection: ModelSelection, request: QuotaRequest, build: { stale: boolean }, resetsAt?: number,
    scope: TakeoverScope = "engine", acted = false): Promise<boolean> => {
    const engines = deps.registry.instances();
    const engine = engines.find((candidate) => candidate.instanceId === selection.instanceId);
    const before = store.projectBotForTask(botId, threadId);
    const current = before && engines.find((candidate) => candidate.instanceId === before.modelSelection.instanceId);
    if (!engine || !before || !current) return false;
    const ready = engine.instanceId === current.instanceId ? selection : await takeover(engine, current);
    const bot = store.projectBotForTask(botId, threadId);
    if (!ready || ready === "timed-out" || !bot || build.stale || !store.taskByThread(botId, threadId)) return false;
    const checked = deps.gate(bot, selection);
    if (!checked.ok) return false;
    try {
      store.switchTaskModel(botId, threadId, checked.selection, false, deps.reset?.(bot.modelSelection, checked.selection));
    } catch {
      return false;
    }
    deps.takeover?.moved(botId, threadId, before.modelSelection, checked.selection, resetsAt, scope);
    const name = engine.instanceId === current.instanceId ? pickerName(engine.models, checked.selection.model) : nameOf(engine);
    const limitedName = scope === "model" || scope === "credits" ? pickerName(current.models, before.modelSelection.model) : nameOf(current);
    const why = scope === "signed-out" ? `while ${nameOf(current)} is signed out` : `because ${nameOf(current)} did not answer`;
    const switched = (text: string) => appLine({ kind: "ai", state: "switched", name }, text);
    const line = LIMITS.has(scope) ? failedOver(threadId, limitedName, name, resetsAt) : switched(`continuing on ${name} ${why}`);
    const held = heldBy(botId, threadId, newestRootOf(threadId, request));
    const original = held ? undefined : resendable(store, threadId, request.messageId);
    if (!held && acted && LIMITS.has(scope) && deps.carryOn) {
      await carryOnWith(botId, threadId, current, name, line, request.origin?.kind === "user" ? request.origin.request : original?.text, request.messageId);
    } else if (held === "card") notice(threadId, switched(`switched to ${name}. Your request waits on a card above and continues on ${name} once you act on it.`));
    else if (held === "runtime") notice(threadId, switched(`switched to ${name}. Your request is still under way here and continues on ${name}.`));
    else if (held === "busy") notice(threadId, switched(`switched to ${name}. This conversation is working, so your message was not sent again.`));
    else if (held === "question") {
      cannotContinue(threadId, `switched to ${name}. A teammate's question is waiting for your answer in this conversation, so your message was not sent again. Answer it, then send your message again.`);
    } else if (!original) {
      cannotContinue(threadId, `switched to ${name}, but your message could not be found to send again. Send it again.`);
    } else {
      if (scope === "provider") console.log(`quota switch: ${threadId}: ${line.english}`);
      else carriedOn(threadId, line);
      try {
        await deps.resend(botId, threadId, original, original.replyToId ? store.messagesFor(threadId).find((message) => message.id === original.replyToId) : undefined, lineViaFields(original.via, original.callId));
      } catch (error) {
        if (store.taskByThread(botId, threadId)) cannotContinue(threadId, `could not continue on ${name}: ${(error instanceof Error ? error.message : String(error)).slice(0, 200)}`);
      }
    }
    return true;
  };

  const retriedCrash = async (bot: BotRecord, threadId: string, internal: boolean, request: QuotaRequest | undefined,
    stop: { acted?: boolean; flags?: { limit?: string; limitResetsAt?: number } } | undefined, cause: string | undefined, stopReason: string | null | undefined): Promise<boolean> => {
    if (!enabled() || internal || !stop || stop.acted || !request?.messageId || request.stopped || request.origin?.kind !== "user") return false;
    const reason = failedReplyReason(cause ?? "", stop.flags ?? {});
    const quietly = reason === "cli_exit" || (reason === undefined && (!cause || providerFailure(cause, stopReason)));
    if (!quietly || retried.has(request.messageId) || rerun.has(request.messageId)) return false;
    if (heldBy(bot.id, threadId, newestRootOf(threadId, request)) || openCard(threadId)) return false;
    const original = resendable(store, threadId, request.messageId);
    if (!original) return false;
    retried.add(request.messageId);
    if (retried.size > 500) retried.delete(retried.values().next().value!);
    const failure = turnFailureRow(store.messagesTail(threadId, FAILURE_SCAN).messages, request.messageId);
    if (failure) store.patchMessage(threadId, failure.id, { tool: { ...failure.tool!, resolvedAt: Date.now() } });
    try {
      await deps.resend(bot.id, threadId, original, original.replyToId ? store.messagesFor(threadId).find((message) => message.id === original.replyToId) : undefined, lineViaFields(original.via, original.callId));
      return true;
    } catch {
      if (failure) store.patchMessage(threadId, failure.id, { tool: failure.tool! });
      return false;
    }
  };

  const turnFailed = async (bot: BotRecord, event: SettledTurn, internal: boolean): Promise<Message | null> => {
    const { threadId } = event;
    try {
      const request = deps.request(threadId);
      const stop = deps.turnStops.read?.(threadId, event.turnId);
      const flags = stop?.flags;
      const cause = deps.turnStops.failureCause(event);
      if (await retriedCrash(bot, threadId, internal, request, stop, cause, event.stopReason)) return null;
      const scope: TakeoverScope | undefined = signedOutStop(event.stopReason, cause) ? "signed-out"
        : flags?.limit ?? (event.stopReason !== "tool_error" && classifyError({ text: cause ?? "" }).reason === "quota" ? "engine"
        : stop && !stop.acted && providerFailure(cause, event.stopReason) ? "provider" : undefined);
      if (!scope) return null;
      const thread = store.projectBotForTask(bot.id, threadId) ?? bot;
      const from = thread.modelSelection;
      const failedOn = scope === "provider" && request?.messageId ? rerun.get(request.messageId) : undefined;
      if (failedOn) failedOn.add(aiKey(from));
      if (scope === "engine") limited.add(from.instanceId);
      if (scope === "provider") deps.takeover?.holdProvider?.(from);
      const usableBackups = () => (enabled() ? deps.takeover?.backups(bot.id, from, scope, threadId) ?? [] : [])
        .filter((backup) => !failedOn?.has(aiKey(backup)));
      let backups = usableBackups();
      const firstReads = backups.length ? null : deps.registry.firstReads?.();
      if (firstReads) {
        await firstReads;
        backups = usableBackups();
      }
      if (failedOn && !backups.length) return null;
      const resetsAt = scope === "signed-out" ? undefined : scope === "provider" ? undefined : flags?.limitResetsAt ?? (RESETS.has(scope) ? limitResetFromWords(cause ?? "") : undefined);
      const told = scope === "signed-out" ? deps.takeover?.tell(thread, from, { scope }) : undefined;
      if (told) store.appendMessage(threadId, { role: "bot", kind: "activity", tool: { name: `notice: ${told}`, ok: true, setup: true } });
      const tell = (backup?: ModelSelection) => {
        if (scope !== "signed-out") deps.takeover?.tell(thread, from, { ...(resetsAt ? { resetsAt } : {}), scope, ...(backup ? { backup } : {}) });
      };
      // Only the person's own request: never a routine's, a webhook's, a relayed or a guest's.
      const own = !internal && request && !request.stopped && request.origin?.kind === "user"
        && (!request.turnId || !event.turnId || request.turnId === event.turnId);
      const relayed = request?.messageId && store.messagesFor(threadId).find((message) => message.id === request.messageId)?.peerAsk;
      if (!own || !request || relayed || openCard(threadId)) {
        tell(backups[0]);
        return null;
      }
      if (enabled()) {
        const build = { threadId, stale: false };
        building.add(build);
        const failure = backups.length ? turnFailureRow(store.messagesTail(threadId, FAILURE_SCAN).messages, request.messageId) : undefined;
        if (failure) store.patchMessage(threadId, failure.id, { tool: { ...failure.tool!, resolvedAt: Date.now() } });
        let carried = false;
        try {
          if (scope === "provider" && request.messageId && !failedOn) {
            rerun.set(request.messageId, new Set([aiKey(from)]));
            if (rerun.size > 500) rerun.delete(rerun.keys().next().value!);
          }
          for (const selection of backups) {
            if (await continueOn(bot.id, threadId, selection, request, build, resetsAt, scope, stop?.acted === true)) {
              carried = true;
              tell(selection);
              return null;
            }
          }
        } finally {
          building.delete(build);
          if (failure && !carried) store.patchMessage(threadId, failure.id, { tool: failure.tool! });
        }
      }
      if (RESETS.has(scope) && store.taskByThread(bot.id, threadId)) {
        const quoted = request.origin?.kind === "user" ? request.origin.request : undefined;
        const free = enabled() && (deps.limitMode?.(bot.id) ?? "wait") === "ask" ? deps.takeover?.freeSelection?.(from, scope) : null;
        if (free && askFirst(threadId, from, free, request, resetsAt)) {
          tell();
          return null;
        }
        if (deps.hold?.({ botId: bot.id, threadId, from, ...(resetsAt ? { resetsAt } : {}), ...(quoted ? { request: quoted } : {}) })) {
          tell();
          return null;
        }
      }
      tell();
      return null;
    } catch (error) {
      console.warn(`quota switch: could not continue ${threadId}: ${error instanceof Error ? error.message : String(error)}`);
      return null;
    }
  };

  const askFirst = (threadId: string, from: ModelSelection, free: ModelSelection, request: QuotaRequest, resetsAt?: number): boolean => {
    const engines = deps.registry.instances();
    const limited = engines.find((engine) => engine.instanceId === from.instanceId);
    const backup = engines.find((engine) => engine.instanceId === free.instanceId);
    if (!limited || !backup) return false;
    const language = deps.language?.(threadId);
    const rootId = newestRootOf(threadId, request);
    const limitedName = aiProductName(limited, limited.instanceId), backupName = aiProductName(backup, backup.instanceId);
    store.appendMessage(threadId, { role: "bot", kind: "options", card: {
      title: serverLine(language, "server.limitHold.askTitle", { engine: limitedName }),
      subtitle: serverLine(language, "server.limitHold.askSubtitle", { engine: limitedName, backup: backupName }),
      options: [backupName, serverLine(language, "server.limitHold.askWait")],
      fixedOptions: true,
      requestId: randomUUID(),
      quotaSwitch: { engines: [{ instanceId: backup.instanceId, name: backupName }], ...(request.messageId ? { messageId: request.messageId } : {}),
        ...(rootId ? { rootId } : {}), wait: resetsAt ? { resetsAt } : {} },
    } });
    return true;
  };

  const turnSucceeded = (bot: BotRecord, threadId: string): void => {
    limited.delete(bot.modelSelection.instanceId);
    for (const build of building) if (build.threadId === threadId) build.stale = true;
    try {
      const open = openCard(threadId);
      if (open?.card) store.patchMessage(threadId, open.id, { card: { ...open.card, answered: "unavailable", dismissed: true } });
    } catch (error) {
      console.warn(`quota switch: stale card left open in ${threadId}: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const heldBy = (botId: string, threadId: string, rootId: string | undefined): "card" | "runtime" | "busy" | "question" | null => {
    const root = rootId ? coordinator.node(rootId) : undefined;
    if (root && !ENDED.has(root.status)) return root.cards?.length ? "card" : "runtime";
    if (deps.busy(botId, threadId)) return "busy";
    const asked = coordinator.active().some((node) => node.job && node.threadId === threadId
      && node.status === "waiting" && node.question !== undefined && !node.cards?.length);
    return asked ? "question" : null;
  };

  const decide = async (botId: string, threadId: string, cardId: string, chosen: QuotaSwitchCardData["engines"][number]): Promise<boolean> => {
    const offer = () => {
      const card = store.messagesFor(threadId).find((message) => message.id === cardId)?.card;
      return card?.quotaSwitch && !card.answered && !card.dismissed ? card : undefined;
    };
    const refuse = (why: string, left: (card: NonNullable<Message["card"]>) => Partial<NonNullable<Message["card"]>> = () => ({})): false => {
      const card = offer();
      if (!card) return false;
      cannotContinue(threadId, why);
      store.patchMessage(threadId, cardId, { card: { ...card, ...left(card) } });
      return false;
    };
    const closed = () => ({ answered: "unavailable", dismissed: true });
    if (!enabled()) return refuse("continuing with another AI is switched off: nothing switched.", closed);
    const engines = deps.registry.instances();
    const engine = engines.find((candidate) => candidate.instanceId === chosen.instanceId);
    if (!engine) {
      const rest = (offer()?.quotaSwitch!.engines ?? []).filter((other) => other.instanceId !== chosen.instanceId);
      if (!rest.length) return refuse(`${chosen.name} is no longer configured, and the card offered no other AI: nothing switched.`, closed);
      return refuse(`${chosen.name} is no longer configured: nothing switched.`,
        (card) => ({ options: [...rest.map((other) => other.name), NOT_NOW], quotaSwitch: { ...card.quotaSwitch!, engines: rest } }));
    }
    const before = store.projectBotForTask(botId, threadId);
    if (!before) return false;
    const current = engines.find((candidate) => candidate.instanceId === before.modelSelection.instanceId);
    if (!current) return refuse("this conversation's own AI is no longer configured here, so no other AI can be checked against it: nothing switched. Choose a model for this conversation instead.", closed);
    const selection = await takeover(engine, current);
    const card = offer();
    const bot = store.projectBotForTask(botId, threadId);
    if (!card || !bot) return false;
    if (selection === "timed-out") return refuse(`${chosen.name} did not answer in time: nothing switched. Try again in a moment.`);
    if (!selection) return refuse(`${chosen.name} is no longer available: nothing switched.`);
    const already = bot.modelSelection.instanceId === selection.instanceId;
    if (!already) {
      const checked = deps.gate(bot, selection);
      if (!checked.ok) return refuse(`could not switch to ${chosen.name}: ${checked.error}`);
      try {
        store.switchTaskModel(botId, threadId, checked.selection, false, deps.reset?.(bot.modelSelection, checked.selection));
      } catch {
        return refuse(`could not switch to ${chosen.name}: the model switch could not be saved.`);
      }
      deps.takeover?.moved(botId, threadId, bot.modelSelection, checked.selection, card.quotaSwitch!.wait?.resetsAt);
    }
    store.patchMessage(threadId, cardId, { card: { ...card, answered: "answer", answeredText: chosen.name } });
    const now = `${already ? "already on" : "switched to"} ${chosen.name}`;
    const switched = (text: string) => appLine({ kind: "ai", state: "switched", name: chosen.name }, text);
    const held = heldBy(botId, threadId, card.quotaSwitch!.rootId);
    const original = held ? undefined : resendable(store, threadId, card.quotaSwitch!.messageId);
    if (held === "card") notice(threadId, switched(`${now}. Your request waits on a card above and continues on ${chosen.name} once you act on it.`));
    else if (held === "runtime") notice(threadId, switched(`${now}. Your request is still under way here and continues on ${chosen.name}.`));
    else if (held === "busy") notice(threadId, switched(`${now}. This conversation is working, so your message was not sent again.`));
    else if (held === "question") {
      cannotContinue(threadId, `${now}. A teammate's question is waiting for your answer in this conversation, so your message was not sent again: answer it, then send your message again.`);
    } else if (card.quotaSwitch!.wait && deps.carryOn) {
      const origin = deps.request(threadId)?.origin;
      await carryOnWith(botId, threadId, current, chosen.name, failedOver(threadId, nameOf(current), chosen.name, card.quotaSwitch!.wait.resetsAt), original?.text ?? (origin?.kind === "user" ? origin.request : undefined), card.quotaSwitch!.messageId);
    } else if (!original) {
      cannotContinue(threadId, `${now}, but the message that hit quota could not be found to resend: send it again.`);
    } else {
      notice(threadId, switched(`continuing on ${chosen.name} after hitting quota`));
      try {
        await deps.resend(botId, threadId, original, original.replyToId ? store.messagesFor(threadId).find((message) => message.id === original.replyToId) : undefined, lineViaFields(original.via, original.callId));
      } catch (error) {
        if (store.taskByThread(botId, threadId)) {
          cannotContinue(threadId, `could not continue on ${chosen.name}: ${(error instanceof Error ? error.message : String(error)).slice(0, 200)}`);
        }
      }
    }
    return true;
  };

  const answer: QuotaSwitch["answer"] = (threadId, requestId, behavior, message) => {
    const cardMessage = store.messagesFor(threadId).find((candidate) => candidate.card?.requestId === requestId);
    const card = cardMessage?.card;
    const offer = card?.quotaSwitch;
    if (!cardMessage || !card || !offer || card.answered || card.dismissed) return null;
    const index = behavior === "answer" && typeof message === "string" ? card.options.indexOf(message) : -1;
    const chosen = index >= 0 ? offer.engines[index] : undefined;
    const bot = store.botByThread(threadId);
    if (offer.wait && index === offer.engines.length && bot) {
      store.patchMessage(threadId, cardMessage.id, { card: { ...card, answered: "answer", answeredText: message as string } });
      const thread = store.projectBotForTask(bot.id, threadId);
      const request = deps.request(threadId);
      const quoted = request?.origin?.kind === "user" ? request.origin.request : undefined;
      const held = thread && deps.hold?.({ botId: bot.id, threadId, from: thread.modelSelection, ...(offer.wait.resetsAt ? { resetsAt: offer.wait.resetsAt } : {}),
        ...(quoted ? { request: quoted } : {}) });
      return Promise.resolve(held ? "answered" : "unavailable");
    }
    if (!chosen || !bot) {
      store.patchMessage(threadId, cardMessage.id, { card: { ...card, answered: "answer", answeredText: NOT_NOW } });
      return Promise.resolve(behavior === "answer" ? "answered" : "rejected");
    }
    let deciding = answering.get(requestId);
    if (!deciding) {
      deciding = decide(bot.id, threadId, cardMessage.id, chosen)
        .then((switched): QuotaAnswer => switched ? "answered" : "unavailable", (error): QuotaAnswer => {
          console.warn(`quota switch: answer for ${threadId} failed: ${error instanceof Error ? error.message : String(error)}`);
          return "unavailable";
        })
        .finally(() => answering.delete(requestId));
      answering.set(requestId, deciding);
    }
    return deciding;
  };

  return { turnFailed, turnSucceeded, answer };
}
