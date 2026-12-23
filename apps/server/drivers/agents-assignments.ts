import type { Json } from "./agents-client.ts";
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";

export const ASSIGNMENT_CONTROL_TOOL = "assignment_control";

export const ASSIGNMENT_CONTROL_DEFINITION = {
  name: ASSIGNMENT_CONTROL_TOOL,
  description: "Read, restart or cancel a job you gave another bot, or one under it. read: its chat, newest first; view activity adds steps; older: before; from the start: after -1. restart: stops its running turn and reruns it with message. cancel: stops it and everything it started, tells it message as why; nothing comes back. To add something to it, use coordinate_bots with its id. Told to run fewer: cancel the extras, start no replacement.",
  inputSchema: { type: "object", additionalProperties: false, properties: {
    id: { type: "string" },
    action: { type: "string", enum: ["read", "restart", "cancel"] },
    message: { type: "string" },
    view: { type: "string", enum: ["messages", "activity"] },
    before: { type: "integer", minimum: 0 },
    after: { type: "integer", minimum: -1 },
  }, required: ["id", "action"] },
};

export async function callAssignmentControl(args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const { ok, body } = await context.client.apiResponse("/api/internal/assignment-control", { method: "POST", body: JSON.stringify(args) });
  return ok ? { text: String(body.text ?? "") } : { text: String(body.error ?? "That did not go through."), isError: true };
}
