import { CARD_KINDS } from "../../../packages/shared/cards/card.ts";
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

const CARD_ROUTE = "/api/internal/options-card";

export const CARDS_TOOL = "show_cards";

export const CARDS_TOOL_DEFINITION = {
  name: CARDS_TOOL,
  description:
    "Show what you found as cards in the chat: x (a post or profile), shopping (with shop and price), places (on a map, restaurants too), hotels, flights, cars (rentals), weather, events, links. Links need no call: a line each in your reply, `- [Name](address), $25.60, note under 70 characters`, shows as cards. Call it with only kind to get that kind's fields, then with fields. Give only what you read: a price, rating or count needs its source page.",
  inputSchema: {
    type: "object",
    additionalProperties: true,
    properties: {
      kind: { type: "string", enum: CARD_KINDS },
      fields: { type: "object", additionalProperties: true },
    },
    required: ["kind"],
  },
};

export async function callCardsTool(args: Json, { client }: ToolCallContext): Promise<ToolCallResult> {
  const { ok, body } = await client.apiResponse(CARD_ROUTE, { method: "POST", body: JSON.stringify({ ...args, tool: CARDS_TOOL }) });
  return ok
    ? { text: `Shown as ${String(args.kind)} cards (message ${String(body.messageId ?? "")}). Do not list it again in text; add only what the cards do not say, such as which you would pick.` }
    : { text: String(body.error ?? "Could not show those cards."), isError: true };
}
