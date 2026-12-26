import type { ToolCallContext, ToolCallResult } from "./agents-call.ts";
import { postTool, type Json } from "./agents-client.ts";

export const BOT_SKILLS_PATH = "/api/internal/bot-skills";
export const BOT_SETUP_TOOL = "manage_bot_skills";

export async function callBotSetupTool(args: Json, context: ToolCallContext): Promise<ToolCallResult> {
  const names = (value: unknown) => (typeof value === "string" ? [value] : value);
  const body = Object.fromEntries(Object.entries({
    action: args.action, skills: names(args.skills), bots: names(args.bots), source: args.source, skillMd: args.skill_md,
  }).filter(([, value]) => value !== undefined && value !== null && value !== ""));
  return postTool(context.client, BOT_SKILLS_PATH, body, "That could not be done.", "Done.");
}

export const BOT_SETUP_TOOL_DEFINITIONS = [
  {
    name: BOT_SETUP_TOOL,
    description: "The app's one list of skills, on the person's ask: list (all with who has them on; named ones with their text), import from their AI apps (source: only that app), add (source: a link, or skill_md), update imported ones from their originals, enable, disable, remove from the app. Without skills, import and update take all. bots: names or ids, or \"everyone\"; left out, you. To change a skill's text use skill_manage.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        action: { type: "string", enum: ["list", "import", "add", "update", "enable", "disable", "remove"] },
        skills: { type: "array", items: { type: "string" } },
        bots: { type: "array", items: { type: "string" } },
        source: { type: "string" },
        skill_md: { type: "string" },
      },
      required: ["action"],
    },
  },
];
