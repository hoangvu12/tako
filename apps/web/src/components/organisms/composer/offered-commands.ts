import { chatCommandRows } from "@/lib/composer-chat-commands";
import type { ComposerSlashCommand } from "@/lib/composer-commands";
import { skillAuthoringEnabled } from "@/lib/feature-flags";
import { t } from "@/lib/i18n";
import type { AppState, Bot } from "@/state/store";

export function offeredCommands(state: AppState, bot: Bot | undefined, compactable: boolean): ComposerSlashCommand[] {
  const runsAgents = Boolean(bot && state.instances.find((instance) => instance.instanceId === bot.modelSelection.instanceId)?.capabilities?.agentsMcp);
  const commands: ComposerSlashCommand[] = [{ kind: "command", id: "goal", label: "/goal", description: t("composer.command.goalBotDesc") }];
  if (runsAgents && skillAuthoringEnabled(state.config)) commands.push({ kind: "command", id: "learn", label: "/learn", description: t("composer.command.learnDesc") });
  if (runsAgents) commands.push({ kind: "command", id: "setup", label: "/setup", description: t("composer.command.setupDesc") });
  return bot ? [...commands, ...chatCommandRows(compactable)] : commands;
}
