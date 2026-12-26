import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import { postTool, type Json } from "./agents-client.ts";

export const PERSON_TOOL = "message_person";

export async function callPersonTool(args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const message = typeof args.message === "string" ? args.message.trim() : "";
  if (args.to) return { text: "message_person reaches only the person you work for. Leave out to.", isError: true };
  if (!message) return { text: "message_person needs message.", isError: true };
  return postTool(context.client, "/api/internal/people/message", { message }, "The message could not be passed on. Try again shortly.", "Passed on.");
}

export const PERSON_TOOL_DEFINITIONS = [
  {
    name: PERSON_TOOL,
    description: "Put a message in the person's Inbox and notify them: news they may miss here, or something you were asked to tell them. Only what you write goes, at most 10 an hour per conversation; their answer comes back here. Not for a reply in this chat (send_message).",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        message: { type: "string", maxLength: 2000, description: "Complete on its own." },
      },
      required: ["message"],
    },
  },
];
