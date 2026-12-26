import type { ProviderAdapter } from "./contracts.ts";
import { supportsWorkspaceFiles } from "../../packages/shared/workspace-files.ts";
import type { ModelSelection } from "../../packages/shared/wire.ts";
import { backupOrder } from "../../packages/shared/ai-ranking.ts";
import { accountsLike } from "../../packages/shared/engine-accounts.ts";
import { readyToRun, type DefaultSelectionContext, type SelectableInstance } from "./default-model-selection.ts";

type Engine = { driverKind: string; capabilities: ProviderAdapter["capabilities"] };
type Backup = Pick<ModelSelection, "instanceId" | "model">;

export function startupBackups(bot: { fallback?: Backup[] }, recovery?: { enabled: boolean; backup?: Backup }): Backup[] {
  if (bot.fallback?.length) return bot.fallback;
  return recovery?.enabled && recovery.backup ? [recovery.backup] : [];
}

export function recoveryCapabilityError(from: Engine, to: Engine): string | undefined {
  if (supportsWorkspaceFiles(from.driverKind) && !supportsWorkspaceFiles(to.driverKind)) {
    return "The backup cannot use the same workspace.";
  }
  const tools = ["agentsMcp", "computerMcp", "appsMcp", "emailMcp",
    "browserMcp", "localComputerMcp", "customMcp", "images"] as const;
  if (tools.some(key => from.capabilities[key] === true && to.capabilities[key] !== true)) {
    return "The backup does not support all of this AI's tools and attachments.";
  }
}

export function automaticBackups(bot: { fallback?: unknown[] }, engines: readonly SelectableInstance[], from: Pick<ModelSelection, "instanceId">): Backup[] {
  if (bot.fallback !== undefined) return [];
  const working = engines.filter((engine) => engine.instanceId !== from.instanceId && !engine.found && readyToRun(engine)
    && engine.snapshot.authenticated !== false && engine.models.default.trim());
  return backupOrder(working, engines.find((engine) => engine.instanceId === from.instanceId)?.driverKind)
    .map((engine) => ({ instanceId: engine.instanceId, model: engine.models.default }));
}

type CarryOnOptions = {
  context?: DefaultSelectionContext;
  needsAsk?: (to: SelectableInstance) => boolean;
  held?: (instanceId: string) => boolean;
};

function carriesOn(engines: readonly SelectableInstance[], from: Pick<ModelSelection, "instanceId">, options: CarryOnOptions) {
  return (pick: Backup): boolean => {
    const engine = engines.find((candidate) => candidate.instanceId === pick.instanceId);
    if (!engine || engine.instanceId === from.instanceId || engine.found || !pick.model.trim()) return false;
    if (!readyToRun(engine) || engine.snapshot.authenticated === false || options.held?.(engine.instanceId)) return false;
    if (engine.models.default !== pick.model && !engine.models.options.some((model) => model.id === pick.model)) return false;
    return !options.needsAsk?.(engine);
  };
}

export function otherAccountOf(engines: readonly SelectableInstance[], from: Pick<ModelSelection, "instanceId" | "model">, options: CarryOnOptions = {}): Backup | null {
  const fits = carriesOn(engines, from, options);
  for (const engine of accountsLike(engines, from.instanceId)) {
    for (const model of [from.model, engine.models.default]) {
      if (fits({ instanceId: engine.instanceId, model })) return { instanceId: engine.instanceId, model };
    }
  }
  return null;
}

export function goneModelBackup(bot: { fallback?: Backup[] }, engines: readonly SelectableInstance[], from: Pick<ModelSelection, "instanceId">, options: CarryOnOptions & {
  recovery?: { enabled: boolean; backup?: Backup };
} = {}): Backup | null {
  const fits = carriesOn(engines, from, options);
  const pick = startupBackups(bot, options.recovery).find(fits)
    ?? automaticBackups(bot, engines, from).find(fits);
  return pick ? { instanceId: pick.instanceId, model: pick.model } : null;
}
