// When the AI a bot runs on reaches its usage limit, the bot carries on with another AI the person has set up until that
// limit resets, without anyone being asked, and the person hears it once for that stretch. What is held (an engine's
// limit on the reset clock, one model's own limit) is saved, so every new turn and thread of every bot starts on the AI
// that carries on, a restart included. A sign-in is never held: every turn asks the AI the person picked, and only a turn
// that AI itself refuses as signed out goes to a backup.
import { readFileSync } from "node:fs";

import { writeFileAtomic } from "../atomic.ts";
import { recoveryCapabilityError } from "../automatic-recovery.ts";
import type { InstanceConfigMap, ProviderAdapter, RuntimeEvent } from "../contracts.ts";
import { readyToRun, type DefaultSelectionContext, type SelectableInstance } from "../default-model-selection.ts";
import { standInForLimited } from "../drivers/claude-model-discovery.ts";
import { engineFailureKind } from "../drivers/engine-errors.ts";
import { PROVIDER_FAILURE_HOLD_MS } from "../drivers/provider-failover.ts";
import { classifyError } from "../drivers/retry.ts";
import { failoverLine, limitBackupAllowed, pickerName, signedOutLine, type LimitFailover } from "../limit-failover.ts";
import { LimitNotices, limitNoticeText, signedOutNoticeText } from "../limit-notices.ts";
import { UNNAMED_LIMIT_MS } from "../limit-resets.ts";
import { withOfferedLevel } from "../own-models.ts";
import type { WireEvent } from "../../../packages/shared/bot-work.ts";
import type { LimitMode, ModelSelection } from "../../../packages/shared/wire.ts";
import { freeFallback } from "../../../packages/shared/ai-ranking.ts";
import { appLine } from "./app-line.ts";

/** What a usage limit refused (the runtime error's `limit`): the account on that engine, one model's own window, or
 * one model's extra usage credits. */
export type LimitScope = "engine" | "model" | "credits";
/** Why another AI carries on: one of those limits, the AI's sign-in expired, or its provider failed a turn before it did
 * anything. */
export type TakeoverScope = LimitScope | "signed-out" | "provider";

/** A model's own limit holds that model at most this long before it is tried again, in case its window ended early. */
export const MODEL_HOLD_MS = 6 * 60 * 60_000;
/** A sign-out's one notice stands until the AI is signed in again or works; past this it is said again. */
const SIGNED_OUT_STRETCH_MS = 30 * 24 * 60 * 60_000;

/** A model held by its own limit: until when, when the limit said it resets, and which limit it is. */
export interface ModelHold { until: number; resetsAt?: number; scope: "model" | "credits" }

export type TakeoverEngine = SelectableInstance & { displayName?: string; capabilities: ProviderAdapter["capabilities"] };
type Bot = { id: string; name: string };

export interface LimitTakeoverDeps {
  file: string;
  /** Where model holds are kept across restarts. */
  holdsFile?: string;
  /** Every engine here as last read: no probe, so a turn never waits on one. */
  engines(): TakeoverEngine[];
  configs(): InstanceConfigMap;
  context: DefaultSelectionContext;
  /** Until when this engine refuses work, or null. */
  blockedUntil(instanceId: string): number | null;
  /** When this engine's limit resets, when that is known. */
  resetAt?(instanceId: string): number | null;
  /** This engine waits out a provider's rate limit: a turn sent to it now would only be refused again. */
  rateLimited?(instanceId: string): boolean;
  /** When this engine's stretch of rate limits ends if none comes again, while it is in one; null otherwise. */
  rateStretchEnd?(instanceId: string): number | null;
  /** The backups the person chose for this bot, or for every bot; with `threadId`, that conversation's own when it
   * (or the routine run working in it) chose some. */
  chosen(botId: string, threadId?: string): ModelSelection[];
  /** What the bot does at a limit no chosen backup takes: only "free" lets the free model carry on by itself. */
  limitMode?(botId: string): LimitMode;
  /** The backups a signed-out AI's turns (and a turn its provider failed) go to, as for a turn its AI never started: the bot's own list, or the
   * installation's one backup while Automatic recovery is on. `chosen` when not given. */
  signedOutChosen?(botId: string, threadId?: string): ModelSelection[];
  /** The AIs that carry on for a bot that chose no backup at all, best first (apps/server/automatic-recovery.ts). */
  automatic?(botId: string, from: ModelSelection, engines: readonly TakeoverEngine[], threadId?: string): ModelSelection[];
  engineName(instanceId: string): string;
  tell(bot: Bot, text: string): void;
  /** A conversation moved off a limited or signed-out AI: it goes back once that ends. */
  record(failover: LimitFailover): void;
  /** TAKO_QUOTA_SWITCH: off, nothing carries on by itself. */
  enabled?(): boolean;
  /** Where the AIs run, for the sign-out notice: "on the Cloud", "on this computer". */
  where?: string;
  /** The AI refused a turn as signed out: what the app shows of that AI's sign-in is read again. */
  signedOutNoticed?(instanceId: string): void;
  now?(): number;
}

interface SavedHolds { models?: Record<string, ModelHold> }

/** A turn its AI stopped for want of a sign-in. ACP engines stop an account out of credit or with no active plan as
 * "auth_required" too; signing in again fixes neither, so those words are no sign-out. */
export function signedOutStop(stopReason: string | null | undefined, said: string | undefined): boolean {
  return stopReason === "auth_required" && !(said && (engineFailureKind(said) === "credits" || classifyError({ text: said }).reason === "quota"));
}
/** A row a conversation shows when its turn carried on elsewhere: `setup` marks the one signing in fixes. */
export interface CarriedOnRow { name: string; ok: boolean; setup?: boolean; event?: WireEvent }

export function createLimitTakeover(deps: LimitTakeoverDeps) {
  const now = deps.now ?? Date.now;
  const notices = new LimitNotices(deps.file, now);
  const heldModels = new Map<string, ModelHold>();
  /** What each thread's turn said in its last setup error, until that turn ends. */
  const setupSaid = new Map<string, string>();
  /** Each model whose provider failed a turn before it acted, until when it is skipped; kept in memory only. */
  const providerHolds = new Map<string, number>();
  let eventOrder = 0;
  const heldOrder = new Map<string, number>();
  const turnStartOrder = new Map<string, number>();
  const modelKey = (selection: ModelSelection) => `${selection.instanceId}\u0000${selection.model}`;
  const signedOutKey = (instanceId: string) => `signed-out\u0000${instanceId}`;
  const incidentKey = (botId: string) => `incident\u0000${botId}`;
  /** The notice and incident key of what refused: the account on an engine, a sign-in, or one model. */
  const limitedKey = (from: ModelSelection, scope: TakeoverScope) => scope === "engine" ? from.instanceId
    : scope === "signed-out" ? signedOutKey(from.instanceId) : scope === "provider" ? `provider\u0000${modelKey(from)}` : modelKey(from);

  /** What a restart left held, without what has run out. */
  const load = (file: string): void => {
    let saved: SavedHolds;
    try { saved = JSON.parse(readFileSync(file, "utf8")) as SavedHolds; } catch { return; }
    for (const [key, hold] of Object.entries(saved?.models ?? {})) {
      if (Number.isFinite(hold?.until) && hold.until > now() && (hold.scope === "model" || hold.scope === "credits")) heldModels.set(key, hold);
    }
  };
  if (deps.holdsFile) load(deps.holdsFile);

  const save = (): void => {
    if (!deps.holdsFile) return;
    const holds: SavedHolds = { models: Object.fromEntries(heldModels) };
    try {
      writeFileAtomic(deps.holdsFile, JSON.stringify(holds), { mode: 0o600 });
    } catch (error) {
      console.error(`limit takeover: could not save holds: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const modelHeld = (selection: ModelSelection): ModelHold | null => {
    const held = heldModels.get(modelKey(selection));
    if (!held) return null;
    if (held.until > now()) return held;
    heldModels.delete(modelKey(selection));
    save();
    return null;
  };

  const holdModel = (selection: ModelSelection, scope: "model" | "credits", resetsAt?: number): void => {
    const at = now(), named = resetsAt !== undefined && resetsAt > at ? resetsAt : undefined;
    heldModels.set(modelKey(selection), { until: Math.min(named ?? at + UNNAMED_LIMIT_MS, at + MODEL_HOLD_MS), ...(named ? { resetsAt: named } : {}), scope });
    heldOrder.set(modelKey(selection), ++eventOrder);
    save();
  };

  const providerHeldUntil = (selection: ModelSelection): number | null => {
    const until = providerHolds.get(modelKey(selection));
    if (until === undefined) return null;
    if (until > now()) return until;
    providerHolds.delete(modelKey(selection));
    return null;
  };

  /** Its provider failed a turn on this model before the turn did anything: until when it is skipped as a backup. The
   * model's own next turn still tries it first. */
  const holdProvider = (selection: ModelSelection): number => {
    const until = now() + PROVIDER_FAILURE_HOLD_MS;
    providerHolds.set(modelKey(selection), until);
    heldOrder.set(modelKey(selection), ++eventOrder);
    return until;
  };

  /** The AI is signed in again, or a turn on it worked: its next sign-out is told. */
  const signedIn = (instanceId: string): void => notices.endedEverywhere(signedOutKey(instanceId));

  const usable = (engines: TakeoverEngine[], current: TakeoverEngine, selection: ModelSelection, scope: TakeoverScope): boolean => {
    const engine = engines.find((candidate) => candidate.instanceId === selection.instanceId);
    if (!engine || !readyToRun(engine) || deps.blockedUntil(engine.instanceId) !== null || modelHeld(selection) !== null
      || providerHeldUntil(selection) !== null) return false;
    // Another sign-in to the same plan never carries a limit (that rotates accounts); it may stand in for one signed out.
    if (engine.instanceId !== current.instanceId && scope !== "signed-out" && !limitBackupAllowed(current, engine, deps.configs()[engine.instanceId])) return false;
    if (recoveryCapabilityError(current, engine)) return false;
    return engine.models.default === selection.model || engine.models.options.some((model) => model.id === selection.model);
  };

  /** The AIs that may carry on while `from` is limited, or for the one turn it refused as signed out, best first: for one
   * model's limit the same AI's own default model, then the backups the person chose, then, with the bot set to it, the
   * free model. No other AI ever carries on by itself: another engine starts a new session that has none of the limited
   * one's work, so with none of these the turn waits for the reset and goes on in its own session.
   * `threadId`: the conversation whose own backups, when it chose any, stand in for the bot's. */
  function backups(botId: string, from: ModelSelection, scope: TakeoverScope = "engine", threadId?: string): ModelSelection[] {
    const engines = deps.engines();
    const current = engines.find((engine) => engine.instanceId === from.instanceId);
    if (!current) return [];
    const out: ModelSelection[] = [];
    const add = (selection: ModelSelection) => {
      if (selection.instanceId === from.instanceId && (scope === "engine" || scope === "signed-out" || selection.model === from.model)) return;
      if (out.some((known) => known.instanceId === selection.instanceId && known.model === selection.model)) return;
      if (usable(engines, current, selection, scope)) out.push(withOfferedLevel(selection, engines.find((engine) => engine.instanceId === selection.instanceId)?.capabilities));
    };
    if (scope === "model" || scope === "credits") add({ instanceId: current.instanceId, model: standInForLimited(current.models, from.model) });
    // like a sign-out, a provider's hiccup never reaches the installation backup while Automatic recovery is off
    const startup = scope === "signed-out" || scope === "provider";
    for (const selection of startup ? deps.signedOutChosen?.(botId, threadId) ?? deps.chosen(botId, threadId) : deps.chosen(botId, threadId)) add(selection);
    if (!out.length) for (const selection of deps.automatic?.(botId, from, engines, threadId) ?? []) {
      const free = engines.some((engine) => engine.instanceId === selection.instanceId && freeFallback(engine));
      if (startup || !free) add(selection);
    }
    // A provider's hiccup moves a turn only to a backup the person chose, or one of their own AIs when they chose none.
    if (scope === "signed-out" || scope === "provider") return out;
    if ((deps.limitMode?.(botId) ?? "wait") === "free") { const pick = freeSelection(from, scope); if (pick) add(pick); }
    return out;
  }

  /** The free model that may carry on while `from` is limited, or null. */
  function freeSelection(from: ModelSelection, scope: TakeoverScope = "engine"): ModelSelection | null {
    const engines = deps.engines();
    const current = engines.find((engine) => engine.instanceId === from.instanceId);
    if (!current) return null;
    const free = engines.find((engine) => engine.instanceId !== from.instanceId && freeFallback(engine)
      && usable(engines, current, { instanceId: engine.instanceId, model: engine.models.default }, scope));
    return free ? { instanceId: free.instanceId, model: free.models.default } : null;
  }

  const modelName = ({ instanceId, model }: ModelSelection) => pickerName(deps.engines().find((engine) => engine.instanceId === instanceId)?.models, model);
  const label = (selection: ModelSelection, from: ModelSelection) => (selection.instanceId === from.instanceId
    ? modelName(selection) : deps.engineName(selection.instanceId));
  /** What refused, as the person knows it: the AI, or for one model's own limit that AI's model. */
  const refusedName = (from: ModelSelection, scope: TakeoverScope) => (scope === "model" || scope === "credits" || scope === "provider"
    ? modelName(from) : deps.engineName(from.instanceId));

  const rateStretchEnd = (from: ModelSelection, scope: TakeoverScope): number | null => scope === "engine" ? deps.rateStretchEnd?.(from.instanceId) ?? null : null;

  /** Once for this stretch of `from`'s limit or sign-out: which AI carries on for `bot` meanwhile, or that it waits.
   * The words told, or null when this stretch was told already. */
  const tell = (bot: Bot, from: ModelSelection, facts: { resetsAt?: number; scope?: TakeoverScope; backup?: ModelSelection }): string | null => {
    const scope = facts.scope ?? "engine";
    // A provider's hiccup is told only by the line in its conversation.
    if (scope === "provider") return null;
    const signOut = scope === "signed-out";
    const rateStretch = rateStretchEnd(from, scope);
    if (!notices.first(bot.id, limitedKey(from, scope), signOut ? now() + SIGNED_OUT_STRETCH_MS : rateStretch ?? facts.resetsAt)) return null;
    const backup = facts.backup ? { backup: label(facts.backup, from) } : {};
    const text = signOut ? signedOutNoticeText({ engine: refusedName(from, scope), bot: bot.name, where: deps.where ?? "on this computer", ...backup })
      : limitNoticeText({ engine: refusedName(from, scope), bot: bot.name, ...(facts.resetsAt ? { resetsAt: facts.resetsAt } : {}), ...(scope === "credits" ? { credits: true } : {}),
        ...(rateStretch !== null ? { rate: true } : {}), ...backup });
    deps.tell(bot, text);
    return text;
  };

  /** A conversation of `botId` moved from `from` to `to` because `from` was limited or signed out; it goes back once
   * that ends. */
  const moved = (botId: string, threadId: string, from: ModelSelection, to: ModelSelection, resetsAt?: number, scope?: TakeoverScope): void => {
    deps.record({ botId, threadId, from, to, resetsAt: resetsAt ?? null, at: now(), ...(scope === "signed-out" || scope === "provider" ? { why: scope } : {}) });
  };

  /** A turn on `selection` worked for this bot: its engine's next limit is a new stretch, and it is plainly signed in.
   * What refused another turn after this one started still holds. */
  const worked = (botId: string, selection: ModelSelection, startOrder = Infinity): void => {
    const model = modelKey(selection), modelWorks = startOrder > (heldOrder.get(model) ?? 0);
    for (const who of [botId, incidentKey(botId)]) {
      notices.ended(who, selection.instanceId);
      if (modelWorks) notices.ended(who, model);
    }
    if (modelWorks) {
      heldOrder.delete(model);
      providerHolds.delete(model);
      if (heldModels.delete(model)) save();
    }
    signedIn(selection.instanceId);
  };

  return {
    backups,
    freeSelection,
    /** This model alone, held by its own limit; null when it is not. */
    modelHeld,
    /** This model's own limit refused a turn: it is held until the reset the limit named, an hour when it named none,
     * and at most MODEL_HOLD_MS. */
    holdModel,
    holdProvider,
    signedIn,
    /** Before a turn on `selection`: the usage limit that holds that AI, when another AI can take the turn instead, so it
     * starts there with no refused turn first, or when it waits out a rate limit, so the turn waits instead of asking it
     * again. Null when no limit holds it, or when nothing could carry on and the AI is tried as usual. `recovering`:
     * Automatic recovery has backups of its own for a limit. */
    heldAtStart(bot: Bot, selection: ModelSelection, recovering = false, threadId?: string): { scope: LimitScope; resetsAt?: number } | null {
      const engineUntil = deps.blockedUntil(selection.instanceId);
      const model = engineUntil === null ? modelHeld(selection) : null;
      const scope: LimitScope | null = engineUntil !== null ? "engine" : model ? model.scope : null;
      if (!scope) return null;
      const carries = (deps.enabled?.() ?? true) && backups(bot.id, selection, scope, threadId).length > 0;
      const waitsOut = scope === "engine" && deps.rateLimited?.(selection.instanceId) === true;
      if (!carries && !waitsOut && !recovering) return null;
      const resetsAt = scope === "engine" ? deps.resetAt?.(selection.instanceId) ?? undefined : model?.resetsAt;
      return { scope, ...(resetsAt && resetsAt > now() ? { resetsAt } : {}) };
    },
    /** Every runtime event of a bot's thread, with the model its turn ran on: a model's own limit holds that model, a
     * refused sign-in has that AI's status read again, and a turn that works ends what held it. */
    noteRuntimeEvent(botId: string, selection: ModelSelection | undefined, event: RuntimeEvent): void {
      if (event.type === "runtime.error" && event.setup) setupSaid.set(event.threadId, event.message);
      const said = event.type === "turn.completed" || event.type === "session.exited" ? setupSaid.get(event.threadId) : undefined;
      if (said !== undefined) setupSaid.delete(event.threadId);
      if (event.type === "turn.started") turnStartOrder.set(event.threadId, ++eventOrder);
      const startOrder = turnStartOrder.get(event.threadId);
      if (event.type === "turn.completed" || event.type === "session.exited") turnStartOrder.delete(event.threadId);
      if (!selection) return;
      if (event.type === "runtime.error" && (event.limit === "model" || event.limit === "credits")) holdModel(selection, event.limit, event.limitResetsAt);
      else if (event.type === "turn.completed" && event.ok) { if (startOrder !== undefined) worked(botId, selection, startOrder); }
      else if (event.type === "turn.completed" && signedOutStop(event.stopReason, said)) deps.signedOutNoticed?.(selection.instanceId);
    },
    tell,
    moved,
    /** A turn refused at its start (a limit, or a sign-out) runs on `to` now: the conversation goes back once that ends,
     * the person hears it once, and these are the rows its conversation shows: one line, and for a sign-out told here,
     * the notice whose Sign in fixes it. */
    carriedOn(bot: Bot, threadId: string, from: ModelSelection, to: ModelSelection, facts: { scope: TakeoverScope; resetsAt?: number }): CarriedOnRow[] {
      moved(bot.id, threadId, from, to, facts.resetsAt, facts.scope);
      const told = tell(bot, from, { ...facts, backup: to });
      if (facts.scope === "provider") {
        console.log(`limit takeover: ${threadId}: ${refusedName(from, facts.scope)} did not answer, so ${label(to, from)} took over`);
        return [];
      }
      const line = facts.scope === "signed-out" ? signedOutLine(refusedName(from, facts.scope), label(to, from))
        : failoverLine(refusedName(from, facts.scope), label(to, from), facts.resetsAt);
      const { event } = appLine({ kind: "ai", state: "switched", name: label(to, from), ...(facts.resetsAt ? { until: facts.resetsAt } : {}) }, line);
      return [{ name: `recovery: ${line}`, ok: true, event }, ...(told && facts.scope === "signed-out" ? [{ name: `notice: ${told}`, ok: true, setup: true }] : [])];
    },
    /** True once per bot for each stretch of this limit or sign-out: the one incident its Chief is told about, not one per
     * refused turn. */
    firstIncident(botId: string, from: ModelSelection, scope: TakeoverScope = "engine", resetsAt?: number): boolean {
      return notices.first(incidentKey(botId), limitedKey(from, scope), scope === "signed-out" ? now() + SIGNED_OUT_STRETCH_MS : rateStretchEnd(from, scope) ?? resetsAt);
    },
    worked,
  };
}

export type LimitTakeover = ReturnType<typeof createLimitTakeover>;
