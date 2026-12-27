// Which VPS host a bot's computer lives on: the app-wide SSH alias, or the bot's own.
import { isValidSshAlias, vpsSshAlias, type AppConfig } from "./config.ts";
import { autoBotHost, e2bBotHost, isSandboxPerBotAlias } from "./computer-hosts.ts";

type HostedBot = { id?: string; vpsAlias?: string } | null | undefined;

export function vpsSshAliasForBot(cfg: AppConfig, bot: HostedBot): string | null {
  const host = bot?.vpsAlias;
  if (!isValidSshAlias(host)) return vpsSshAlias(cfg) ?? (bot?.id ? autoBotHost(bot.id) : null);
  return bot?.id && isSandboxPerBotAlias(host) ? e2bBotHost(host, bot.id) : host;
}

export function vpsConfigForBot(cfg: AppConfig, bot: HostedBot): AppConfig {
  const sshAlias = vpsSshAliasForBot(cfg, bot);
  return sshAlias ? { vps: { sshAlias } } : {};
}

/** Every alias this installation can hold VPS computers on: the default first, then each bot's own. */
export function vpsAliasesInPlay(cfg: AppConfig, bots: ReadonlyArray<{ vpsAlias?: string }>): string[] {
  const aliases = new Set<string>();
  const primary = vpsSshAlias(cfg);
  if (primary) aliases.add(primary);
  for (const bot of bots) {
    const host = bot.vpsAlias;
    if (isValidSshAlias(host) && !isSandboxPerBotAlias(host)) aliases.add(host);
  }
  return [...aliases];
}
