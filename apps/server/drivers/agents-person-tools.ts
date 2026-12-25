import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const PERSON_TOOL_NAMES: ReadonlySet<string> = new Set(["message_person"]);

export async function callPersonTool(_name: string, args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const message = typeof args.message === "string" ? args.message.trim() : "";
  if (args.to) return { text: "message_person reaches only the person you work for. Leave out to.", isError: true };
  if (!message) return { text: "message_person needs message.", isError: true };
  const { ok, body } = await context.client.apiResponse("/api/internal/people/message", { method: "POST", body: JSON.stringify({ message }) });
  return ok ? { text: String(body.text ?? "Passed on.") } : { text: String(body.error ?? "The message could not be passed on. Try again shortly."), isError: true };
}

export const PERSON_TOOL_DEFINITIONS = [
  {
    name: "message_person",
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
