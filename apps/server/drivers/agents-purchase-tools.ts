import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const CONFIRM_PURCHASE_PATH = "/api/internal/purchase/confirm";

export const PURCHASE_TOOL_NAMES: ReadonlySet<string> = new Set(["confirm_purchase"]);

const str = { type: "string" };

export const PURCHASE_TOOL_DEFINITIONS = [
  {
    name: "confirm_purchase",
    description:
      "Required before any purchase's final step, in a browser, an app or an API (Place order, Buy now, Pay, Book, Subscribe, sending money): confirms at once if already allowed, else waits for their tap on an order card (a browser step is blocked until then). Money as shown; payment masked to its last four. Confirmed: take the step once. Cancelled: do not buy; that is final. Not for a free calendar invite.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        summary: {
          type: "object",
          additionalProperties: false,
          properties: {
            merchant: str,
            items: { type: "array", items: { type: "object", additionalProperties: false, properties: { name: str, quantity: { type: "integer" }, price: str }, required: ["name", "quantity"] } },
            total: { type: "string", description: "One sum, with shipping and tax." },
            shipping: str,
            payment_method: str,
            address: str,
            delivery: str,
            url: str,
            kind: { type: "string", enum: ["order", "booking", "subscription", "payment"] },
          },
          required: ["merchant", "items", "total"],
        },
        order_id: str,
      },
      required: ["summary"],
    },
  },
];

export async function callPurchaseTool(args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const { ok, body } = await context.client.apiResponse(CONFIRM_PURCHASE_PATH, {
    method: "POST",
    body: JSON.stringify({ summary: args.summary, order_id: args.order_id }),
  });
  return ok ? { text: String(body.text ?? "Confirmed.") } : { text: String(body.error ?? "The purchase was not confirmed. Do not buy."), isError: true };
}
