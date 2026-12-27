import { PASS, type RouteHandler } from "../routes/table.ts";
import { OWN_TOOL_STEP_PATH } from "./own-tool.ts";

export function createOwnToolStepRoute(deps: { gate(tool: string, args: Record<string, unknown>): Promise<string | null>; readBody(): Promise<Record<string, unknown>> }): RouteHandler {
  return async ({ method, path, res, json }) => {
    if (method !== "POST" || path !== OWN_TOOL_STEP_PATH) return PASS;
    const { tool, arguments: args } = await deps.readBody();
    const refused = await deps.gate(String(tool), (args ?? {}) as Record<string, unknown>);
    return refused ? json(res, 403, { error: refused }) : json(res, 200, {});
  };
}
