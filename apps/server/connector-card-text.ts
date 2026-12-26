import { serverLine } from "./server-lines.ts";

const oneLine = (text: string | undefined) => text?.replace(/\s+/g, " ").trim() ?? "";

export function connectorCardText(label: string, alias?: string, language?: string): string {
  const app = oneLine(label) || serverLine(language, "server.connect.thisApp");
  const account = oneLine(alias);
  return account ? serverLine(language, "server.connect.cardAs", { app, account }) : serverLine(language, "server.connect.card", { app });
}

export function connectorCardDescription(label: string, alias: string | undefined, language: string | undefined): string {
  return alias ? serverLine(language, "server.connect.descriptionAs", { app: label, account: alias })
    : serverLine(language, "server.connect.description", { app: label });
}

/** The line under a sign-in card, and all a client that does not know the card draws. */
export function signInCardText(botName: string, site: string, language?: string): string {
  return serverLine(language, "server.connect.signInCard", { bot: botName, site });
}

/** A human check card's line, for a client that does not draw the card. */
export function humanCheckCardText(botName: string, site: string, language?: string): string {
  return serverLine(language, "server.connect.humanCheckCard", { bot: botName, site });
}

/** An MCP server's Sign in card: the line a client that does not draw the card shows, naming the server. */
export function mcpSignInCardText(label: string, language?: string): string {
  return serverLine(language, "server.mcp.signIn.card", { label });
}

/** What an MCP server's Sign in card asks, and why. */
export function mcpSignInCardDescription(bot: string, label: string, host: string, language?: string): string {
  return serverLine(language, "server.mcp.signIn.description", { bot, label, host });
}
