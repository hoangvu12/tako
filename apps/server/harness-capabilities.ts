import { availableTools, type CatalogProfile } from "./drivers/agents-catalog.ts";

export interface DriverCapabilities {
  driverKind: string | undefined;
  agentsMcp: boolean;
}

const ENVELOPE: CatalogProfile = {
  skillAuthoring: true,
  voiceNotes: true,
  computerSelection: true,
  chief: true,
  botId: "",
};

export function harnessCapabilityLines(from: DriverCapabilities | undefined, to: DriverCapabilities | undefined): string[] {
  if (!from || !to) return [];
  const lines: string[] = [];
  if (from.agentsMcp !== to.agentsMcp) {
    const names = availableTools(ENVELOPE).map((tool) => tool.name);
    lines.push(
      to.agentsMcp
        ? "Gains peer coordination and the other team tools: " + names.length + " tools including coordinate_bots, assignment_status."
        : "Loses peer coordination and every team tool: " + names.length + " tools including coordinate_bots, assignment_status go away.",
    );
  }
  return lines;
}
