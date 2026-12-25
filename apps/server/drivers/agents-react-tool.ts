import { BOT_REACTIONS } from "../../../packages/shared/reactions.ts";
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import { postTool } from "./agents-client.ts";

export const REACT_TOOL = "react";
const BOT_REACT_PATH = "/api/internal/react";

export function callReactTool(args: Record<string, unknown>, context: ToolCallContext): Promise<ToolCallResult> {
  return postTool(context.client, BOT_REACT_PATH, { emoji: args.emoji, ...(args.message_id !== undefined ? { message_id: args.message_id } : {}) }, "The reaction did not go through.");
}

export const REACT_TOOL_DEFINITION = {
  name: REACT_TOOL,
  description:
    "One emoji on the person's message, as a person would tap one: thanks, good news, a joke. Never in place of a reply, result or confirmation they need, nor beside a message saying the same. One per message.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      emoji: { type: "string", enum: [...BOT_REACTIONS] },
      message_id: { type: "string", description: "Omit for their latest message; else an id from a session_search hit in this chat. Other ids are refused." },
      end_turn: { type: "boolean", description: "true when the reaction is your whole reply: it ends the turn right there." },
    },
    required: ["emoji"],
  },
};
