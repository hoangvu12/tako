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

export interface DirectoryAnswer {
  apps: DirectoryApp[];
}

/** One key per real app across sources, so an app of the list and its maker's own server are one row. */
export function directoryKey(name: string): string {
  return name.toLowerCase().trim().replace(/\.(com|io|ai|app|dev|so|co)$/, "").replace(/[^a-z0-9]/g, "");
}
