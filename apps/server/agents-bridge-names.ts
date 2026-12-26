import { AGENTS_TOOL_ALIASES } from "../../packages/shared/agents-tool-names.ts";

import { bridgedCallTitle } from "./drivers/agents-bridge.ts";
import { availableTools } from "./drivers/agents-catalog.ts";

export const CATALOG_TOOL_NAMES: ReadonlySet<string> = new Set([...availableTools({
  skillAuthoring: true, voiceNotes: true, xResearch: true, research: true,
  computerSelection: true, chief: true, tako: true, botId: "",
}).map((tool) => tool.name), ...Object.keys(AGENTS_TOOL_ALIASES)]);

export function bridgedCallName(title: string, input: unknown): string {
  return bridgedCallTitle(title, input, (name) => CATALOG_TOOL_NAMES.has(name));
}
