export interface McpServerSummary {
  name: string;
  enabled: boolean;
  bot?: string;
  offFor?: string[];
}

export function mcpServersOfBot<Server extends McpServerSummary>(all: Server[], botId: string): Server[] {
  return all.filter((server) => !server.bot || server.bot === botId);
}

export function mcpServersForBot(all: McpServerSummary[], own: string[] | null | undefined, botId: string): McpServerSummary[] {
  const enabled = mcpServersOfBot(all, botId).filter((server) => server.enabled);
  if (own == null) return enabled;
  return enabled.filter((server) => own.includes(server.name));
}
