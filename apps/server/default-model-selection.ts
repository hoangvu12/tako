import { freeFallback, rankAis } from "../../packages/shared/ai-ranking.ts";
import type { EffortLevel, EngineAccess, InstanceConfigMap, ModelCatalog, ModelSelection, ProviderSnapshot } from "./contracts.ts";

export interface SelectableInstance {
  instanceId: string;
  driverKind: string;
  snapshot: ProviderSnapshot;
  models: ModelCatalog;
  capabilities?: { effortLevels?: readonly EffortLevel[]; effortByModel?: boolean; modelVariants?: boolean };
  access?: EngineAccess;
  enabled?: boolean;
  /** Found on this computer, never chosen by the person: offered in every list, never picked on its own. */
  found?: true;
}

export interface DefaultSelectionContext {
  answered?: (instance: SelectableInstance) => boolean | undefined;
  preferredChosen?: boolean;
}

const best = (instances: readonly SelectableInstance[], context: DefaultSelectionContext) => {
  const ranked = rankAis(instances);
  const usable = (list: readonly SelectableInstance[]) => list.find((instance) => context.answered?.(instance) === true)
    ?? list.find((instance) => context.answered?.(instance) !== false);
  return usable(ranked.filter((instance) => !freeFallback(instance))) ?? usable(ranked) ?? ranked[0];
};

export function connectedOnly<T extends { instanceId: string }>(instances: readonly T[], configs: InstanceConfigMap): T[] {
  return instances.filter((instance) => configs[instance.instanceId]?.hidden !== true);
}

export function withInstanceConfig<T extends SelectableInstance>(instances: readonly T[], configs: InstanceConfigMap,
  inUse?: (instanceId: string) => boolean): T[] {
  return connectedOnly(instances, configs).map((instance) => {
    const config = configs[instance.instanceId];
    const { found: _found, ...rest } = instance;
    const described = { ...rest, enabled: config?.enabled ?? instance.enabled, ...(config?.access ? { access: config.access } : {}) } as T;
    return inUse && onlyFound(described, config, inUse) ? { ...described, found: true as const } : described;
  });
}

function onlyFound(instance: SelectableInstance, config: InstanceConfigMap[string] | undefined, inUse: (instanceId: string) => boolean): boolean {
  if (config?.chosen === true || instance.access === "api" || instance.access === "custom" || freeFallback(instance)) return false;
  const cli = (config?.config as { cli?: unknown } | undefined)?.cli;
  return !(typeof cli === "string" && cli.trim()) && !inUse(instance.instanceId);
}

export function signedOut(instance: SelectableInstance): boolean {
  return instance.snapshot.state === "available" && instance.access !== "custom" && instance.snapshot.authenticated === false;
}

export function readyToRun(instance: SelectableInstance): boolean {
  return instance.enabled !== false && instance.snapshot.state === "available" && !signedOut(instance);
}

export const defaultModel = (instance: SelectableInstance) => instance.models.default.trim()
  ? instance.models.default
  : instance.models.options.find((model) => model.id.trim())?.id ?? "";

export function selectDefaultModelSelection(
  instances: readonly SelectableInstance[],
  preferred?: ModelSelection,
  context: DefaultSelectionContext = {},
): ModelSelection {
  if (preferred && (preferred.instanceId || preferred.model) && (context.preferredChosen || !freeBackupOverConnected(instances, preferred, context))) {
    const instance = instances.find((candidate) => candidate.instanceId === preferred.instanceId);
    if (
      instance?.snapshot.state !== "available" ||
      instance.enabled === false ||
      signedOut(instance) ||
      !preferred.model.trim() ||
      (preferred.variant !== undefined && !instance.capabilities?.modelVariants)
    ) {
      return { instanceId: "", model: "" };
    }
    if (instance.models.default !== preferred.model && !instance.models.options.some((model) => model.id === preferred.model)) {
      // OpenCode's free models come and go: a pick it no longer lists runs on the free model there is now, not setup.
      const now = freeFallback(instance) ? defaultModel(instance) : "";
      return now ? { instanceId: instance.instanceId, model: now } : { instanceId: "", model: "" };
    }
    const selection = { ...preferred };
    if (selection.effort && !instance.capabilities?.effortLevels?.includes(selection.effort)) delete selection.effort;
    return selection;
  }
  const available = instances.filter((instance) => !instance.found && instance.enabled !== false && instance.snapshot.state === "available" && defaultModel(instance));
  const ready = available.filter((instance) => readyToRun(instance));
  const pick = best(ready, context) ?? best(available, context);
  return { instanceId: pick?.instanceId ?? "", model: pick ? defaultModel(pick) : "" };
}

export const keyOnly = (instance: SelectableInstance) => instance.access === "api" || instance.access === "custom";

export function connectedAiReady(instances: readonly SelectableInstance[], context: DefaultSelectionContext = {}): boolean {
  return instances.some((instance) => {
    if (instance.found || freeFallback(instance) || !readyToRun(instance) || !defaultModel(instance)) return false;
    const answered = context.answered?.(instance);
    return answered === true || (answered === undefined && !keyOnly(instance));
  });
}

export function freeBackupOverConnected(
  instances: readonly SelectableInstance[],
  selection: ModelSelection | undefined,
  context: DefaultSelectionContext = {},
): boolean {
  const on = selection ? instances.find((instance) => instance.instanceId === selection.instanceId) : undefined;
  return Boolean(on && freeFallback(on)) && connectedAiReady(instances, context);
}

export function leavesFreeBackup(
  instances: readonly SelectableInstance[],
  owner: { modelSelection?: ModelSelection; modelChosen?: true },
  context: DefaultSelectionContext = {},
): boolean {
  return owner.modelChosen !== true && freeBackupOverConnected(instances, owner.modelSelection, context);
}

export function withNewBotEffort(
  selection: ModelSelection,
  effort: EffortLevel | undefined,
  offered: readonly EffortLevel[] | undefined,
): ModelSelection {
  if (!effort || selection.effort !== undefined || selection.variant !== undefined || !offered?.includes(effort)) {
    return selection;
  }
  return { ...selection, effort };
}
