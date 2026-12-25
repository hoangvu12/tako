// The "agents" MCP server's answers (JSON-RPC 2.0, no MCP SDK), every tool routed through the harness. `env` is what the
// harness sets for it (see agents-proxy.ts): the stdio proxy an engine starts and the HTTP endpoint an engine reaches
// both answer through it.
import { resolveAgentsCall } from "../../../packages/shared/agents-tool-names.ts";
import { BRIDGE_HOT_TOOL_NAMES, TOOL_BRIDGE_ENV, createToolBridge } from "./agents-bridge.ts";
import { AGENTS_DEFER_ENV } from "./agents-mcp-env.ts";
import { availableTools, catalogProfileFromEnv } from "./agents-catalog.ts";
import { callTool, capResult, toolCallContextFromEnv, type McpImage } from "./agents-call.ts";
import { DEVICE_INSTRUCTIONS } from "./agents-device-tools.ts";
import { sendToolReceipt } from "./agents-timing.ts";
import { TAKO_SCRIPT_TOOL } from "./tako-commands.ts";
import type { Json } from "./agents-client.ts";
import { fitToolListResult } from "../mcp-tool-schema.ts";
import { capToolListResult, toolLimitFromEnv } from "../tool-count-limit.ts";
import { withNextStep } from "../tool-next-step.ts";
import { toolSchemaProfileFromEnv } from "../tool-schema-profile.ts";

/** Claude Code reads this per tool; false keeps one tool of an always-loaded server behind tool search. */
const ALWAYS_LOAD_META = "anthropic/alwaysLoad";

/** What the agents server lists for `env`, before any tool limit. */
export function agentsToolList(env: NodeJS.ProcessEnv) {
  const available = availableTools(catalogProfileFromEnv(env));
  const bridge = env[TOOL_BRIDGE_ENV] === "1" ? createToolBridge(available) : undefined;
  const listed = bridge ? bridge.listed : env[AGENTS_DEFER_ENV] === "1"
    ? available.map((tool) => BRIDGE_HOT_TOOL_NAMES.has(tool.name) || tool.name === TAKO_SCRIPT_TOOL ? tool : { ...tool, _meta: { [ALWAYS_LOAD_META]: false } })
    : available;
  return { available, bridge, listed };
}

export interface AgentsMcpOptions {
  stop?: AbortSignal;
  wholeResults?: boolean;
}

export function agentsMcp(env: NodeJS.ProcessEnv, { stop, wholeResults = false }: AgentsMcpOptions = {}): (msg: Json) => Promise<Json | undefined> {
  const { available, bridge, listed } = agentsToolList(env);
  const limit = toolLimitFromEnv(env);
  const schemaProfile = toolSchemaProfileFromEnv(env);
  const log = (line: string) => console.warn(`[agents] ${line}`);
  const context = toolCallContextFromEnv(env, stop);
  const ok = (id: unknown, result: unknown): Json => ({ jsonrpc: "2.0", id, result } as Json);
  const rpcErr = (id: unknown, code: number, message: string): Json => ({ jsonrpc: "2.0", id, error: { code, message } } as Json);
  const textResult = (id: unknown, text: string, isError = false, more: Json = {}, images: McpImage[] = []) =>
    ok(id, { content: [{ type: "text", text }, ...images], isError, ...more });
  const fitted = async (text: string, force = false) => wholeResults ? text : capResult(text, context, force);
  const answersCommands = catalogProfileFromEnv(env).takoCli === "commands";
  return async (msg) => {
    const id = msg.id;
    const method = msg.method as string | undefined;
    if (!method) return undefined;
    const params = (msg.params ?? {}) as Json;
    switch (method) {
      case "initialize":
        return ok(id, {
          protocolVersion: (params.protocolVersion as string) ?? "2024-11-05",
          capabilities: { tools: {} },
          serverInfo: { name: "duskbot-agents", version: "0.1.0" },
          ...(catalogProfileFromEnv(env).devices ? { instructions: DEVICE_INSTRUCTIONS } : {}),
        });
      case "notifications/initialized":
      case "notifications/cancelled":
        return undefined;
      case "ping":
        return ok(id, {});
      case "tools/list":
        return ok(id, capToolListResult(fitToolListResult({ tools: listed }, schemaProfile, log), limit, log));
      case "tools/call": {
        const called = { name: params.name as string, arguments: (params.arguments ?? {}) as Json };
        // Security: past the bridge a use_tool call is a direct call: same unknown-tool check, callTool and result bounds.
        const bridged = bridge ? await bridge.route(called.name, called.arguments) : undefined;
        if (bridged && "answer" in bridged) return textResult(id, bridged.answer.text, bridged.answer.isError);
        const { name, arguments: args } = bridged ?? called;
        // An alias runs only where the tool it names is listed: never a way to a tool this turn was not given.
        const runs = resolveAgentsCall(name, args).name;
        if (!available.some((t) => t.name === runs)) {
          // A name written into use_tool fails the call, not the protocol: the chat runtime ends a turn on a protocol error.
          const unknown = `Unknown tool: ${name}`;
          return bridged ? textResult(id, unknown, true) : rpcErr(id, -32602, unknown);
        }
        const startedAt = Date.now();
        try {
          const { text, isError, images, structured, waitsForPerson } = await callTool(name, args, context);
          await sendToolReceipt(context, name, args, startedAt, { ok: !isError, error: text });
          const shown = await fitted(text, !isError && bridged?.writeToFile === true);
          const more = answersCommands && !isError ? { ...(structured ? { structuredContent: structured } : {}), ...(waitsForPerson ? { waitsForPerson } : {}) } : {};
          return textResult(id, isError ? withNextStep(shown) : shown, isError, more, images);
        } catch (e) {
          await sendToolReceipt(context, name, args, startedAt, { ok: false, error: (e as Error).message });
          return textResult(id, withNextStep(await fitted((e as Error).message)), true);
        }
      }
      default:
        return id !== undefined ? rpcErr(id, -32601, `Method not found: ${method}`) : undefined;
    }
  };
}
