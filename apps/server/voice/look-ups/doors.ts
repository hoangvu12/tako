import { allowsTool } from "../../../../packages/shared/tool-scope.ts";
import { LOOK_UP_AGENT_TOOL_NAMES } from "../../agent-tool-policy.ts";
import type { AppToolResult } from "../../app-door/tools.ts";
import { callTool, toolCallContextFromEnv } from "../../drivers/agents-call.ts";
import { availableTools, catalogProfileFromEnv } from "../../drivers/agents-catalog.ts";
import type { EmailToolResult } from "../../email/tools.ts";

type Arguments = Record<string, unknown>;

export interface ListedTool {
  name: string;
  description: string;
  inputSchema: unknown;
}

export interface ReadingDoor<Call> {
  tools: readonly ListedTool[];
  call(name: string, args: Arguments, from: { call: Call; signal: AbortSignal }): Promise<string>;
}

export interface Pass {
  env: Record<string, string>;
  end(): void;
}

const mayUse = (scope: unknown, server: string, name: string, args?: Arguments) => allowsTool(scope, { kind: "mcp", server, name }, args);

export function agentsDoor<Call>({ env, scope, pass }: { env: Record<string, string>; scope: unknown; pass(call: Call): Pass }): ReadingDoor<Call> {
  const profile = { ...catalogProfileFromEnv(env), nativeWeb: false, pageReader: true };
  return {
    tools: availableTools(profile).filter(({ name }) => LOOK_UP_AGENT_TOOL_NAMES.has(name) && mayUse(scope, "agents", name)),
    async call(name, args, { call, signal }) {
      if (!mayUse(scope, "agents", name, args)) return "This bot may not look that up.";
      const { env: own, end } = pass(call);
      try { return (await callTool(name, args, toolCallContextFromEnv(own, signal))).text; }
      finally { end(); }
    },
  };
}

type Served = { tools: unknown[] } | AppToolResult | EmailToolResult;

export const servedDoor = ({ server, scope, tools }: { server: string; scope: unknown; tools: readonly ListedTool[] }, serve: (request: { method: "tools/call"; params: { name: string; arguments: Arguments } }, signal: AbortSignal) => Promise<Served>): ReadingDoor<unknown> => ({
  tools: tools.filter(({ name }) => mayUse(scope, server, name)),
  async call(name, args, { signal }) {
    const answer = await serve({ method: "tools/call", params: { name, arguments: args } }, signal);
    return "content" in answer ? answer.content.map(({ text }) => text).join("\n") : "";
  },
});
