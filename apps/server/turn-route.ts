import type { ModelCatalog, ModelSelection } from "./contracts.ts";
import type { EffortLevel } from "../../packages/shared/wire.ts";

export const hasFastMode = (catalog: ModelCatalog | undefined, model: string): boolean =>
  catalog?.options.find((option) => option.id === model)?.fastMode === true;

export const withFastModeLeft = (catalog: ModelCatalog, unavailable: ReadonlySet<string>): ModelCatalog => unavailable.size === 0 ? catalog
  : { ...catalog, options: catalog.options.map(({ fastMode, fastModeCost, ...option }) =>
    unavailable.has(option.id) ? option : { ...option, ...(fastMode ? { fastMode } : {}), ...(fastModeCost ? { fastModeCost } : {}) }) };

const QUICK_CONTEXT_SHARE = 0.6;

const FAST = /(^|[-_/. ])(haiku|flash|mini|nano|lite|small|fast|instant|spark|turbo|air)(?=$|[-_/. \d])/i;

/** Same upstream provider only; among several, the first listed wins since engines list their newest first. */
export function fastModelFor(catalog: ModelCatalog | undefined, current: string, refused: ReadonlySet<string> = new Set()): string | undefined {
  if (!catalog) return undefined;
  if (FAST.test(current)) return current;
  const provider = catalog.options.find((option) => option.id === current)?.provider;
  const pick = catalog.options.find((option) => !option.custom && !refused.has(option.id) &&
    FAST.test(option.id) && (option.provider ?? undefined) === (provider ?? undefined));
  return pick?.id;
}

export interface RouteResult {
  model: string;
  effort?: EffortLevel;
  variant?: string;
  fastMode?: true;
  quickModel?: string;
}

export function routeDirectTurn(
  { model, effort, variant, fastMode }: ModelSelection,
  instance: { models?: ModelCatalog; quickModelsUsable?: () => boolean; adapter: { capabilities: { effortLevels?: readonly EffortLevel[] } } },
  saver: boolean,
  contextTokens = 0,
  refused?: ReadonlySet<string>,
  withoutFastMode?: ReadonlySet<string>,
): RouteResult {
  if (!saver) return { model, effort, variant, ...(fastMode && hasFastMode(instance.models, model) && !withoutFastMode?.has(model) ? { fastMode } : {}) };
  const catalog = instance.quickModelsUsable?.() === false ? undefined : instance.models;
  const fast = fastModelFor(catalog, model, refused);
  const option = catalog?.options.find((candidate) => candidate.id === fast);
  const fits = !option?.contextWindow || contextTokens <= option.contextWindow * QUICK_CONTEXT_SHARE;
  if (fast && fast !== model && fits) return { model: fast, ...(effort === "none" ? { effort } : {}), quickModel: option?.label ?? fast };
  const { effortLevels } = instance.adapter.capabilities;
  const saverEffort = effortLevels?.includes("low") ? "low" : effortLevels?.includes("none") ? "none" : undefined;
  return { model, effort: effort && effort !== "none" && saverEffort ? saverEffort : effort, variant };
}
