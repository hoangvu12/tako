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
    description: "A bot's own skills, on the person's ask: list (named ones with their text), add (source: a link, or skill_md), enable, disable, remove. bots: names or ids; left out, you. Enabling one of your skills for a bot without it gives that bot a copy. To change a skill's text use skill_manage; whether a bot also uses its AI app's skills is a bot setting.",
    inputSchema: {
      type: "object",
      additionalProperties: false,
      properties: {
        action: { type: "string", enum: ["list", "add", "enable", "disable", "remove"] },
        skills: { type: "array", items: { type: "string" } },
        bots: { type: "array", items: { type: "string" } },
        source: { type: "string" },
        skill_md: { type: "string" },
      },
      required: ["action"],
    },
  },
];
