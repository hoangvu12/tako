import type { Handoffs } from "../delta-context.ts";
import { addressesEveryone, isStopCommand } from "../stop-command.ts";
import type { RoutineManager } from "../routines.ts";
import { serverLine } from "../server-lines.ts";
import type { Message, Store } from "../store.ts";
import type { UsageTrigger } from "../usage-ledger.ts";

export interface PersonStopDeps {
  store: Pick<Store, "appendMessage" | "bot" | "botByThread" | "taskByThread" | "tasks">;
  routines(): Pick<RoutineManager, "cancelRun"> | null;
  runToStop(threadId: string): { id: string } | null;
  handoffs(): Pick<Handoffs, "stoppedByPerson">;
  interruptDirectThread(botId: string, threadId: string): Promise<void>;
  clearUnattended(threadId: string): void;
  markStopped(threadId: string, said?: string): void;
  stopGoal(threadId: string): void;
  stopGrace?(threadId: string): void;
  working(botId: string, threadId: string): boolean;
  asking(threadId: string): boolean;
  language(threadId: string): string | undefined;
  cancelHeld?(threadId: string): boolean;
  stopWorkers?(botId: string, threadId: string): Promise<void>;
  stopAskedFrom(botId: string, threadId: string): void;
}

export interface TypedStop {
  botId: string;
  threadId: string;
  text: string;
  trigger: UsageTrigger;
  personPresent: boolean;
  fromApp: boolean;
  busy: boolean;
  row: Pick<Message, "replyToId" | "sendId" | "sender" | "via" | "callId" | "relayed">;
}

export function createPersonStop(deps: PersonStopDeps) {
  const { store } = deps;

  async function stopThreadForPerson(botId: string, threadId: string, said?: string): Promise<void> {
    deps.stopAskedFrom(botId, threadId);
    await stopOwnWork(botId, threadId, said);
  }

  async function stopOwnWork(botId: string, threadId: string, said?: string): Promise<void> {
    if (deps.cancelHeld?.(threadId) && !deps.working(botId, threadId)) return;
    const run = deps.runToStop(threadId);
    if (run) {
      deps.stopGrace?.(threadId);
      await deps.routines()!.cancelRun(run.id);
      return;
    }
    deps.handoffs().stoppedByPerson(threadId);
    deps.markStopped(threadId, said);
    deps.stopGoal(threadId);
    await Promise.all([deps.interruptDirectThread(botId, threadId), deps.stopWorkers?.(botId, threadId)]);
  }

  async function stopOnTypedCommand(input: TypedStop): Promise<{ ok: true; threadId: string; message: Message } | null> {
    const { botId, threadId, text, trigger, busy } = input;
    if (input.fromApp || (trigger.kind !== "user" && trigger.kind !== "owner") || !isStopCommand(text, store.bot(botId)?.name)) return null;
    const everyone = addressesEveryone(text) && !input.row.relayed;
    if (!busy && !everyone && (input.row.via === "call" || deps.asking(threadId) || !deps.working(botId, threadId))) return null;
    if (input.personPresent) deps.clearUnattended(threadId);
    const stopping = (everyone ? store.tasks(botId).map((task) => task.threadId) : [threadId]).filter((id) => (id === threadId && busy) || deps.working(botId, id));
    for (const id of stopping) deps.stopAskedFrom(botId, id);
    const message = store.appendMessage(threadId, { role: "user", kind: "text", text, ...input.row });
    for (const id of stopping) await stopOwnWork(botId, id);
    if (!stopping.length) store.appendMessage(threadId, { role: "bot", kind: "activity", tool: { name: serverLine(deps.language(threadId), "server.stop.nothingRunning"), ok: true } });
    return { ok: true as const, threadId, message };
  }

  async function restartForPerson(botId: string, threadId: string, trigger: UsageTrigger): Promise<void> {
    if (trigger.kind !== "user" && trigger.kind !== "owner") return;
    await stopThreadForPerson(botId, threadId);
  }

  return { stopThreadForPerson, stopOnTypedCommand, restartForPerson };
}
