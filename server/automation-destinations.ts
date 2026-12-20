// Where an automation's runs work and report: the bot's starred chat, else its main chat (the one chat that holds all its
// automations; the person opens others with /new), or the room a routine was made in while that is open. No chat is ever made for them.
import { runWorksInChat } from "./routine-run-definition.ts";
import type { Routine, RoutineRun } from "./routines.ts";
import { apartThread } from "../shared/wire.ts";
import type { Store } from "./store.ts";

export interface AutomationDestinationDeps {
  store: Pick<Store, "bot" | "groupByThread" | "groupTaskByThread" | "roomThreadOf" | "taskByThread">;
  mainThread(botId: string): string | undefined;
  /** Nobody but the owner uses this workspace, so every routine and chat here is theirs. */
  onePerson?(): boolean;
}

export function createAutomationDestinations(deps: AutomationDestinationDeps) {
  const { store } = deps;
  /** The room conversation `threadId` belongs to, while `botId` is still a member and it is not archived. */
  const openRoom = (botId: string, threadId: string): string | undefined => {
    const room = store.groupByThread(threadId);
    if (!room || room.dm || !room.memberIds.includes(botId)) return undefined;
    const roomThread = store.roomThreadOf(threadId);
    if (roomThread === room.threadId) return roomThread;
    const conversation = store.groupTaskByThread(room.id, roomThread);
    return conversation && conversation.archivedAt === undefined ? roomThread : undefined;
  };
  /** The open room conversation a routine was made in: its runs report there, as the bot promised in that room. */
  const sourceRoom = (routine: Pick<Routine, "botId" | "sourceThreadId">): string | undefined => {
    const bot = store.bot(routine.botId);
    if (!routine.sourceThreadId || !bot || bot.hidden || store.taskByThread(bot.id, routine.sourceThreadId)) return undefined;
    return openRoom(bot.id, routine.sourceThreadId);
  };
  /** The bot's own open chat a routine was made in, where it may join. */
  const sourceChat = (botId: string, threadId: string | undefined): string | undefined => {
    const task = threadId ? store.taskByThread(botId, threadId) : undefined;
    return task && !apartThread(task) && task.archivedAt === undefined ? task.threadId : undefined;
  };
  return {
    sourceRoom,
    openRoom,
    routine(routine: Routine, forceNew: boolean): { threadId: string; main?: true } | undefined {
      const bot = store.bot(routine.botId);
      const room = forceNew ? undefined : sourceRoom(routine);
      if (room) return { threadId: room };
      const main = bot && !bot.hidden ? deps.mainThread(bot.id) : undefined;
      const chosen = !forceNew && routine.resultsThreadId && bot && !bot.hidden ? store.taskByThread(bot.id, routine.resultsThreadId) : undefined;
      // where several people use one workspace, a routine keeps the chat it was given
      if (chosen && !chosen.routineRunId && deps.onePerson && !deps.onePerson()) return { threadId: chosen.threadId };
      if (main) return { threadId: main, main: true };
      const own = !forceNew && bot && !bot.hidden ? sourceChat(bot.id, routine.sourceThreadId) : undefined;
      if (own) return { threadId: own, main: true };
      return chosen && !chosen.routineRunId ? { threadId: chosen.threadId } : undefined;
    },
    /** The chat a bot's run works in, as any turn there would: the starred (main) chat, else the open one its routine was
     * made in; or undefined when it works apart and reports there.
     * Security invariant: a chat's lineage and level belong to its person, so a run joins it only where it is the owner's:
     * only while nobody else uses the workspace, and never for a run whose words came from outside (runWorksInChat). */
    runChat(run: Pick<RoutineRun, "target" | "botId" | "routineId" | "triggerSource" | "eventSource" | "deliver" | "access" | "resultsThreadId" | "sourceThreadId">): string | undefined {
      if (!runWorksInChat(run)) return undefined;
      const bot = store.bot(run.botId);
      if (!bot || bot.hidden) return undefined;
      // a run that reports to an open room, or was started from one, stays apart and reports there
      const room = run.resultsThreadId ?? run.sourceThreadId;
      if (room && !store.taskByThread(bot.id, room) && openRoom(bot.id, room)) return undefined;
      const ownWork = run.triggerSource === "webhook" && (run.eventSource === "wait" || run.eventSource === "routine");
      if (!deps.onePerson?.()) return undefined;
      const main = deps.mainThread(bot.id);
      if (main) return main;
      return sourceChat(bot.id, run.sourceThreadId) ?? (ownWork ? sourceChat(bot.id, run.resultsThreadId) : undefined);
    },
    /** An outside event's run reports into the starred chat. */
    event({ botId }: { webhookId: string; webhookName: string; botId: string }): string | undefined {
      const bot = store.bot(botId);
      return bot && !bot.hidden ? deps.mainThread(botId) : undefined;
    },
  };
}
