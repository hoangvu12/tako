import { textOnlyErrorResult } from "../mcp-error-result.ts";
import { callRunScript, RUN_SCRIPT_DEFINITION, RUN_SCRIPT_TOOL, type OfferedTool, type ToolResult } from "./code-mode/script-tool.ts";
import { windowRecords } from "./window-lines.ts";

/** What the home server knows of a computer: one call goes there, one answer comes back. */
export interface ComputerTarget {
  call(name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<ToolResult>;
}

export interface ComputerTurn { botId: string; threadId: string; generation: string }

export interface ComputerToolsDeps<Turn extends ComputerTurn> {
  desktopTools: readonly OfferedTool[];
  target(turn: Turn): ComputerTarget | null;
  browser(turn: Turn, name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<ToolResult>;
  /** Waits its share for the person or another turn, then says why this call must not run, or null. */
  refusal(turn: Turn, name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<string | null>;
  withSecrets(turn: Turn, args: Record<string, unknown>): Promise<Record<string, unknown>>;
  masked<T>(value: T): T;
  requireActive(turn: Turn): void;
  used(turn: Turn, name: string, args: Record<string, unknown>, result: ToolResult): void;
}

export const NO_COMPUTER = "This turn has no computer, so nothing ran.";
const said = (text: string, more: Partial<ToolResult> = {}): ToolResult => ({ content: [{ type: "text", text }], isError: true, ...more });

export function createComputerTools<Turn extends ComputerTurn>(deps: ComputerToolsDeps<Turn>) {
  async function onComputer(turn: Turn, name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<ToolResult> {
    const target = deps.target(turn);
    if (!target) return said(NO_COMPUTER, { endsScript: true });
    if (!deps.desktopTools.some((tool) => tool.name === name)) return said(`There is no ${name} tool.`);
    const refused = await deps.refusal(turn, name, args, signal);
    deps.requireActive(turn);
    if (refused) return said(refused, { endsScript: true });
    const result = textOnlyErrorResult(deps.masked(await target.call(name, await deps.withSecrets(turn, args), signal)));
    deps.requireActive(turn);
    deps.used(turn, name, args, result);
    return result;
  }

  const step = (turn: Turn) => (name: string, args: Record<string, unknown>, signal: AbortSignal) =>
    name.startsWith("agent_browser_") ? deps.browser(turn, name, args, signal) : onComputer(turn, name, args, signal);

  return {
    list: (): { tools: unknown[] } => ({ tools: [...deps.desktopTools, RUN_SCRIPT_DEFINITION] }),
    async call(turn: Turn, name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<Pick<ToolResult, "content" | "isError">> {
      const result = name === RUN_SCRIPT_TOOL
        ? await callRunScript(args, { desktop: deps.desktopTools, call: step(turn) }, signal)
        : await onComputer(turn, name, args, signal);
      const readsApps = name === "desktop_observe" && args.command !== "skills get";
      const { content, isError } = readsApps ? windowRecords(result) : result;
      return isError ? { content, isError } : { content };
    },
  };
}
