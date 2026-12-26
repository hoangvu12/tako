import { CHECK_IN_MESSAGE_TOOL, JOB_OFFER_ACTION_CHARS, JOB_OFFER_ICONS, MAX_JOB_OFFERS } from "../../../packages/shared/check-in.ts";
import { TOOL_BRIDGE_ENV } from "./agents-bridge.ts";
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const CHECK_IN_MESSAGE_PATH = "/api/internal/check-in/message";
export const CHECK_IN_TOOL_NAMES: ReadonlySet<string> = new Set(["session_search", "read_file", "recall_memory", CHECK_IN_MESSAGE_TOOL]);

/** The agents server's settings for a look: its few tools, all listed. */
export const checkInToolsEnv = (env: Record<string, string>): Record<string, string> => ({ ...env, TAKO_CHECK_IN: "1", [TOOL_BRIDGE_ENV]: "0" });

export async function callCheckInMessage(args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const { ok, body } = await context.client.apiResponse(CHECK_IN_MESSAGE_PATH, { method: "POST", body: JSON.stringify(args) });
  return ok ? { text: String(body.text) } : { text: String(body.error ?? "Not sent."), isError: true };
}

export const CHECK_IN_MESSAGE_DEFINITION = {
  name: CHECK_IN_MESSAGE_TOOL,
  description: "Write to the person from this check-in, once: it reaches your chat with them when the check-in ends. offers are jobs you could do about it, each with a Start and a Skip button; nothing is done until they press Start.",
  inputSchema: {
    type: "object",
    additionalProperties: false,
    properties: {
      text: { type: "string", minLength: 1, maxLength: 4000, description: "The message, in your own words." },
      about: { type: "string", minLength: 1, maxLength: 120, description: "A few words that finish \"Told you: \", like \"Asha moved Thursday's call\"." },
      offers: {
        type: "array",
        maxItems: MAX_JOB_OFFERS,
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            title: { type: "string", minLength: 1, maxLength: 120, description: "The job." },
            reason: { type: "string", minLength: 1, maxLength: 240, description: "One line why." },
            instructions: { type: "string", minLength: 1, maxLength: 8000, description: "What you do on Start, with everything needed to do it. They don't see this." },
            action: { type: "string", minLength: 1, maxLength: JOB_OFFER_ACTION_CHARS, description: "Your word for Start, like \"Write reply\"." },
            icon: { type: "string", enum: [...JOB_OFFER_ICONS] },
            siteUrl: { type: "string", maxLength: 2048, pattern: "^https://", description: "A site whose icon to show instead." },
          },
          required: ["title", "reason", "instructions"],
        },
      },
    },
    required: ["text", "about"],
  },
};
