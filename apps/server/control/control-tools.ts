import { z } from "zod";

import type { ToolResult } from "../computers/code-mode/script-tool.ts";
import { HARNESS_CALL_BUDGET_MS } from "../harness-budget.ts";
import { BROWSER_CONTROL_TOOL } from "../browser/control-step.ts";
import { CONTROL_DEFINITION, CONTROL_INPUT, CONTROL_TOOL } from "./control-tool.ts";
import { StepFailed } from "./screen.ts";
import { runStepList, type Listed } from "./step-list.ts";
import { websiteScreen } from "./website.ts";

export interface ControlTurn { threadId: string }

export interface ControlToolsDeps<Turn extends ControlTurn> {
  isOn(): boolean;
  browser(turn: Turn, name: string, args: Record<string, unknown>, signal: AbortSignal): Promise<ToolResult>;
}

const ANSWER_RESERVE_MS = 15_000, MOST_THREADS = 500;
const STAY_BESIDE_IT: ReadonlySet<string> = new Set([
  "agent_browser_screenshot", "agent_browser_hover", "agent_browser_upload", "agent_browser_dialog", "agent_browser_close", "restart_browser",
  "agent_browser_tab_new", "agent_browser_tab_list", "agent_browser_tab_switch", "agent_browser_tab_close",
]);

const refused = (text: string): ToolResult => ({ content: [{ type: "text", text }], isError: true });
const toolsIn = (listed: unknown) => z.object({ tools: z.array(z.looseObject({ name: z.string() })) }).parse(listed).tools;

export function createControlTools<Turn extends ControlTurn>(deps: ControlToolsDeps<Turn>) {
  const listedIn = new Map<string, Listed>();
  return {
    takes: (name: unknown): boolean => name === CONTROL_TOOL && deps.isOn() || name === BROWSER_CONTROL_TOOL,
    browserTools: (listed: unknown): unknown =>
      deps.isOn() ? { tools: [CONTROL_DEFINITION, ...toolsIn(listed).filter(({ name }) => STAY_BESIDE_IT.has(name))] } : listed,
    async call(turn: Turn, name: unknown, args: unknown, signal: AbortSignal): Promise<ToolResult> {
      if (name !== CONTROL_TOOL) return refused(`There is no tool ${String(name)}.`);
      const input = CONTROL_INPUT.safeParse(args);
      if (!input.success) return refused(`${CONTROL_TOOL} ran nothing: ${z.prettifyError(input.error)}`);
      const screen = websiteScreen((name, given) => deps.browser(turn, name, given, signal));
      try {
        const { result, listed } = await runStepList({ screen, steps: input.data.steps, listed: listedIn.get(turn.threadId), signal, budgetMs: HARNESS_CALL_BUDGET_MS - ANSWER_RESERVE_MS });
        listedIn.delete(turn.threadId);
        listedIn.set(turn.threadId, listed);
        if (listedIn.size > MOST_THREADS) listedIn.delete(listedIn.keys().next().value!);
        return result;
      } catch (error) {
        if (error instanceof StepFailed) return { ...refused(error.message), ...(error.endsList ? { endsScript: true as const } : {}) };
        throw error;
      }
    },
  };
}
