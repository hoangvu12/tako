import { resolveAgentsCall } from "../../../packages/shared/agents-tool-names.ts";
import { allowsTool, type ToolScope } from "../../../packages/shared/tool-scope.ts";
import { findAction } from "../action-catalog/index.ts";
import { TOOL_LIMIT_ENV } from "../tool-count-limit.ts";
import { TOOL_SCHEMA_PROFILE_ENV } from "../tool-schema-profile.ts";
import { TOOL_BRIDGE_ENV } from "./agents-bridge.ts";
import { toolCallContextFromEnv } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";
import { agentsMcp, agentsToolList, type AgentsMcpOptions } from "./agents-mcp.ts";
import { AGENTS_DEFER_ENV } from "./agents-mcp-env.ts";
import { sendToolReceipt } from "./agents-timing.ts";
import { commandName, TAKO_ACTION_TOOL, TAKO_CLI_ENV, TAKO_COMMANDS, TAKO_REFUSED_CODE } from "./tako-commands.ts";

const READS_THAT_REACH_OUT: ReadonlySet<string> = new Set(["pairing.list", "mcp.sign-in-status", "setup-import.notes", "web-panel.framing", "limits", "plan-usage"]);

export function takoActionReads(args: Json): boolean {
  if (typeof args.search === "string") return Object.keys(args).length === 1;
  if (typeof args.action !== "string" || args.device !== undefined) return false;
  const action = findAction(args.action);
  return action !== undefined && action.method === "GET" && action.risk === "everyday" && action.personOnly === null && !READS_THAT_REACH_OUT.has(action.id);
}

export interface TakoTurn {
  env: Record<string, string>;
  toolScope?: ToolScope;
}

const record = (value: unknown): value is Json => value !== null && typeof value === "object" && !Array.isArray(value);

export function takoCommandsMcp(turn: TakoTurn, options: AgentsMcpOptions = {}): (frame: Json) => Promise<Json | undefined> {
  const env: Record<string, string> = { ...turn.env, [TAKO_CLI_ENV]: "commands" };
  for (const key of [TOOL_BRIDGE_ENV, AGENTS_DEFER_ENV, TOOL_LIMIT_ENV, TOOL_SCHEMA_PROFILE_ENV]) delete env[key];
  const answer = agentsMcp(env, options);
  const permitted = (name: string, args?: unknown) => allowsTool(turn.toolScope, { kind: "mcp", server: "agents", name }, args);
  const listed = new Set(agentsToolList(env).available.map((tool) => tool.name).filter((name) => permitted(name)));
  const context = toolCallContextFromEnv(env, options.stop);

  function refusal(name: string, args: Json): string | null {
    const runs = resolveAgentsCall(name, args).name;
    if (!listed.has(runs) || !permitted(name, args)) {
      return TAKO_COMMANDS.has(runs)
        ? `${commandName(name)} is not available in this conversation.`
        : `${commandName(name)} is not a tako command: call ${name} from your tool list.`;
    }
    if (runs === TAKO_ACTION_TOOL && !takoActionReads(args)) {
      return "tako tako-action only looks things up: --search, or --action with a read-only Action and no --device. Call the tako_action tool for anything else.";
    }
    return null;
  }

  return async (frame) => {
    if (frame.method === "tools/list") {
      const reply = await answer(frame) as { result?: { tools?: Array<{ name: string }> } } | undefined;
      if (reply?.result?.tools) reply.result.tools = reply.result.tools.filter((tool) => listed.has(tool.name));
      return reply as Json | undefined;
    }
    if (frame.method !== "tools/call") return answer(frame);
    const params = record(frame.params) ? frame.params : {};
    const name = typeof params.name === "string" ? params.name : "";
    const args = record(params.arguments) ? params.arguments : {};
    const refused = refusal(name, args);
    if (!refused) return answer(frame);
    await sendToolReceipt(context, name || "tako", args, Date.now(), { ok: false, error: `tako refused: ${refused}` });
    return { jsonrpc: "2.0", id: frame.id, error: { code: TAKO_REFUSED_CODE, message: refused } };
  };
}
