import { REMOTE_MCP_APPS } from "../connectors/remote-mcp.ts";
import { PASS, type RouteHandler } from "./table.ts";

/** GET /api/connectors/directory: the apps a person can connect through their maker's own MCP server. */
export const connectorDirectoryRoutes: RouteHandler = async ({ res, path, method, json }) => {
  if (path !== "/api/connectors/directory" || method !== "GET") return PASS;
  res.setHeader("cache-control", "private, no-store");
  return json(res, 200, { apps: REMOTE_MCP_APPS });
};
