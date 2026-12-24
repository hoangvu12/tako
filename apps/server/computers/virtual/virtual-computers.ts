import { plainComputerFailure } from "../../../../packages/shared/computer-unreachable.ts";
import { HARNESS_CALL_BUDGET_MS } from "../../harness-budget.ts";
import { harnessMcpTokenEnv } from "../../harness-mcp-token.ts";
import { AGENTS_NODE_FLAG, SPAWNED_PROXIES } from "../../proxy-paths.ts";
import { trail, trailError } from "../../trail.ts";
import type { ComputerTarget } from "../computer-tools.ts";
import { inWords, openDesktopSession, type DesktopProgram, type DesktopSession } from "../device-control/desktop-session.ts";
import { programCall, type DesktopTool } from "../device-control/desktop-tools.ts";
import { pointerOf, type BotPointer } from "./bot-pointer.ts";

const CALL_LIMIT_MS = HARNESS_CALL_BUDGET_MS - 20_000;
const KEPT_MS = 5 * 60_000;
const LOOK_FIRST = "Part of it may have happened: look at the screen before you repeat it.";
const STILL_STARTING = "The computer is still starting. Call the tool again in a moment; nothing ran yet.";

export interface AwakeComputer {
  /** Another one after the desktop restarted or the bot got another screen, where an older session is gone. */
  id: string;
  program: DesktopProgram;
}

export interface VirtualTurn {
  awake(): AwakeComputer | null;
  /** Wakes the computer, or joins its wake. */
  wake(): Promise<AwakeComputer>;
  /** Where the bot's mouse is on that screen, for whoever watches it. */
  pointed(pointer: BotPointer): void;
}

export interface TurnOwner { threadId: string; generation: string }

interface OpenTurn { generation: string; turn: VirtualTurn; wake?: { done: Promise<AwakeComputer>; deadline: number } }

class StillStarting extends Error {}

function within<T>(work: Promise<T>, deadline: number, signal?: AbortSignal): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  let cancel = () => {};
  const cut = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new StillStarting(STILL_STARTING)), Math.max(0, deadline - Date.now()));
    cancel = () => reject(signal!.reason);
    if (signal?.aborted) cancel();
    signal?.addEventListener("abort", cancel, { once: true });
  });
  return Promise.race([work, cut]).finally(() => {
    clearTimeout(timer);
    signal?.removeEventListener("abort", cancel);
  });
}

/** What an engine mounts as its computer: the harness proxy, holding only the turn's capability. */
export function computerServerSpec(token: string, port: number) {
  return {
    command: process.execPath, args: [SPAWNED_PROXIES.harnessMcp, "computer"], platform: "linux" as const,
    env: { ...AGENTS_NODE_FLAG, [harnessMcpTokenEnv("computer")]: token, DUSK_HARNESS_URL: `http://127.0.0.1:${port}` },
  };
}

/** The bots' own computers (a cloud computer, a team's, a Local VM) as the target of a turn's computer calls. */
export function createVirtualComputers({ budgetMs = HARNESS_CALL_BUDGET_MS }: { budgetMs?: number } = {}) {
  const turns = new Map<string, OpenTurn>();
  const sessions = new Map<string, { session: DesktopSession; idle: NodeJS.Timeout }>();

  const turnOf = ({ threadId, generation }: TurnOwner) => {
    const open = turns.get(threadId);
    return open?.generation === generation ? open : undefined;
  };

  function endSession(key: string): void {
    const open = sessions.get(key);
    if (!open) return;
    sessions.delete(key);
    clearTimeout(open.idle);
    void open.session.close();
  }

  function sessionFor(key: string, program: DesktopProgram): DesktopSession {
    const open = sessions.get(key) ?? { session: openDesktopSession(program), idle: setTimeout(() => endSession(key), KEPT_MS).unref() };
    sessions.set(key, open);
    open.idle.refresh();
    return open.session;
  }

  function wakeOnce(thread: string, open: OpenTurn): { done: Promise<AwakeComputer>; deadline: number } {
    if (open.wake) return open.wake;
    const startedAt = Date.now();
    trail("computer.wake", { thread, why: "turn" });
    const done = open.turn.wake().then((computer) => {
      trail("computer.awake", { thread, ms: Date.now() - startedAt });
      return computer;
    }, (error: unknown) => {
      trailError("computer.wake-failed", error, { thread, ms: Date.now() - startedAt });
      open.wake = undefined;
      throw error;
    });
    open.wake = { done, deadline: startedAt + budgetMs };
    return open.wake;
  }

  async function awake(thread: string, open: OpenTurn, signal?: AbortSignal): Promise<AwakeComputer> {
    const computer = open.turn.awake();
    if (computer) return computer;
    const { done, deadline } = wakeOnce(thread, open);
    return within(done, deadline, signal);
  }

  async function started(owner: TurnOwner, open: OpenTurn, signal: AbortSignal): Promise<{ computer: AwakeComputer } | { whyNot: string }> {
    try {
      return { computer: await awake(owner.threadId, open, signal) };
    } catch (error) {
      if (signal.aborted) return { whyNot: "Stopped before it began. Nothing happened." };
      if (error instanceof StillStarting) return { whyNot: error.message };
      return { whyNot: `The computer could not be started: ${plainComputerFailure(error instanceof Error ? error.message : String(error))}` };
    }
  }

  async function call(owner: TurnOwner, open: OpenTurn, tool: DesktopTool, args: Record<string, unknown>, signal: AbortSignal) {
    const asked = programCall(tool, args);
    if ("refused" in asked) return inWords(asked.refused);
    const start = await started(owner, open, signal);
    if ("whyNot" in start) return inWords(start.whyNot);
    const { computer } = start;
    if (turnOf(owner) !== open) return inWords("This turn ended before the computer was ready, so nothing ran.");
    const key = `${owner.threadId}:${computer.id}`;
    const session = sessionFor(key, computer.program);
    try {
      const limit = AbortSignal.any([signal, AbortSignal.timeout(CALL_LIMIT_MS)]);
      const answer = session.call(asked, limit);
      pointerOf(asked, answer, (ref) => session.call({ name: "desktop_get", arguments: { ref_id: ref, property: "bounds" }, headed: false }, limit))
        .then((pointer) => { if (pointer) open.turn.pointed(pointer); }, () => {});
      return await answer;
    } catch (error) {
      if (signal.aborted) return inWords(`Stopped. ${LOOK_FIRST}`);
      if (error instanceof DOMException && error.name === "TimeoutError") return inWords(`Stopped after ${CALL_LIMIT_MS / 1_000} seconds. ${LOOK_FIRST}`);
      endSession(key);
      return inWords(`${error instanceof Error ? error.message : String(error)} ${LOOK_FIRST}`);
    }
  }

  return {
    open({ threadId, generation }: TurnOwner, turn: VirtualTurn): void {
      turns.set(threadId, { generation, turn });
    },
    close(owner: TurnOwner): void {
      if (turnOf(owner)) turns.delete(owner.threadId);
    },
    asleep(owner: TurnOwner): boolean {
      return turnOf(owner)?.turn.awake() === null;
    },
    /** Starts the turn's computer when it sleeps, or joins its start: why a call can't run on it yet, or null. */
    async whyNotAwake(owner: TurnOwner, signal: AbortSignal): Promise<string | null> {
      const open = turnOf(owner);
      if (!open) return null;
      const start = await started(owner, open, signal);
      return "whyNot" in start ? start.whyNot : null;
    },
    async wake(owner: TurnOwner): Promise<void> {
      const open = turnOf(owner);
      if (!open) throw Object.assign(new Error("This turn has no computer."), { status: 409 });
      await awake(owner.threadId, open);
    },
    target(owner: TurnOwner): ComputerTarget | null {
      const open = turnOf(owner);
      return open ? { call: (name, args, signal) => call(owner, open, name as DesktopTool, args, signal) } : null;
    },
  };
}
