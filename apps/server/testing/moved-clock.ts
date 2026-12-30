import { existsSync, readFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { text } from "node:stream/consumers";
import { setTimeout as wait } from "node:timers/promises";

export const MOVED_CLOCK = { TAKO_TEST_MOVED_CLOCK: "1" };
export const NO_LATER_THAN_ON_THE_REAL_CLOCK_MS = 30_000;
const MOVE_ENDS_WITHIN_MS = 60_000, PAST_DUE_MS = 1_000, ASKS_AGAIN_AFTER_MS = 100, READS_AT_MOST = 1_000;

interface MoveOptions { mayCallsStayOpen?: boolean }

export interface MovedClock {
  now(): number;
  moveTo(at: number, options?: MoveOptions): Promise<void>;
  moveOn(ms: number, options?: MoveOptions): Promise<void>;
  moveUntilItDies(at: number): Promise<void>;
  happensBy(dueAt: number, lateMs: number, check: () => unknown, options?: MoveOptions): Promise<void>;
}

export function movedClock(dataDir: string): MovedClock {
  const file = join(dataDir, "moved-clock.json");
  function saved(): { port: number; ahead: number } {
    for (let reads = 0; reads < READS_AT_MOST; reads += 1) {
      const [line, sameLine] = readFileSync(file, "utf8").split("\n");
      if (line && line === sameLine) return JSON.parse(line);
    }
    throw new Error(`${file} was half-written ${READS_AT_MOST} times in a row`);
  }
  const now = () => Date.now() + (existsSync(file) ? saved().ahead : 0);

  async function answerTo(until: number, options: MoveOptions): Promise<{ reached?: number; failed?: string } | null> {
    const socket = connect({ port: saved().port, host: "127.0.0.1", allowHalfOpen: true, signal: AbortSignal.timeout(MOVE_ENDS_WITHIN_MS) });
    await new Promise<void>((resolve, reject) => { socket.once("connect", resolve).once("error", reject); });
    socket.end(JSON.stringify({ until, ...options }));
    const answer = await text(socket).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ECONNRESET") return "";
      throw error;
    });
    return answer ? JSON.parse(answer) : null;
  }

  async function moveTo(at: number, options: MoveOptions = {}): Promise<void> {
    const answer = await answerTo(at, options);
    if (!answer) throw new Error("the program ended before the move did");
    if (answer.failed) throw new Error(`the clock did not move: ${answer.failed}`);
    if (answer.reached! < at) throw new Error(`the clock stopped ${at - answer.reached!} ms early`);
  }

  async function moveUntilItDies(at: number): Promise<void> {
    const answer = await answerTo(at, {});
    if (answer) throw new Error(`the program outlived the move: ${JSON.stringify(answer)}`);
  }

  async function happensBy(dueAt: number, lateMs: number, check: () => unknown, options: MoveOptions = {}): Promise<void> {
    if (lateMs <= PAST_DUE_MS || lateMs > NO_LATER_THAN_ON_THE_REAL_CLOCK_MS) throw new Error(`${lateMs} ms late is not a limit after a move: more than ${PAST_DUE_MS}, at most ${NO_LATER_THAN_ON_THE_REAL_CLOCK_MS}`);
    if (now() < dueAt + PAST_DUE_MS) await moveTo(dueAt + PAST_DUE_MS, options);
    for (let hasHappened = false; !hasHappened;) {
      try {
        await check();
        hasHappened = true;
      } catch (error) {
        if (now() >= dueAt + lateMs) throw error;
        await wait(ASKS_AGAIN_AFTER_MS);
      }
    }
    const late = now() - dueAt;
    if (late > lateMs) throw new Error(`it happened ${late} ms after it was due, ${lateMs} allowed`);
  }

  return { now, moveTo, moveOn: (ms, options) => moveTo(now() + ms, options), moveUntilItDies, happensBy };
}
