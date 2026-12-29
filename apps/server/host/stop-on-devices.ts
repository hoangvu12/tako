import type { ChatOnDevice } from "../computers/device-computers.ts";
import type { RoutineManager } from "../routines.ts";

export interface StopOnDevicesDeps {
  chats(): Array<Pick<ChatOnDevice, "botId" | "threadId" | "deviceId" | "worksThere">>;
  botName(botId: string): string;
  routines(): Pick<RoutineManager, "cancelRun"> | null;
  runToStop(threadId: string): { id: string } | null;
  interruptDirectThread(botId: string, threadId: string): Promise<void>;
}

export type StopOnDevices = (which: (chat: ReturnType<StopOnDevicesDeps["chats"]>[number]) => boolean, reason?: string) => Promise<void>;

export function createStopOnDevices(deps: StopOnDevicesDeps): StopOnDevices {
  return async (which, reason) => {
    const chats = deps.chats().filter(which);
    const stops = await Promise.allSettled(chats.map(async ({ botId, threadId }) => {
      const run = deps.runToStop(threadId);
      try {
        await deps.interruptDirectThread(botId, threadId);
      } finally {
        if (run) await deps.routines()!.cancelRun(run.id, reason);
      }
    }));
    const running = new Set(chats.filter((_, index) => stops[index]!.status === "rejected").map(({ botId }) => deps.botName(botId)));
    if (running.size) throw new Error(`Could not stop ${[...running].join(", ")}.`);
  };
}
