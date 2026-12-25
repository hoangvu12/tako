// Which VPS host a bot's computer lives on: the app-wide SSH alias, or the bot's own.
import { onlyComputer } from "../../packages/shared/computers.ts";
import { isValidSshAlias, vpsSshAlias, type AppConfig } from "./config.ts";
import { autoBotHost, e2bBotHost, isSandboxPerBotAlias, setHost } from "./computer-hosts.ts";

type HostedBot = { id?: string; vpsAlias?: string; computer?: string } | null | undefined;

export function vpsSshAliasForBot(cfg: AppConfig, bot: HostedBot): string | null {
  const host = setHost(bot);
  if (!isValidSshAlias(host)) return onlyComputer(bot?.computer) ? null : vpsSshAlias(cfg) ?? (bot?.id && bot.computer === undefined ? autoBotHost(bot.id) : null);
  return bot?.id && isSandboxPerBotAlias(host) ? e2bBotHost(host, bot.id) : host;
}

export function vpsConfigForBot(cfg: AppConfig, bot: HostedBot): AppConfig {
  const sshAlias = vpsSshAliasForBot(cfg, bot);
  return sshAlias ? { vps: { sshAlias } } : {};
}

/** Every alias this installation can hold VPS computers on: the default first, then each bot's own. */
export function vpsAliasesInPlay(cfg: AppConfig, bots: ReadonlyArray<{ vpsAlias?: string; computer?: string }>): string[] {
  const aliases = new Set<string>();
  const primary = vpsSshAlias(cfg);
  if (primary) aliases.add(primary);
  for (const bot of bots) {
    const host = setHost(bot);
    if (isValidSshAlias(host) && !isSandboxPerBotAlias(host)) aliases.add(host);
  }
  return [...aliases];
}
