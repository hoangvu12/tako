// A turn Saver mode moved to the engine's quick model runs again on the bot's own model when the provider refuses the
// quick model (OpenAI answers 400 invalid_request_error for gpt-5.4-mini on a ChatGPT-account Codex). The retry keeps
// the first turn's id and the refusal never reaches the bus, so the conversation sees one turn with one reply. The
// refused model is kept per engine instance and not picked for a quick turn or background text there for a day.
import { readFileSync } from "node:fs";

import type { EffortLevel } from "../../packages/shared/wire.ts";
import { writeFileAtomic } from "./atomic.ts";
import type { ProviderAdapter, RuntimeEvent, SendTurnInput, TurnStartResult } from "./contracts.ts";

const MODEL_REFUSED = /\b(?:400|404)\b|invalid_request_error|model_not_found|not supported|unsupported|not available|does not exist|may not exist|not have access|unknown model|invalid model|no such model|not found/i;

/** A model-unsupported or invalid-model answer that names `model`. */
export function refusesModel(message: string | null | undefined, model: string): boolean {
  if (!message || !MODEL_REFUSED.test(message)) return false;
  return [model, model.split("::").at(-1), model.split("/").at(-1)].some((name) => name && message.includes(name));
}

// Claude Code 2.1.354 and codex-cli 0.179.0 pass on the provider's own words for a refused speed, with no code of its own.
const REQUEST_REFUSED = /\b(?:400|403|404)\b|invalid_request_error|permission_error|fast mode|service[_ ]tier|not supported|unsupported|not available|not enabled/i;

export const CONTINUE_AT_NORMAL_SPEED = "[Tako app: your previous turn here was cut off because the AI service stopped answering in fast mode. It runs at normal speed now. " +
  "Pick up exactly where you left off and finish the request; do not redo anything already done or tell the person again what you already told them. This adds no approval for anything else.]";

export interface QuickRoute {
  model: string;
  own: { model: string; effort?: EffortLevel; variant?: string; fastMode?: boolean };
  /** The conversation stops saying the quick model answered. */
  onFallback: () => void;
}

export function showsWorkDone(event: RuntimeEvent): boolean {
  if (event.synthetic) return false;
  return event.type === "content.delta" || event.type === "item.started" || event.type === "item.updated" ||
    event.type === "item.completed" || event.type === "request.opened";
}

type Engine = { instanceId: string; adapter: Pick<ProviderAdapter, "sendTurn" | "interruptTurn"> };

/** An engine turn that runs again in place of a turn the conversation already shows. */
export interface RetriedTurn {
  /** The turn the conversation shows. */
  turnId?: string;
  /** The engine's new turn: its sendTurn's id, or else the first other turn id seen. */
  retryTurnId?: string;
}

/** The retry's event under the shown turn's id; "dropped" for the retry's own turn.started; null for any other turn's event. */
export function retriedTurnEvent(turn: RetriedTurn, event: RuntimeEvent): RuntimeEvent | "dropped" | null {
  if (!turn.turnId || !event.turnId || event.turnId === turn.turnId) return null;
  turn.retryTurnId ??= event.turnId;
  if (event.turnId !== turn.retryTurnId) return null;
  if (event.type === "turn.started") return "dropped";
  return { ...event, turnId: turn.turnId } as RuntimeEvent;
}

interface Armed extends RetriedTurn {
  engine: Engine;
  input: SendTurnInput;
  quick?: QuickRoute;
  phase: "first" | "refused" | "retrying";
  showedWork: boolean;
  session: unknown;
  /** The refusal and the rest of the first turn, published only if no retry runs. */
  held: RuntimeEvent[];
}

export interface TurnFallbackDeps {
  file: string;
  fastModeFile: string;
  fastModeChanged: () => void;
  publish: (event: RuntimeEvent) => void;
  /** The person stopped this thread's request. */
  stopped: (threadId: string) => boolean;
  now?: () => number;
}

const QUICK_REFUSED_FOR_MS = 24 * 60 * 60_000;
const FAST_MODE_REFUSED_FOR_MS = 60 * 60_000;

type RefusedAt = Map<string, Map<string, number>>;

function load(file: string): RefusedAt {
  try {
    const rows = JSON.parse(readFileSync(file, "utf8")) as unknown;
    if (!rows || typeof rows !== "object" || Array.isArray(rows)) return new Map();
    return new Map(Object.entries(rows).map(([instanceId, models]) =>
      [instanceId, new Map(Object.entries(models as object).filter((entry): entry is [string, number] => typeof entry[1] === "number"))]));
  } catch {
    return new Map();
  }
}

class RefusedModels {
  private readonly file: string;
  private readonly keptMs: number;
  private readonly now: () => number;
  private readonly at: RefusedAt;

  constructor(file: string, keptMs: number, now: () => number) {
    this.file = file;
    this.keptMs = keptMs;
    this.now = now;
    this.at = load(file);
  }

  on(instanceId: string): ReadonlySet<string> {
    const now = this.now();
    return new Set([...this.at.get(instanceId) ?? []].filter(([, at]) => now - at < this.keptMs).map(([model]) => model));
  }

  add(instanceId: string, model: string): void {
    if (this.on(instanceId).has(model)) return;
    const models = this.at.get(instanceId) ?? new Map<string, number>();
    models.set(model, this.now());
    this.at.set(instanceId, models);
    try {
      writeFileAtomic(this.file, JSON.stringify(Object.fromEntries([...this.at].map(([id, refused]) => [id, Object.fromEntries(refused)]))), { mode: 0o600 });
    } catch (error) {
      console.warn(`refused models not saved in ${this.file}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}

export class TurnFallback {
  private readonly armed = new Map<string, Armed>();
  private readonly quickRefused: RefusedModels;
  private readonly fastModeRefused: RefusedModels;
  private readonly deps: TurnFallbackDeps;

  constructor(deps: TurnFallbackDeps) {
    this.deps = deps;
    const now = deps.now ?? Date.now;
    this.quickRefused = new RefusedModels(deps.file, QUICK_REFUSED_FOR_MS, now);
    this.fastModeRefused = new RefusedModels(deps.fastModeFile, FAST_MODE_REFUSED_FOR_MS, now);
  }

  /** Quick models this engine instance refused in the last day. */
  refused(instanceId: string): ReadonlySet<string> {
    return this.quickRefused.on(instanceId);
  }

  withoutFastMode(instanceId: string): ReadonlySet<string> {
    return this.fastModeRefused.on(instanceId);
  }

  /** The quick model the thread's turn ran on, until that turn settles or runs again on the bot's own model. */
  routedModel(threadId: string): string | undefined {
    const armed = this.armed.get(threadId);
    return armed && armed.phase !== "retrying" ? armed.quick?.model : undefined;
  }

  sendTurn(engine: Engine, input: SendTurnInput, quick?: QuickRoute): Promise<TurnStartResult> {
    this.armed.delete(input.threadId);
    if (!quick && !input.fastMode) return engine.adapter.sendTurn(input);
    const armed: Armed = { engine, input, ...(quick ? { quick } : {}), phase: "first", showedWork: false, session: input.resumeCursor, held: [] };
    this.armed.set(input.threadId, armed);
    return engine.adapter.sendTurn(input).then((sent) => {
      armed.turnId ??= sent.turnId;
      return sent;
    }, (error: unknown) => {
      if (this.armed.get(input.threadId) === armed) this.armed.delete(input.threadId);
      throw error;
    });
  }

  /** The bus's gate for adapter events: true when this took the event, to publish it changed, later or never. */
  take(event: RuntimeEvent): boolean {
    const armed = this.armed.get(event.threadId);
    if (!armed || !event.turnId) return false;
    if (armed.phase === "first") {
      if (!armed.turnId && event.type === "turn.started") armed.turnId = event.turnId;
      if (event.turnId !== armed.turnId) return false;
      if (showsWorkDone(event)) armed.showedWork = true;
      if (event.type === "session.started") armed.session = event.sessionId;
      const words = event.type === "runtime.error" ? event.message : event.type === "turn.completed" && !event.ok ? event.stopReason : undefined;
      const refused = armed.quick ? refusesModel(words, armed.quick.model) : REQUEST_REFUSED.test(words ?? "");
      if (refused) armed.phase = "refused";
      else if (event.type === "turn.completed") {
        this.settle(armed, event);
        return true;
      } else return false;
    }
    if (armed.phase === "refused") {
      if (event.turnId !== armed.turnId) return false;
      armed.held.push(event);
      if (event.type === "turn.completed") this.retry(armed, event.stopReason === "interrupted");
      return true;
    }
    if (event.turnId === armed.turnId) return true;
    const kept = retriedTurnEvent(armed, event);
    if (kept === null) return false;
    if (kept === "dropped") return true;
    if (kept.type === "turn.completed") this.settle(armed, kept);
    else this.deps.publish(kept);
    return true;
  }

  /** Published before the turn is forgotten: the conversation reads routedModel() while it settles. */
  private settle(armed: Armed, completed: RuntimeEvent): void {
    if (!armed.quick && completed.type === "turn.completed" && completed.ok && (armed.phase === "retrying" || completed.fastModeUnavailable)) {
      this.fastModeRefused.add(armed.engine.instanceId, armed.input.model!);
      this.deps.fastModeChanged();
      completed = { ...completed, fastModeUnavailable: true };
    }
    this.deps.publish(completed);
    if (this.armed.get(armed.input.threadId) === armed) this.armed.delete(armed.input.threadId);
  }

  private giveUp(armed: Armed): void {
    armed.phase = "refused";
    const completed = armed.held.pop();
    for (const event of armed.held) this.deps.publish(event);
    if (completed) this.settle(armed, completed);
  }

  private retry(armed: Armed, interrupted: boolean): void {
    const { threadId } = armed.input;
    if (interrupted || this.deps.stopped(threadId)) return this.giveUp(armed);
    armed.phase = "retrying";
    const input = armed.quick ? this.onOwnModel(armed, armed.quick) : this.atNormalSpeed(armed);
    // After the adapter that emitted the refusal has finished settling the quick turn.
    setImmediate(() => {
      if (this.armed.get(threadId) !== armed) return;
      armed.engine.adapter.sendTurn(input).then((sent) => {
        armed.retryTurnId ??= sent.turnId;
        if (this.deps.stopped(threadId)) void armed.engine.adapter.interruptTurn(threadId).catch(() => {});
      }, (error: unknown) => {
        console.warn(`second run on ${threadId} did not start: ${error instanceof Error ? error.message : String(error)}`);
        if (this.armed.get(threadId) === armed) this.giveUp(armed);
      });
    });
  }

  private onOwnModel({ engine, input }: Armed, quick: QuickRoute): SendTurnInput {
    this.remember(engine.instanceId, quick.model);
    console.warn(`quick model ${quick.model} refused on ${engine.instanceId}: ${input.threadId} runs again on ${quick.own.model}`);
    try {
      quick.onFallback();
    } catch (error) {
      console.warn(`quick model note left on ${input.threadId}: ${error instanceof Error ? error.message : String(error)}`);
    }
    const { model, effort, variant, fastMode } = quick.own;
    return { ...input, model, effort, variant, fastMode };
  }

  private atNormalSpeed({ engine, input, showedWork, session }: Armed): SendTurnInput {
    console.warn(`fast mode refused for ${input.model} on ${engine.instanceId}: ${input.threadId} ${showedWork ? "carries on" : "runs again"} at normal speed`);
    return { ...input, fastMode: false,
      ...(showedWork ? { text: CONTINUE_AT_NORMAL_SPEED, images: [], resumeCursor: session, sessionReset: false, recoveryText: undefined } : {}) };
  }

  remember(instanceId: string, model: string): void {
    this.quickRefused.add(instanceId, model);
  }
}
