import { existsSync, readFileSync } from "node:fs";
import { connect } from "node:net";
import { join } from "node:path";
import { text } from "node:stream/consumers";

export const MOVED_CLOCK = { TAKO_TEST_MOVED_CLOCK: "1" };
const MOVE_ENDS_WITHIN_MS = 60_000;

interface MoveOptions { mayCallsStayOpen?: boolean }

export interface MovedClock {
  now(): number;
  moveTo(at: number, options?: MoveOptions): Promise<void>;
  moveOn(ms: number, options?: MoveOptions): Promise<void>;
  moveUntilItDies(at: number): Promise<void>;
}

export function movedClock(dataDir: string): MovedClock {
  const file = join(dataDir, "moved-clock.json");
  const saved = (): { port: number; ahead: number } => JSON.parse(readFileSync(file, "utf8"));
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

  return { now, moveTo, moveOn: (ms, options) => moveTo(now() + ms, options), moveUntilItDies };
}
