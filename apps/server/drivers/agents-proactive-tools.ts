import { TO_DO_CHARS, TO_DO_STATES, TO_DO_WAITS_FOR } from "../../../packages/shared/to-do.ts";
import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const PROACTIVE_TOOL_NAMES: ReadonlySet<string> = new Set(["tell_me_about", "keep_track"]);

export async function callProactiveTool(name: string, args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const { ok, body } = await context.client.apiResponse("/api/internal/proactive", { method: "POST", body: JSON.stringify({ tool: name, ...args }) });
  return ok ? { text: String(body.text ?? "Saved.") } : { text: String(body.error ?? "Not saved."), isError: true };
}

export const PROACTIVE_TOOL_DEFINITIONS = [
  {
    name: "tell_me_about",
    description: "Save what the person wants to hear about without asking, in their words: rule tell (bring it up), never (don't), or quiet (hours with no messages, two times in text, \"21:30 to 08:00\"). Every routine reads it. Only from the person's own message.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        rule: { type: "string", enum: ["tell", "never", "quiet"] },
        text: { type: "string", minLength: 1, maxLength: 300 },
      },
      required: ["rule", "text"],
    },
  },
  {
    name: "keep_track",
    description: "Your to-do list for the person: what they asked for, promised or wait for, no guesses; if unclear, track finding out. Give item to change or finish one, never add it twice. Tracking is no yes to act. More: tako_action to-do.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        item: { type: "string", maxLength: 120, description: "Its id or name." },
        name: { type: "string", minLength: 1, maxLength: TO_DO_CHARS.name, description: "\"Send Asha the deck\"." },
        line: { type: "string", maxLength: TO_DO_CHARS.line, description: "Where it stands and its source, in one line for them." },
        waitsFor: { type: "string", enum: [...TO_DO_WAITS_FOR], description: "Who moves next; bot is you." },
        state: { type: "string", enum: [...TO_DO_STATES] },
        due: { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" },
        mayDoAlone: { type: "string", description: "Only if their message now allows it unasked: the Never ask rule to save, in their words and no wider (what, to whom, how much). Empty takes it back." },
        fromNowOn: { type: "boolean", description: "They meant every time, not only this." },
        lookInto: { type: "string", minLength: 1, maxLength: TO_DO_CHARS.lookInto, description: "What your check-in should find out once this chat is over. For a set time use checkAgain." },
        checkAgain: { type: "string", description: "Look again then, local: 2027-01-05 or 2027-01-05T10:00." },
      },
    },
  },
];
