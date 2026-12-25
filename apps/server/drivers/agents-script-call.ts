import { resolveAgentsCall } from "../../../packages/shared/agents-tool-names.ts";
import { allowsTool, type ToolScope } from "../../../packages/shared/tool-scope.ts";
import { findAction } from "../action-catalog/index.ts";
import type { ScriptStep, StepAnswer } from "../computers/code-mode/run-script.ts";
import { callTool, toolCallContextFromEnv } from "./agents-call.ts";
import { availableTools, catalogProfileFromEnv } from "./agents-catalog.ts";
import type { Json } from "./agents-client.ts";
import { SCRIPTABLE_TOOL_NAMES, TAKO_ACTION_TOOL } from "./agents-script-tool.ts";
import { sendToolReceipt } from "./agents-timing.ts";

const READS_THAT_REACH_OUT: ReadonlySet<string> = new Set(["pairing.list", "mcp.sign-in-status", "setup-import.notes", "web-panel.framing", "limits", "plan-usage"]);

export function takoActionReads(args: Json): boolean {
  if (typeof args.search === "string") return Object.keys(args).length === 1;
  if (typeof args.action !== "string" || args.device !== undefined) return false;
  const action = findAction(args.action);
  return action !== undefined && action.method === "GET" && action.risk === "everyday" && action.personOnly === null && !READS_THAT_REACH_OUT.has(action.id);
}

export interface ScriptTurn {
  env: Record<string, string>;
  toolScope?: ToolScope;
}

function refusal({ env, toolScope }: ScriptTurn, name: string, args: Json): string | null {
  const runs = resolveAgentsCall(name, args).name;
  if (!SCRIPTABLE_TOOL_NAMES.has(runs)) return `${name} does not run in a script: call it directly.`;
  if (!availableTools(catalogProfileFromEnv(env)).some((tool) => tool.name === runs) || !allowsTool(toolScope, { kind: "mcp", server: "agents", name }, args)) {
    return `${name} is not available in this conversation.`;
  }
  if (runs === TAKO_ACTION_TOOL && !takoActionReads(args)) {
    return "In a script tako_action only looks things up: search alone, or a read-only action with no device. Call it directly for anything else.";
  }
  return null;
}

export async function callFromScript(turn: ScriptTurn, { command: name, args }: ScriptStep, stop: AbortSignal): Promise<StepAnswer> {
  const context = toolCallContextFromEnv(turn.env, stop), startedAt = Date.now();
  const refused = refusal(turn, name, args);
  if (refused) {
    await sendToolReceipt(context, name, args, startedAt, { ok: false, error: `script refused: ${refused}` });
    return { ends: refused };
  }
  try {
    const { text, isError, structured, waitsForPerson } = await callTool(name, args, context);
    await sendToolReceipt(context, name, args, startedAt, { ok: !isError, error: text });
    if (waitsForPerson) return { ends: text };
    return isError ? { ok: false, error: text } : { ok: true, value: structured ?? text };
  } catch (error) {
    const message = (error as Error).message;
    await sendToolReceipt(context, name, args, startedAt, { ok: false, error: message });
    return { ok: false, error: message };
  }
}
