import type { DirectoryApp } from "../../packages/shared/connector-directory.ts";
import { REMOTE_MCP_APPS } from "./connectors/remote-mcp.ts";

const endpoint = (value: string): string | null => {
  try {
    const url = new URL(value);
    return url.search || url.hash ? null : `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
  } catch {
    return null;
  }
};

export function remoteMcpAppFor(url: string | undefined): DirectoryApp | undefined {
  const key = url ? endpoint(url) : null;
  return key ? REMOTE_MCP_APPS.find((app) => app.url && endpoint(app.url) === key) : undefined;
}

export const remoteMcpAppById = (id: string): DirectoryApp | undefined => REMOTE_MCP_APPS.find((app) => app.id === id);

export function mcpServerLabel(name: string, url: string | undefined): string {
  return remoteMcpAppFor(url)?.label ?? name;
}
