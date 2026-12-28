import type { ToolCallResult } from "./agents-call.ts";
import type { HarnessClient } from "./agents-client.ts";

export const ASK_ABOUT_BLOCKED_STEP_TOOL = "ask_about_blocked_step";
export const BLOCKED_STEP_PATH = "/api/internal/blocked-steps/ask";

export async function callAskAboutBlockedStepTool(args: Record<string, unknown>, { client }: { client: Pick<HarnessClient, "apiResponse"> }): Promise<ToolCallResult> {
  const { ok, body } = await client.apiResponse(BLOCKED_STEP_PATH, { method: "POST", body: JSON.stringify({ block: args.block }) });
  return ok ? { text: String(body.text) } : { text: String(body.error), isError: true };
}

export const ASK_ABOUT_BLOCKED_STEP_TOOL_DEFINITION = {
  name: ASK_ABOUT_BLOCKED_STEP_TOOL,
  description: "Only after Tako blocked a step of yours: lets the person decide about that step. Then do the same step again, unchanged, and they get its approval card.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: { block: { type: "string", description: "The block's id, from Tako's message." } },
    required: ["block"],
  },
};
