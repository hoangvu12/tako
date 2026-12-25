import { expect, it } from "vite-plus/test";

import { mcpServerNameError } from "../mcp-registry.ts";
import { REMOTE_MCP_APPS } from "./remote-mcp.ts";

it("the makers' own servers are valid server names on their https endpoints, once each", () => {
  expect(new Set(REMOTE_MCP_APPS.map((entry) => entry.id)).size).toBe(REMOTE_MCP_APPS.length);
  for (const entry of REMOTE_MCP_APPS) {
    expect(mcpServerNameError(entry.id), entry.id).toBeNull();
    const url = new URL(entry.url!);
    expect(url.protocol).toBe("https:");
    expect(url.search + url.hash + url.username).toBe("");
    expect(entry.domain).toMatch(/^[a-z0-9.-]+\.[a-z]+$/);
    expect(["oauth", "none"]).toContain(entry.auth);
  }
});
