import { describe, expect, it } from "vite-plus/test";

import { appsFromCreator, type AppGrants } from "./inherited-apps.ts";

const chief = {
  composio: true, connectorTools: { gmail: { tools: ["GMAIL_FETCH_EMAILS"] } }, connectorScopes: { apps: { gmail: "read" as const } }, mcpServers: ["notes"],
};
const grants = ({ composio, connectorTools, connectorScopes, mcpServers }: AppGrants) => ({ composio, connectorTools, connectorScopes, mcpServers });
const withNoServers = { ...grants(chief), mcpServers: [] };

describe("the connected apps a bot a Chief creates starts with", () => {
  it("are the Chief's own, level for level, with of its MCP servers only those named for the new bot's role", () => {
    expect(appsFromCreator(chief, {})).toEqual(withNoServers);
    expect(appsFromCreator(chief, { mcpServers: ["notes", "linear"] })).toEqual(grants(chief));
    expect(appsFromCreator({ connectorScopes: { apps: { slack: "read" } } }, {})).toEqual({ connectorScopes: { apps: { slack: "read" } }, mcpServers: [] });
    expect(appsFromCreator({}, { mcpServers: ["linear"] }), "a Chief on every app makes a bot on every app, with the servers named for it").toEqual({ mcpServers: ["linear"] });
  });

  it("leave off what is off for the Chief", () => {
    expect(appsFromCreator({ mcpServersOff: ["github"] }, {})).toEqual({ mcpServersOff: ["github"], mcpServers: [] });
  });
});
