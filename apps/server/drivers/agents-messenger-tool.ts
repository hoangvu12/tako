import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const MESSENGER_TOOL = "chat_app_bots";
export const MESSENGER_TOOL_PATH = "/api/internal/messengers";

export async function callMessengerTool(_name: string, args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const { ok, body } = await context.client.apiResponse(MESSENGER_TOOL_PATH, { method: "POST", body: JSON.stringify(args) });
  return ok ? { text: String(body.text ?? "Done.") } : { text: String(body.error ?? "That didn't work. Try again shortly."), isError: true };
}

export const MESSENGER_TOOL_DEFINITION = {
  name: MESSENGER_TOOL,
  description: "Telegram and Discord bot accounts for this bot: the person's direct chat there is this bot's main chat, and groups they let in can talk to it. status: what is connected, groups let in, groups waiting for the person's yes. connect: link the bot token the person pasted (leave it out; Takodachi takes it from their messages). allow / remove_access: a group by name from status, or by id. disconnect: stop using it. send: text to the person's own chat once claimed; automations and job wake-ups alert them with it. Getting a token: Telegram, message @BotFather with /newbot; Discord, Developer Portal, their app, Bot, Reset Token.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      action: { type: "string", enum: ["status", "connect", "allow", "remove_access", "disconnect", "send"] },
      platform: { type: "string", enum: ["telegram", "discord"] },
      who: { type: "string", maxLength: 200, description: "allow / remove_access: a group's name from status, or its id." },
      text: { type: "string", maxLength: 4000, description: "send: the message." },
    },
    required: ["action"],
  },
};
