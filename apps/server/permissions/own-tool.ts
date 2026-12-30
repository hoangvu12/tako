import { ACTION_KINDS } from "../../../packages/shared/action-kinds.ts";
import type { EmailToolName } from "../../../packages/shared/email.ts";
import type { OwnServer, OwnTool } from "../../../packages/shared/mcp-name.ts";
import type { SendTurnInput } from "../contracts.ts";
import { APP_TOOL_KINDS, BOT_TOOL_KINDS, BROWSER_TOOL_KINDS, COMPUTER_TOOL_KINDS, EMAIL_TOOL_KINDS } from "../../../packages/shared/kinds-of.ts";

type Mounted = NonNullable<SendTurnInput["integrations"]>;

interface OwnTools {
  mountedAs: keyof Mounted;
  tools: Readonly<Record<string, unknown>>;
  asksItself(tool: string): boolean;
}

const asksOnTheServer = () => true;
const MAIL_TOOLS_WITH_THEIR_OWN_CARD: ReadonlySet<string> = new Set<EmailToolName>(["EMAIL_SEND_MESSAGE"]);
const neverAsks = (tool: string) => ACTION_KINDS[EMAIL_TOOL_KINDS[tool as EmailToolName]].asks === "never";

const OWN_TOOLS: Readonly<Record<OwnServer, OwnTools>> = {
  agents: { mountedAs: "agents", tools: BOT_TOOL_KINDS, asksItself: asksOnTheServer },
  apps: { mountedAs: "apps", tools: APP_TOOL_KINDS, asksItself: asksOnTheServer },
  browser: { mountedAs: "browser", tools: BROWSER_TOOL_KINDS, asksItself: asksOnTheServer },
  computer: { mountedAs: "localComputer", tools: COMPUTER_TOOL_KINDS, asksItself: asksOnTheServer },
  email: { mountedAs: "email", tools: EMAIL_TOOL_KINDS, asksItself: (tool) => neverAsks(tool) || MAIL_TOOLS_WITH_THEIR_OWN_CARD.has(tool) },
};
const NAME = /^(?:mcp(?:__|[_.:]))?(agents|apps|browser|computer|email)(?:__|[_.:])(\w+)$/;

export function ownTool(server: OwnServer, tool: string): OwnTool | undefined {
  return Object.hasOwn(OWN_TOOLS[server].tools, tool) ? `mcp__${server}__${tool}` : undefined;
}

export function ownToolNamed(name: string, mounted: Mounted | undefined): OwnTool | undefined {
  const [, named, tool] = NAME.exec(name.trim()) ?? [], server = named as OwnServer | undefined;
  return server && tool && mounted?.[OWN_TOOLS[server].mountedAs] ? ownTool(server, tool) : undefined;
}

export function ownToolAsksItself(own: OwnTool): boolean {
  const [, server, ...tool] = own.split("__");
  return OWN_TOOLS[server as OwnServer].asksItself(tool.join("__"));
}

export const OWN_TOOL_STEP_PATH = "/api/internal/own-tool-step";
