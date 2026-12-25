import { useEffect, useSyncExternalStore } from "react";

import { useRereadOn } from "@/lib/list-changes";
import { THIS_DEVICE } from "@/lib/device-facts";
import { useDeviceApi, useOtherDevice } from "@/lib/other-device";
import type { api } from "@/state/api";
import type { OwnMcpServerRow } from "../../../../packages/shared/own-mcp-servers";

export interface McpServerSummary {
  name: string;
  enabled: boolean;
  /** The bot whose own server this is. */
  bot?: string;
  /** The bots it is off for, because it doesn't start for them. */
  offFor?: string[];
}

interface Inventory { servers: McpServerSummary[] | null; own: OwnMcpServerRow[]; error: boolean }

const UNREAD: Inventory = { servers: null, own: [], error: false };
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

export function updateMcpServers(servers: McpServerSummary[], device = THIS_DEVICE): void {
  reads.delete(device);
  note(device, { servers: servers.map(({ name, enabled, bot, offFor }) => ({ name, enabled: Boolean(enabled), ...(bot ? { bot } : {}), ...(offFor?.length ? { offFor } : {}) })), error: false });
}

export function mcpServersRead(answer: { servers?: McpServerSummary[]; own?: OwnMcpServerRow[] }, device = THIS_DEVICE): void {
  note(device, { own: answer.own ?? [] });
  updateMcpServers(answer.servers ?? [], device);
}

function loadMcpServers(request: typeof api, device: string): Promise<McpServerSummary[]> {
  const read: Promise<McpServerSummary[]> = request("/api/mcp/servers").then(
    (result) => {
      if (reads.get(device) === read) mcpServersRead(result, device);
    },
    () => { if (reads.get(device) === read) note(device, { error: true }); },
  ).then(() => inventoryOf(device).servers ?? []);
  reads.set(device, read);
  return read;
}

export function useMcpServers(): Inventory & { refresh: () => Promise<McpServerSummary[]> } {
  const device = useOtherDevice()?.id ?? THIS_DEVICE;
  const request = useDeviceApi();
  const read = () => inventoryOf(device);
  const current = useSyncExternalStore(subscribe, read, read);
  useEffect(() => { void loadMcpServers(request, device); }, [request, device]);
  useRereadOn(["mcp.changed"], () => void loadMcpServers(request, device));
  return { ...current, refresh: () => loadMcpServers(request, device) };
}

export function mcpServersOfBot(all: McpServerSummary[], botId: string): McpServerSummary[] {
  return all.filter((server) => !server.bot || server.bot === botId);
}

export function mcpServersForBot(all: McpServerSummary[], own: string[] | null | undefined, botId: string): McpServerSummary[] {
  const enabled = mcpServersOfBot(all, botId).filter((server) => server.enabled);
  if (own == null) return enabled;
  return enabled.filter((server) => own.includes(server.name));
}
