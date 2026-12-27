import { APP_TOOL_KINDS, BOT_TOOL_KINDS, BROWSER_TOOL_KINDS, COMPUTER_TOOL_KINDS, EMAIL_TOOL_KINDS } from "../../../packages/shared/kinds-of.ts";

const OWN_TOOLS: Readonly<Record<string, (tool: string) => boolean>> = {
  agents: (tool) => Object.hasOwn(BOT_TOOL_KINDS, tool),
  apps: (tool) => Object.hasOwn(APP_TOOL_KINDS, tool),
  browser: (tool) => Object.hasOwn(BROWSER_TOOL_KINDS, tool),
  computer: (tool) => Object.hasOwn(COMPUTER_TOOL_KINDS, tool),
  email: (tool) => Object.hasOwn(EMAIL_TOOL_KINDS, tool),
};
const NAME = /^(?:mcp(?:__|[_.:]))?(agents|apps|browser|computer|email)(?:__|[_.:])(\w+)$/;

export function isOwnTool(name: string): boolean {
  const [, server = "", tool = ""] = NAME.exec(name.trim()) ?? [];
  return OWN_TOOLS[server]?.(tool) === true;
}

export const OWN_TOOL_STEP_PATH = "/api/internal/own-tool-step";
