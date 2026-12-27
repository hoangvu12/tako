import { ACTION_KINDS, KINDS_A_READ_ONLY_BOT_MAY_DO } from "../../../packages/shared/action-kinds.ts";
import { toolKind } from "../../../packages/shared/kinds-of.ts";
import { OWN_TOOL_STEP_PATH } from "../permissions/own-tool.ts";
import type { ToolCallContext } from "./agents-call.ts";
import type { HarnessClient, HarnessRequest, Json } from "./agents-client.ts";

export const ROUTES_THAT_DECIDE: ReadonlySet<string> = new Set([
  "/api/internal/run-command", "/api/internal/remote-threads", "/api/internal/mcp-servers", "/api/internal/bot-deletion-requests", "/api/internal/create-bot", "/api/internal/designs",
]);

const goesThroughTheGate = (name: string, args: Json): boolean => {
  const kind = toolKind(`mcp__agents__${name}`, args);
  if (kind === "by what it calls") return false;
  const { asks } = ACTION_KINDS[kind];
  return asks === "checked" || (asks === "never" && !KINDS_A_READ_ONLY_BOT_MAY_DO.has(kind));
};

export function decidedBeforeItsFirstChange(name: string, args: Json, context: ToolCallContext): ToolCallContext {
  if (!goesThroughTheGate(name, args)) return context;
  const { client } = context;
  let asked: ReturnType<HarnessClient["apiResponse"]> | undefined;
  const refusal = async (path: string, init: HarnessRequest = {}) => {
    if ((init.method ?? "GET") === "GET" || ROUTES_THAT_DECIDE.has(path)) return null;
    asked ??= client.apiResponse(OWN_TOOL_STEP_PATH, { method: "POST", body: JSON.stringify({ tool: name, arguments: args }) });
    const answer = await asked;
    return answer.ok ? null : answer;
  };
  return {
    ...context,
    client: {
      apiResponse: async (path, init) => await refusal(path, init) ?? client.apiResponse(path, init),
      api: async (path, init) => {
        const refused = await refusal(path, init);
        if (refused) throw new Error(String(refused.body.error ?? `HTTP ${refused.status}`));
        return client.api(path, init);
      },
    },
  };
}
