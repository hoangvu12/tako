import { callRunScript, RUN_SCRIPT_DEFINITION, RUN_SCRIPT_TOOL, type OfferedTool, type ToolResult } from "./code-mode/script-tool.ts";
import { payingWith } from "../paying-step.ts";
import type { Payment } from "../purchase-gate.ts";
import { windowRecords } from "./window-lines.ts";

export interface ComputerTarget {
  call(name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<ToolResult>;
}

export interface ComputerTurn { botId: string; threadId: string; generation: string }

export interface ComputerToolsDeps<Turn extends ComputerTurn> {
  desktopTools: readonly OfferedTool[];
  target(turn: Turn): ComputerTarget | null;
  whyNoTarget(turn: Turn): string;
  browser(turn: Turn, name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<ToolResult>;
  mayAct(turn: Turn, name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<{ refusal: string } | { payment?: Payment }>;
  withSecrets(turn: Turn, args: Record<string, unknown>): Promise<Record<string, unknown>>;
  masked<T>(value: T): T;
  requireActive(turn: Turn): void;
  used(turn: Turn, name: string, args: Record<string, unknown>, result: ToolResult): void;
}

export const NO_COMPUTER = "This turn has no computer, so nothing ran.";
const MOVED_ON = "You picked another computer, so the script was stopped.";
const said = (text: string, more: Partial<ToolResult> = {}): ToolResult => ({ content: [{ type: "text", text }], isError: true, ...more });

export function createComputerTools<Turn extends ComputerTurn>(deps: ComputerToolsDeps<Turn>) {
  const scripts = new Set<{ threadId: string; end: AbortController }>();

  async function onComputer(turn: Turn, name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<ToolResult> {
    const target = deps.target(turn);
    if (!target) return said(deps.whyNoTarget(turn), { endsScript: true });
    if (!deps.desktopTools.some((tool) => tool.name === name)) return said(`There is no ${name} tool.`);
    const gate = await deps.mayAct(turn, name, args, signal);
    deps.requireActive(turn);
    if ("refusal" in gate) return said(gate.refusal, { endsScript: true });
    const given = await deps.withSecrets(turn, args);
    const result = deps.masked(await payingWith(gate.payment, name, () => target.call(name, given, signal)));
    deps.requireActive(turn);
    deps.used(turn, name, args, result);
    return result;
  }

  const step = (turn: Turn) => (name: string, args: Record<string, unknown>, signal: AbortSignal) =>
    name.startsWith("agent_browser_") ? deps.browser(turn, name, args, signal) : onComputer(turn, name, args, signal);

  async function script(turn: Turn, args: Record<string, unknown>, signal: AbortSignal): Promise<ToolResult> {
    const running = { threadId: turn.threadId, end: new AbortController() };
    scripts.add(running);
    try {
      return await callRunScript(args, { desktop: deps.desktopTools, call: step(turn) }, AbortSignal.any([signal, running.end.signal]));
    } finally {
      scripts.delete(running);
    }
  }

  return {
    onComputer,
    list: (): { tools: unknown[] } => ({ tools: [...deps.desktopTools, RUN_SCRIPT_DEFINITION] }),
    async call(turn: Turn, name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<Pick<ToolResult, "content" | "isError">> {
      const result = await (name === RUN_SCRIPT_TOOL ? script(turn, args, signal) : onComputer(turn, name, args, signal));
      const readsApps = name === "desktop_observe" && args.command !== "skills get";
      const { content, isError } = readsApps ? windowRecords(result) : result;
      return isError ? { content, isError } : { content };
    },
    endScripts(threadId: string): void {
      for (const running of scripts) if (running.threadId === threadId) running.end.abort(MOVED_ON);
    },
  };
}
