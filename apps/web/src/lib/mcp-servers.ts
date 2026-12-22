import { useEffect, useSyncExternalStore } from "react";

import { useDeviceApi, useOtherDevice } from "@/lib/other-device";
import type { api } from "@/state/api";
import { CLAUDE_CODE_MCP_PREFIX } from "../../../../packages/shared/app-settings";

export interface McpServerSummary {
  name: string;
  enabled: boolean;
  /** The bot whose own server this is. */
  bot?: string;
  /** The bots it is off for, because it doesn't start for them. */
  offFor?: string[];
  claudeCode?: true;
}

interface Inventory { servers: McpServerSummary[] | null; claudeCode: string[]; error: boolean }

const UNREAD: Inventory = { servers: null, claudeCode: [], error: false };
const HERE = "";
const inventories = new Map<string, Inventory>();
const reads = new Map<string, Promise<McpServerSummary[]>>();
const listeners = new Set<() => void>();
const inventoryOf = (device: string) => inventories.get(device) ?? UNREAD;
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};

function note(device: string, change: Partial<Inventory>): void {
  inventories.set(device, { ...inventoryOf(device), ...change });
  for (const listener of listeners) listener();
}

export function updateMcpServers(servers: McpServerSummary[], device = HERE): void {
  reads.delete(device);
  note(device, { servers: servers.map(({ name, enabled, bot, offFor }) => ({ name, enabled: Boolean(enabled), ...(bot ? { bot } : {}), ...(offFor?.length ? { offFor } : {}) })), error: false });
}

function loadMcpServers(request: typeof api, device: string): Promise<McpServerSummary[]> {
  const read: Promise<McpServerSummary[]> = request("/api/mcp/servers").then(
    (result) => {
      if (reads.get(device) !== read) return;
      note(device, { claudeCode: result.claudeCode ?? [] });
      updateMcpServers(result.servers ?? [], device);
    },
    () => { if (reads.get(device) === read) note(device, { error: true }); },
  ).then(() => inventoryOf(device).servers ?? []);
  reads.set(device, read);
  return read;
}

/** The tool servers of the device the shown bot lives on. */
export function useMcpServers(): Inventory & { refresh: () => Promise<McpServerSummary[]> } {
  const device = useOtherDevice()?.id ?? HERE;
  const request = useDeviceApi();
  const read = () => inventoryOf(device);
  const current = useSyncExternalStore(subscribe, read, read);
  useEffect(() => { void loadMcpServers(request, device); }, [request, device]);
  return { ...current, refresh: () => loadMcpServers(request, device) };
}

export function mcpServersOfBot(all: McpServerSummary[], botId: string, claudeCode: readonly string[] = []): McpServerSummary[] {
  return [...all.filter((server) => !server.bot || server.bot === botId), ...claudeCode.map((name) => ({ name, enabled: true, claudeCode: true as const }))];
}

export function claudeCodeFor(claudeCode: readonly string[], instances: ReadonlyArray<{ instanceId: string; driverKind: string }>, bot: { modelSelection: { instanceId: string } }): readonly string[] {
  return instances.find((instance) => instance.instanceId === bot.modelSelection.instanceId)?.driverKind === "claudeAgent" ? claudeCode : [];
}

export const mcpServerLabel = (server: McpServerSummary): string => (server.claudeCode ? server.name.slice(CLAUDE_CODE_MCP_PREFIX.length) : server.name);

export function mcpServersForBot(all: McpServerSummary[], own: string[] | null | undefined, botId: string): McpServerSummary[] {
  const enabled = mcpServersOfBot(all, botId).filter((server) => server.enabled);
  if (own == null) return enabled;
  return enabled.filter((server) => own.includes(server.name));
}
