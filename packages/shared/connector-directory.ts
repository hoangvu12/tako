/** One app a person can connect through its maker's own hosted MCP server, as GET /api/connectors/directory sends it. */
export interface DirectoryApp {
  /** Also the default name of its MCP server. */
  id: string;
  source: "remote-mcp";
  label: string;
  description: string;
  /** The maker's own category words; the window maps them onto its categories. */
  categories: string[];
  /** The app's site, for its icon through /api/site-icon and its Website fact. */
  domain: string | null;
  logo: string | null;
  /** The maker's streamable HTTP endpoint. */
  url?: string;
  /** "oauth" signs in in the browser (dynamic client registration), "none" needs no sign-in. */
  auth?: "oauth" | "none";
}

/** Whether bots can use one of the app's servers now, as GET /api/mcp/servers lists it. */
export const appServerWorks = (app: DirectoryApp, server: { enabled: boolean; auth?: string }): boolean =>
  server.enabled && (app.auth === "none" || server.auth === "signed-in");

export interface DirectoryAnswer {
  apps: DirectoryApp[];
}
