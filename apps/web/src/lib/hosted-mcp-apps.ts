import { CreditCard, type GlyphIcon } from "../icons";

import joinbotLogo from "@/assets/joinbot/logo.png";
import whopLogo from "@/assets/whop/logo.png";
import type { LocaleKey } from "@/locales";

export interface HostedMcpApp {
  readonly id: string;
  readonly label: string;
  /** Its official hosted MCP endpoint, which signs in with browser OAuth instead of a pasted key. A server is this app only at exactly this address, over streamable HTTP. */
  readonly url: string;
  /** Its licensed logo, or a neutral glyph from our icon set when the service publishes none we may ship. */
  readonly icon: { readonly image: string } | { readonly glyph: GlyphIcon };
  readonly description: LocaleKey;
  readonly notice: LocaleKey;
  readonly keywords: string;
}

export const HOSTED_MCP_APPS = [
  {
    id: "whop",
    label: "Whop",
    url: "https://mcp.whop.com/mcp",
    icon: { image: whopLogo },
    description: "whop.description",
    notice: "whop.notice",
    keywords: "whop checkout memberships",
  },
  {
    id: "agentcard",
    label: "Agentcard",
    url: "https://mcp.agentcard.sh/mcp",
    // Agentcard's packages are "SEE LICENSE IN LICENSE" and it publishes no logo licence, so a neutral glyph stands in.
    icon: { glyph: CreditCard },
    description: "agentcard.description",
    notice: "agentcard.notice",
    keywords: "agentcard agent card opencommerce shopping payments buy virtual debit card",
  },
  {
    id: "joinbot",
    label: "JoinBot",
    url: "https://usejoinbot.com/api/mcp",
    icon: { image: joinbotLogo },
    description: "joinbot.description",
    notice: "joinbot.notice",
    keywords: "joinbot meeting meetings zoom google meet teams call calls voice speak transcript",
  },
] as const satisfies readonly HostedMcpApp[];

export type HostedApp = (typeof HOSTED_MCP_APPS)[number];
export type HostedMcpAppId = HostedApp["id"];

export type HostedConnections = Readonly<Record<HostedMcpAppId, boolean>>;

interface ServerAddress { type?: string; url?: string }

/** The hosted app this server is, by exact address: type "http", https, the app's origin, its path with or without a
 * trailing slash, no query, hash or userinfo. A look-alike host or a URL carrying a key is never branded. */
export function hostedMcpApp(server: ServerAddress): HostedApp | undefined {
  if (server.type !== "http" || !server.url) return undefined;
  let address: URL;
  try { address = new URL(server.url); } catch { return undefined; }
  if (address.search || address.hash || address.username || address.password) return undefined;
  return HOSTED_MCP_APPS.find((app) => {
    const own = new URL(app.url);
    return address.origin === own.origin && (address.pathname === own.pathname || address.pathname === `${own.pathname}/`);
  });
}

export function hostedServerName(app: HostedMcpApp, servers: ReadonlyArray<{ name: string }>): string {
  const names = new Set(servers.map((server) => server.name));
  let name: string = app.id;
  for (let suffix = 2; names.has(name); suffix++) name = `${app.id}-${suffix}`;
  return name;
}

export function hostedConnections(
  servers: ReadonlyArray<ServerAddress & { enabled: boolean; auth?: "signed-in" | "needs-sign-in" }>,
): HostedConnections {
  return Object.fromEntries(HOSTED_MCP_APPS.map((app) => [
    app.id,
    servers.some((server) => hostedMcpApp(server) === app && server.enabled && server.auth === "signed-in"),
  ])) as HostedConnections;
}
