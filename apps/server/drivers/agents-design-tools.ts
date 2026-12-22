import type { ToolCallContext, ToolCallResult, McpImage } from "./agents-call.ts";
import type { Json } from "./agents-client.ts";

const ACTIONS: Readonly<Record<string, "draw" | "read" | "delete">> = { draw_design: "draw", read_design: "read", delete_design: "delete" };
export const DESIGN_TOOL_NAMES: ReadonlySet<string> = new Set(Object.keys(ACTIONS));

export async function callDesignTool(name: string, args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const { ok, body } = await context.client.apiResponse("/api/internal/designs", {
    method: "POST",
    body: JSON.stringify({ ...args, action: ACTIONS[name] }),
  });
  return ok ? { text: String(body.text), images: body.images as McpImage[] | undefined } : { text: String(body.error ?? "The Design could not be reached. Try again shortly."), isError: true };
}

const DESIGN_ID = { type: "string", pattern: "^dsg_[0-9a-f]{8}$" };

export const DESIGN_TOOL_DEFINITIONS = [
  {
    name: "draw_design",
    description:
      "Draw app screens, websites, slides, posters or banners on a canvas the person watches: runs a block of JavaScript on one of your Designs, or on a new one. The skill named design has the commands: read it first.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        design: { ...DESIGN_ID, description: "The Design to go on with; without it, a new one." },
        copy: { ...DESIGN_ID, description: "Start the new one as a copy of this Design, yours or another bot's." },
        name: { type: "string", description: "Needed for a new Design that isn't a copy; for one you have, its new name." },
        code: { type: "string", description: "The block. When it fails, nothing changes." },
      },
      required: ["code"],
    },
  },
  {
    name: "read_design",
    description: "Read-only: your Designs, or another bot's, newest first; with design, everything in it, its sizes or a picture; with node, only that part.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        bot: { type: "string", description: "Another bot, by name or id." },
        design: { type: "string", description: "A Design's id or name." },
        node: { type: "string", description: "A node's id." },
        show: { type: "string", enum: ["nodes", "sizes", "picture"], description: "nodes (if left out): every node with its properties; sizes: the place and size of each, with all warnings; picture: an image." },
      },
    },
  },
  {
    name: "delete_design",
    description: "Delete one of your Designs for good, with everything in it. Its cards in the chat keep their pictures.",
    inputSchema: { type: "object", additionalProperties: false, properties: { design: DESIGN_ID }, required: ["design"] },
  },
];
