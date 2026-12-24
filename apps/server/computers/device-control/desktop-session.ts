import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

import type { ProgramCall } from "./desktop-tools.ts";

export interface DesktopProgram {
  command: string;
  args: string[];
  env: NodeJS.ProcessEnv;
  /** Where agent-desktop writes what it read from windows, for this server alone. */
  stateDir: string;
}

export type AnswerPart = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
export interface DesktopAnswer { content: AnswerPart[]; isError: boolean }

interface Frame { id?: number; result?: DesktopAnswer; error?: { message: string } }

const STOPPED_BY_ITSELF = "agent-desktop stopped on that computer.";

function wholeFrame(line: string): Frame | null {
  try { return JSON.parse(line) as Frame; } catch { return null; }
}

const outcome = <T>({ content: [answer] }: DesktopAnswer) => JSON.parse(answer?.type === "text" ? answer.text : "{}") as { data?: T; error?: { message: string } };

export const inWords = (text: string): DesktopAnswer => ({ content: [{ type: "text", text }], isError: true });

function openServer(program: DesktopProgram, flags: string[] = []) {
  const child = spawn(program.command, [...program.args, "mcp", ...flags], { env: { ...program.env, AGENT_DESKTOP_HOME: program.stateDir }, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
  const waiting = new Map<number, (frame: Frame | null) => void>();
  let nextId = 1;
  let ended = false;
  const send = (frame: object) => { child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...frame })}\n`); };
  const end = () => {
    ended = true;
    for (const settle of waiting.values()) settle(null);
  };
  child.once("error", end);
  child.once("exit", end);
  child.stdin.on("error", () => {});
  createInterface({ input: child.stdout }).on("line", (line) => {
    const frame = wholeFrame(line);
    if (frame) waiting.get(frame.id!)?.(frame);
  });
  send({ id: 0, method: "initialize", params: { protocolVersion: "2024-11-05", capabilities: {}, clientInfo: { name: "tako", version: "1" } } });
  send({ method: "notifications/initialized" });

  return {
    call: (name: string, args: object, signal?: AbortSignal) => new Promise<DesktopAnswer>((resolve, reject) => {
      if (signal?.aborted) return reject(signal.reason);
      if (ended) return reject(new Error(STOPPED_BY_ITSELF));
      const id = nextId++;
      const forget = () => {
        waiting.delete(id);
        signal?.removeEventListener("abort", cancel);
      };
      const cancel = () => {
        forget();
        send({ method: "notifications/cancelled", params: { requestId: id } });
        reject(signal!.reason);
      };
      waiting.set(id, (frame) => {
        forget();
        if (!frame) return reject(new Error(STOPPED_BY_ITSELF));
        const { result, error } = frame;
        resolve(result ? { content: result.content, isError: result.isError } : inWords(error!.message));
      });
      signal?.addEventListener("abort", cancel, { once: true });
      send({ id, method: "tools/call", params: { name, arguments: args } });
    }),
    finish: () => child.stdin.end(),
  };
}

export type DesktopSession = ReturnType<typeof openDesktopSession>;

/** One agent-desktop session with the bot's name on its cursor. `--headed` counts for a whole tool server in 1.4.1, so the
 * real mouse and keyboard get a second server in the same session, where the first one's refs are valid. Where 1.4.1 can't
 * draw the cursor, every action waits about 3 s for it as long as it is on. */
export function openDesktopSession(program: DesktopProgram, bot: string) {
  const background = openServer(program);
  let headed: ReturnType<typeof openServer> | undefined;
  const started = (async () => {
    const { data: opened, error } = outcome<{ session_id: string }>(await background.call("desktop_session_start", { no_trace: true }));
    if (!opened) throw new Error(error?.message ?? STOPPED_BY_ITSELF);
    const { data: cursor } = outcome<{ rendered: boolean }>(await background.call("desktop_cursor_overlay_enable", { label: bot }));
    if (!cursor?.rendered) await background.call("desktop_cursor_overlay_disable", {});
    return opened.session_id;
  })();
  started.catch(() => {});

  return {
    async call({ name, arguments: args, headed: realMouse }: ProgramCall, signal: AbortSignal): Promise<DesktopAnswer> {
      const session = await started;
      if (!realMouse) return background.call(name, args, signal);
      headed ??= openServer(program, ["--headed", `--session=${session}`]);
      return headed.call(name, args, signal);
    },
    async close(): Promise<void> {
      headed?.finish();
      await started
        .then(() => background.call("desktop_session_end", {}))
        .then(() => background.call("desktop_session_gc", { ended: true }))
        .catch(() => {});
      background.finish();
    },
  };
}
