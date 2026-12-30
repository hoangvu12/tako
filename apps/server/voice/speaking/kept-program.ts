import { createPlaces } from "./places.ts";
import { untilStopped } from "./until-stopped.ts";

const IDLE_MS = 3 * 60_000;

export interface StartedProgram<Ready> {
  ready: Promise<Ready>;
  hasEnded(): boolean;
  end(): Promise<void>;
}

export interface KeptProgram<Ready> {
  use(): { ready(): Promise<Ready>; done(): void };
  waitForPlace(signal: AbortSignal): Promise<() => void>;
  /** Windows keeps the program's files locked until it is gone. */
  stop(whileStopped?: () => Promise<void>): Promise<void>;
}

export function keepProgram<Ready>({ start, sentencesAtOnce, idleMs = IDLE_MS }: { start(): StartedProgram<Ready>; sentencesAtOnce: number; idleMs?: number }): KeptProgram<Ready> {
  const places = createPlaces(sentencesAtOnce);
  let running: StartedProgram<Ready> | null = null, stopped = Promise.resolve(), inUse = 0, idle: ReturnType<typeof setTimeout> | undefined;

  const stop = (whileStopped = async () => {}) => {
    clearTimeout(idle);
    const now = stopped.then(() => running?.end()).then(whileStopped);
    stopped = now.catch(() => {});
    return now;
  };

  return {
    use() {
      clearTimeout(idle);
      inUse += 1;
      return {
        async ready() {
          await stopped;
          if (!running || running.hasEnded()) running = start();
          return running.ready;
        },
        done() {
          inUse -= 1;
          if (!inUse) idle = setTimeout(() => void stop(), idleMs).unref();
        },
      };
    },
    async waitForPlace(signal) {
      const leave = await places.take(signal);
      try {
        await untilStopped(stopped, signal);
        return leave;
      } catch (error) {
        leave();
        throw error;
      }
    },
    stop,
  };
}
