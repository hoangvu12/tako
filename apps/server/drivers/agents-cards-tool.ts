import { CARD_KINDS } from "../../../packages/shared/cards/card.ts";
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

const CARD_ROUTE = "/api/internal/options-card";

export const CARDS_TOOL = "show_cards";

export const CARDS_TOOL_DEFINITION = {
  name: CARDS_TOOL,
  description:
    "Show what you found as cards in the chat instead of a list in text: links (web pages), x (a post or profile), shopping (products), places (on a map), dining (restaurants), hotels, flights, cars (rentals), weather, events. Call it with only kind to get that kind's fields, then with fields. Give only what you read: a price, rating or count needs the source page it came from, and what you did not read is left out.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      kind: { type: "string", enum: CARD_KINDS },
      fields: { type: "object", additionalProperties: true, description: "That kind's fields." },
    },
    required: ["kind"],
  },
};

export async function callCardsTool({ kind, fields }: Json, { client }: ToolCallContext): Promise<ToolCallResult> {
  const { ok, body } = await client.apiResponse(CARD_ROUTE, { method: "POST", body: JSON.stringify({ tool: CARDS_TOOL, kind, fields }) });
  return ok
    ? { text: `Shown as ${String(kind)} cards (message ${String(body.messageId ?? "")}). Do not list it again in text; add only what the cards do not say, such as which you would pick.` }
    : { text: String(body.error ?? "Could not show those cards."), isError: true };
}
