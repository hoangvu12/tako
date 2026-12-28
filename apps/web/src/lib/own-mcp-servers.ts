import { useStore, type Bot } from "@/state/store";
import type { LocaleKey } from "@/locales";
import { ENGINES_THAT_ALWAYS_READ_THEIR_MCP_FILE, ownServerForBot, type OwnMcpServerRow } from "../../../../packages/shared/own-mcp-servers";
import { useToolServers } from "@/state/server-data/tool-servers";
import { t } from "./i18n";
import { mcpServersForBot, mcpServersOfBot, type McpServerSummary } from "./mcp-servers";

export function ownServerHint({ source, problem }: OwnMcpServerRow): string {
  const app = t(`onboarding.import.source.${source}` as LocaleKey);
  return t(problem === "value-missing" ? "mcp.own.valueMissing" : problem === "not-starting" ? "mcp.own.notStarting" : "mcp.own.from", { app });
}

function hintForBot(server: OwnMcpServerRow, alwaysStartedBy: string | undefined): string {
  if (alwaysStartedBy) return t("mcp.own.alwaysOn", { app: alwaysStartedBy });
  return server.problem === "sign-in" ? t("mcp.own.signInFirst", { app: t(`onboarding.import.source.${server.source}` as LocaleKey) }) : ownServerHint(server);
}

export interface BotMcpServer {
  name: string;
  on: boolean;
  locked: boolean;
  added?: McpServerSummary;
  ownHint?: string;
  toggle(): void;
}

export function useBotMcpServers(bot: Bot, patch: (patch: { mcpServers?: string[] | null; mcpServersOff?: string[] }) => void) {
  const { state } = useStore();
  const { value, failed: error, askAgain: refresh } = useToolServers();
  const all = value?.servers ?? null, own = value?.own ?? [];
  const engine = state.instances.find((instance) => instance.instanceId === bot.modelSelection.instanceId);
  const locked = Boolean(bot.busy);
  const flipped = (names: readonly string[], name: string) => (names.includes(name) ? names.filter((item) => item !== name) : [...names, name]);

  const listed = all && mcpServersOfBot(all, bot.id);
  const mounted = new Set(mcpServersForBot(all ?? [], bot.mcpServers, bot.id).map((server) => server.name));
  const servers: BotMcpServer[] | null = listed && [
    ...listed.map((added) => ({
      name: added.name, on: mounted.has(added.name), locked: locked || !added.enabled, added,
      toggle: () => patch({ mcpServers: flipped(bot.mcpServers ?? listed.filter((server) => server.enabled).map((server) => server.name), added.name) }),
    })),
    ...own.map((server) => {
      const { on, startedByItsEngine } = ownServerForBot(server, bot, engine?.driverKind ?? "");
      return {
        name: server.name, on, locked: locked || startedByItsEngine, ownHint: hintForBot(server, startedByItsEngine ? engine?.displayName : undefined),
        toggle: () => patch({ mcpServersOff: flipped(bot.mcpServersOff ?? [], server.name) }),
      };
    }),
  ];
  return {
    servers, error, refresh, locked,
    usesAll: bot.mcpServers == null && !servers?.some((server) => server.ownHint && !server.on),
    useAll: () => patch({ mcpServers: null, mcpServersOff: [] }),
    alsoStartedByItsAi: engine && ENGINES_THAT_ALWAYS_READ_THEIR_MCP_FILE.has(engine.driverKind) ? t("mcp.own.startsOthers", { ai: engine.displayName }) : undefined,
  };
}
