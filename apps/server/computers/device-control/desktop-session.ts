import { spawn } from "node:child_process";
import { createInterface } from "node:readline";

import { linesToType } from "../../line-break-typing.ts";
import type { ProgramCall } from "./desktop-tools.ts";

export interface DesktopProgram {
  command: string;
  args: string[];
  env: NodeJS.ProcessEnv;
  /** "always" on a computer that is the bots' own, "asked" where a person works too. */
  realMouse: "asked" | "always";
  /** agent-desktop's name for every session of this server, to tell them from the person's own. */
  sessionName: string;
  /** Removes what agent-desktop kept of windows it read in a session that is over. */
  forget(sessionId: string): void;
}

export interface BotCursor { label: string; accent: string }

export type AnswerPart = { type: "text"; text: string } | { type: "image"; data: string; mimeType: string };
export interface DesktopAnswer { content: AnswerPart[]; isError: boolean; structuredContent?: unknown }

interface Frame { id?: number; result?: DesktopAnswer; error?: { message: string } }

const STOPPED_BY_ITSELF = "agent-desktop stopped on that computer.";

function wholeFrame(line: string): Frame | null {
  try { return JSON.parse(line) as Frame; } catch { return null; }
}

interface Refusal { message: string; details?: { kind?: string }; disposition?: { delivery: string } }

export function outcome<T>({ content }: DesktopAnswer): { data?: T; error?: Refusal } {
  const answer = content.find((part) => part.type === "text");
  try { return JSON.parse(answer!.text) as { data?: T; error?: Refusal }; } catch { return {}; }
}

export const inWords = (text: string): DesktopAnswer => ({ content: [{ type: "text", text }], isError: true });

type ToolServer = ReturnType<typeof openServer>;

function openServer(program: DesktopProgram, flags: string[] = []) {
  const child = spawn(program.command, [...program.args, "mcp", ...flags], { env: program.env, stdio: ["pipe", "pipe", "ignore"], windowsHide: true });
  const waiting = new Map<number, (frame: Frame | null) => void>();
  let nextId = 1;
  let ended = false;
  const send = (frame: object) => { child.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", ...frame })}\n`); };
  const end = () => {
    ended = true;
    for (const settle of waiting.values()) settle(null);
  };
  const gone = new Promise<void>((resolve) => {
    for (const event of ["error", "exit"]) child.once(event, () => { end(); resolve(); });
  });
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
    finish: () => {
      child.stdin.end();
      return gone;
    },
  };
}

const nothingHappened = ({ error }: { error?: Refusal }) => error?.disposition?.delivery === "not_delivered";

/** On Windows agent-desktop 1.4.1 types with the real keyboard only into a field that already has the focus. */
async function typeInFocus(server: ToolServer, args: ProgramCall["arguments"], signal: AbortSignal): Promise<DesktopAnswer> {
  const atOnce = await server.call("desktop_type", args, signal);
  if (!nothingHappened(outcome(atOnce))) return atOnce;
  const focused = await server.call("desktop_focus", { ref_id: args.ref_id }, signal);
  return focused.isError ? atOnce : server.call("desktop_type", args, signal);
}

/** With the real keyboard agent-desktop 1.4.1 types a line break as Return, which sends a message in most chat apps. */
async function typeAsOneDraft(server: ToolServer, field: ProgramCall["arguments"], lines: readonly string[], signal: AbortSignal): Promise<DesktopAnswer> {
  let answer = lines[0] ? null : await server.call("desktop_focus", { ref_id: field.ref_id }, signal);
  for (const [typed, line] of lines.entries()) {
    if (typed) answer = await server.call("desktop_press", { combo: "shift+return" }, signal);
    if (line && !answer?.isError) answer = await typeInFocus(server, { ...field, text: line }, signal);
    if (answer?.isError) return typed ? { ...answer, content: [{ type: "text", text: `Only ${typed} of ${lines.length} lines were typed.` }, ...answer.content] } : answer;
  }
  return answer!;
}

const POINTED_OR_PRESSED = ["desktop_click", "desktop_right_click", "desktop_scroll"];

/** In a Chromium window agent-desktop 1.4.1 can't prove what lies on top, so its mouse refuses every element there. Accessibility reaches them. */
async function pointOrPress(mouse: ToolServer, accessibility: () => ToolServer, name: string, args: ProgramCall["arguments"], signal: AbortSignal): Promise<DesktopAnswer> {
  const atOnce = await mouse.call(name, { ...args, timeout_ms: 0 }, signal);
  const refused = outcome(atOnce);
  if (!nothingHappened(refused)) return atOnce;
  if (refused.error?.details?.kind !== "hit_test_unproven") return mouse.call(name, args, signal);
  const pressed = await accessibility().call(name, args, signal);
  return nothingHappened(outcome(pressed)) ? atOnce : pressed;
}

export type DesktopSession = ReturnType<typeof openDesktopSession>;

/** One agent-desktop session. `--headed` counts for a whole tool server in 1.4.1, so where the real mouse and keyboard are
 * asked for per call they get a second server in the same session, where the first one's refs are valid. */
export function openDesktopSession(program: DesktopProgram, cursor?: BotCursor) {
  const always = program.realMouse === "always";
  const first = openServer(program, always ? ["--headed"] : []);
  let headed = always ? first : undefined;
  let headless = always ? undefined : first;
  const started = (async () => {
    const { data: opened, error } = outcome<{ session_id: string }>(await first.call("desktop_session_start", { name: program.sessionName, no_trace: true }));
    if (!opened) throw new Error(error?.message ?? STOPPED_BY_ITSELF);
    if (cursor) await first.call("desktop_cursor_overlay_enable", { ...cursor });
    return opened.session_id;
  })();
  started.catch(() => {});

  return {
    id: started,
    reachThrough(current: DesktopProgram): void { program = current; },
    async call({ name, arguments: args, headed: realMouse }: ProgramCall, signal: AbortSignal): Promise<DesktopAnswer> {
      const session = await started;
      const accessibility = () => headless ??= openServer(program, [`--session=${session}`]);
      if (!realMouse && !always) return accessibility().call(name, args, signal);
      headed ??= openServer(program, ["--headed", `--session=${session}`]);
      if (always && POINTED_OR_PRESSED.includes(name)) return pointOrPress(headed, accessibility, name, args, signal);
      if (name !== "desktop_type") return headed.call(name, args, signal);
      const lines = typeof args.text === "string" ? linesToType(args.text) : null;
      return lines ? typeAsOneDraft(headed, args, lines, signal) : typeInFocus(headed, args, signal);
    },
    async close(): Promise<void> {
      const session = await started.catch(() => null);
      if (session) await first.call("desktop_session_end", {}).catch(() => {});
      await Promise.all([first, headed, headless].map((server) => server?.finish()));
      if (session) program.forget(session);
    },
  };
}
