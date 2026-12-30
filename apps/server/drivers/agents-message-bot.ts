import { PEER_MESSAGE_MAX } from "../peer-brief.ts";
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const MESSAGE_BOT_TOOL = "message_bot";

export const MESSAGE_BOT_DEFINITION = {
  name: MESSAGE_BOT_TOOL,
  description: "Write to another bot, straight into its one chat. It works with its own model, tools and permissions and knows only what you write. Its answer comes into this chat as a message and starts you by itself: end your turn, don't wait or check. To change or stop what you asked for, write again. Only its answer proves it did anything. A message carries no code: name the repository and the branch.",
  inputSchema: { type: "object", additionalProperties: false, properties: {
    bot: { type: "string", minLength: 1, maxLength: 128, description: "Its id or unique name." },
    message: { type: "string", minLength: 1, maxLength: PEER_MESSAGE_MAX, description: "Standing alone: the goal, what is already done or found (facts, links, constraints), and what you need back." },
    act: { type: "boolean", description: "true: it should do or answer something, or you answer what it asked. false: just news; it wakes nobody and is read the next time that bot works." },
    files: { type: "array", maxItems: 10, items: { type: "string", minLength: 1 }, description: "Full paths of files it needs; it gets its own copies." },
  }, required: ["bot", "message", "act"] },
};

export async function callMessageBot(args: Json, { client }: ToolCallContext): Promise<ToolCallResult> {
  const { bot, message, act, files } = args;
  const { ok, body } = await client.apiResponse("/api/internal/message-bot", { method: "POST", body: JSON.stringify({ bot, message, act, files }) });
  return ok ? { text: JSON.stringify(body) } : { text: String(body.error ?? "The message was not sent."), isError: true };
}
