import { agentsCallMember } from "../../../packages/shared/agents-tool-names.ts";
import { parseShowHtmlInput, parseUpdateHtmlInput } from "../../../packages/shared/app.ts";
import { uiCannotSend } from "../../../packages/shared/ui-card.ts";
import { readShowUi } from "../../../packages/shared/ui-card-short.ts";

import { checkText } from "../page-check/report.ts";
import type { Look } from "../page-check/look.ts";
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const CARD_TOOL_NAMES: ReadonlySet<string> = new Set(["show_ui", "show_html"]);

const CARD_ROUTE = "/api/internal/options-card";

const MASKED = " Something in it read as a secret and was masked before it was stored. Never put secrets in a page.";

async function callAppTool(name: "show_html" | "update_html", args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const updating = name === "update_html";
  const parsed = updating ? parseUpdateHtmlInput(args) : parseShowHtmlInput(args);
  if (!parsed.ok) return { text: parsed.error, isError: true };
  const { app_id, html, jsx, path, page_id, edits, title, height, fallback_text, frameless, check } = args;
  const body = { tool: name, app_id, html, jsx, path, page_id, edits, title, height: updating ? undefined : height, fallback_text, frameless, check };
  const answer = await context.client.apiResponse(CARD_ROUTE, { method: "POST", body: JSON.stringify(body) });
  const masked = answer.body.masked === true ? MASKED : "";
  if (check === true) {
    if (!answer.ok) return { text: String(answer.body.error ?? "Could not check that page."), isError: true };
    const { pageId, look } = answer.body as unknown as { pageId: string; look: Look };
    return { text: checkText(pageId, look, updating ? String(app_id) : undefined) + masked, ...(look.ok ? { images: [{ type: "image" as const, mimeType: "image/png", data: look.picture }] } : {}) };
  }
  if (!answer.ok) return { text: String(answer.body.error ?? (updating ? "Could not update that page." : "Could not show that page.")), isError: true };
  const messageId = String(answer.body.messageId ?? "");
  return {
    text: (updating
      ? `Updated app ${messageId}.`
      : `Shown as app ${messageId}. To change it, call show_html again with app_id "${messageId}".`) + masked,
  };
}

async function callUiTool(args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const updating = args.card_id !== undefined;
  const parsed = updating ? undefined : readShowUi(args);
  if (parsed && !parsed.ok) return { text: parsed.error, isError: true };
  const answer = await context.client.apiResponse(CARD_ROUTE, { method: "POST", body: JSON.stringify({ tool: "show_ui", components: args.components, messages: args.messages, card_id: args.card_id, done: args.done }) });
  if (!answer.ok) return { text: String(answer.body.error ?? "Could not show that card."), isError: true };
  const id = String(answer.body.messageId ?? "");
  if (answer.body.deleted === true) return { text: `UI card ${id} is removed from the chat.` };
  const masked = answer.body.masked === true ? " Something in it read as a secret and was masked before it was stored. Never put secrets in a card." : "";
  const version = String(answer.body.version ?? 1);
  const unsent = parsed && uiCannotSend(parsed.value) ? " Nothing on this card sends what the person enters: if you need it, add a Button with card_id." : "";
  if (args.done === true) return { text: `UI card ${id} is done at version ${version}: read-only now, and it can no longer change.${masked}` };
  return {
    text: `${updating ? `Updated UI card ${id}` : `Shown as UI card ${id}`}, version ${version}. A tap arrives as the person's next message, their own request; a typed reply that clearly picks is their answer, and an unclear one on a consequential choice gets one short question. Do what does not depend on it, then end your turn.${masked}${unsent}`,
  };
}

export function callCardTool(name: string, args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  if (name === "show_ui") return callUiTool(args, context);
  return callAppTool(agentsCallMember(name, args) === "update_html" ? "update_html" : "show_html", args, context);
}
