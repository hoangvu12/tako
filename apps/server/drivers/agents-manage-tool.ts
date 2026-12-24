import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

export const DUSK_MANAGE_PATH = "/api/internal/dusk-manage";
export const DUSK_ACTION_PATH = "/api/internal/dusk-action";
export const MANAGE_TOOL_NAMES: ReadonlySet<string> = new Set(["manage_tako", "tako_action"]);

export async function callManageTool(name: string, args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const [path, body] = name === "tako_action" ? [DUSK_ACTION_PATH, args] : [DUSK_MANAGE_PATH, {}];
  const { ok, body: answer } = await context.client.apiResponse(path, { method: "POST", body: JSON.stringify(body) });
  return ok ? { text: String(answer.text ?? "Done.") } : { text: String(answer.error ?? "That could not be done."), isError: true };
}

export const MANAGE_TOOL_DEFINITIONS = [
  {
    name: "manage_tako",
    description: "The app's settings: default model, new bots, language, memory and more. Change them with tako_action.",
    inputSchema: { type: "object", additionalProperties: false, properties: {} },
  },
  {
    name: "tako_action",
    description:
      "Do anything the person can do in the Tako app, as them: search for the Action in a few words, then call it by id with its input. Search also finds where something is in the app, with a link to put in your answer. Everyday Actions apply at once; risky ones show the person a card and wait for their answer. Several settings at once go in changes, on one card. When they say to stop asking about settings, make the change they want: its card has 'Always allow settings' for them to press. Answering cards, typing secrets, purchases and live screens stay theirs. A bot or thread on another device is reached by its id; device sends any other Action to that device.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        search: { type: "string", description: "Words for what to do or find, e.g. rename thread; \"places\" lists every place." },
        action: { type: "string", description: "An Action id from search." },
        input: { type: "object", description: "The Action's input fields, the ids in its path included." },
        device: { type: "string", description: "Optional: a device's name or id." },
        changes: {
          type: "array", minItems: 1, maxItems: 20, description: "Several settings at once, instead of action.",
          items: { type: "object", additionalProperties: false, required: ["action"], properties: { action: { type: "string" }, input: { type: "object" }, device: { type: "string" } } },
        },
      },
    },
  },
];
