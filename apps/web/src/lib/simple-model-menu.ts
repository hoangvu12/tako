import type { InstanceInfo, ModelSelection } from "@/state/store";
import { keepsItsOwnLogin, needsCli, needsSignIn } from "@/lib/engine-needs";
import { t } from "./i18n";
import { filterCustomModels, partitionCustomModels } from "./custom-models";
import { inAiOrder } from "./ai-order";
import { isCustomOnly, SIGN_IN_FAMILY_LABEL, signInFamily, splitEngineRail } from "./engine-rail";
import { freeFallback } from "../../../../packages/shared/ai-ranking";
import type { ModelsProblem } from "../../../../packages/shared/models-problem";
import { engineReady } from "@/components/organisms/engines/EngineLibrary";
import { aiTiles, type AiTileId } from "@/components/organisms/onboarding/funnel";
import { connectsInApp } from "@/components/organisms/onboarding/connect-flow";
import { displayModelLabel, shortModelLabel } from "./model-friendly";
import { starKey } from "./starred-models";
import { choiceIsSelected, modelChoices, type ModelChoice } from "./model-choices";

export type ModelOption = InstanceInfo["models"]["options"][number];

export interface MenuModelRow {
  option: ModelChoice;
  model?: string;
  variant?: string;
  label: string;
  route?: string;
  current: boolean;
  blocked: boolean;
  /** What a star on this model is kept under (starKey). */
  star: string;
  starred: boolean;
  /** OpenCode's Free model row, which follows the free model it lists now: no star, that pins one model. */
  auto?: true;
}

export interface MenuStarredRow {
  instance: InstanceInfo;
  provider: string;
  row: MenuModelRow;
}

export type MenuGroupBody =
  | { kind: "setUp" }
  | { kind: "signIn" }
  /** problem: why its model list didn't load, with the one line that says what to do */
  | { kind: "empty"; loading: boolean; failed?: boolean; problem?: { kind: ModelsProblem; line: string } }
  | {
    kind: "models";
    rows: MenuModelRow[];
    localFrom: number | null;
    signInForOwn: boolean;
    probing: boolean;
  };

export interface MenuGroup {
  instance: InstanceInfo;
  label: string;
  provider: string;
  account?: string;
  readsSignedOut?: boolean;
  body: MenuGroupBody;
}

export interface PickerGroups {
  starred: MenuStarredRow[];
  /** The models picked last that can be picked now, newest first: never a starred one. */
  recent: MenuStarredRow[];
  follow: boolean;
  groups: MenuGroup[];
  query: string;
  empty: "loading" | "none" | null;
  busy: boolean;
}

export interface PickerGroupsInput {
  instances: readonly InstanceInfo[];
  listed: readonly InstanceInfo[];
  selection: ModelSelection;
  bot?: { name: string; selection: ModelSelection; follows?: boolean };
  query: string;
  probing: ReadonlySet<string>;
  loading: boolean;
  refreshing?: string | null;
  /** The engine whose last Check again failed. */
  refreshFailed?: string | null;
  /** The person's starred models (starKey), in starred order. */
  starred?: readonly string[];
  /** The models picked last on this device (starKey), newest first. */
  recent?: readonly string[];
  /** The person's own order of their AIs (instance ids), favourite first. */
  order?: readonly string[];
  /** The AIs this device has seen connected (instance ids). */
}

export const RECENT_SHOWN = 3;

/** Tako's own free model: OpenCode ready through its free models alone, with no login of the person's own. */
export const isFreeModel = (instance: InstanceInfo | undefined): boolean => Boolean(instance && freeFallback(instance));

/** OpenCode's CLI names its free models with a `-free` suffix, which is the only price it reports over ACP (V2); the
 * driver reads the same suffix (opencode-go.ts), so free here is the set the free backup answers on. */
export const isFreeModelId = (id: string): boolean => /(?:^|[-_/])free$/iu.test(id);

/** "Zen · Beam Free" reads as "Beam Free" under an OpenCode heading: the provider in the label repeats the group. */
const ownModelLabel = (label: string): string => {
  const separator = label.indexOf(" · ");
  return separator < 0 ? label : label.slice(separator + 3).trim() || label;
};

/** The model the Free model row runs on: the one OpenCode picks as its free model now (the driver's default). */
const freeModelNow = (instance: InstanceInfo): string => instance.models.default.trim()
  || instance.models.options.find((option) => !option.custom)?.id || "";

export const isAutoFreeModel = (instance: InstanceInfo | undefined, model: string): boolean =>
  Boolean(instance && isFreeModel(instance) && model === freeModelNow(instance));

export function providerName(instance: InstanceInfo): string {
  if (isFreeModel(instance)) return instance.displayName;
  const family = signInFamily(instance);
  if (family) return SIGN_IN_FAMILY_LABEL[family];
  if (instance.access !== "api") return instance.displayName;
  return instance.displayName.replace(/\s*\((?:API key|API)\)$/i, "") || instance.displayName;
}

export function variantSuffix(instance: InstanceInfo | undefined, model: string, variant?: string): string {
  const option = instance?.models.options.find((candidate) => candidate.id === model);
  if (!instance || !option || variant === undefined) return "";
  const listed = modelChoices(instance, [option]).some((choice) => choiceIsSelected(choice, { instanceId: instance.instanceId, model, variant }));
  const label = listed ? option.variants?.find((candidate) => candidate.id === variant)?.label : undefined;
  return label ? ` · ${label}` : "";
}

export function modelName(instance: InstanceInfo | undefined, model: string, variant?: string): string {
  const option = instance?.models.options.find((candidate) => candidate.id === model);
  if (!instance || !option) return model;
  if (isAutoFreeModel(instance, model)) return t("model.free.name");
  if (isFreeModel(instance)) return ownModelLabel(option.label) + variantSuffix(instance, model, variant);
  return displayModelLabel(option.label, providerName(instance), option.custom) + variantSuffix(instance, model, variant);
}

/** Why a model can't answer now, in a few words (Sign-in required, Unavailable...); null while it can, and until the AIs
 * are read. A model on an AI that isn't connected never answers, so its name alone would mislead. */
export function unansweredReason(instances: readonly InstanceInfo[], selection: ModelSelection | undefined): string | null {
  if (!selection || (!selection.instanceId && !selection.model) || !instances.length) return null;
  const instance = instances.find((candidate) => candidate.instanceId === selection.instanceId);
  const option = instance?.models.options.find((candidate) => candidate.id === selection.model);
  if (!instance) return t("model.simple.unavailable");
  if (needsCli(instance)) return t("model.setupRequired");
  if (needsSignIn(instance) && !keepsItsOwnLogin(instance) && !isCustomOnly(instance) && !option?.custom) return t("model.signInRequired");
  if (option?.orgBlocked) return t("model.orgBlocked");
  return null;
}

/** A bot's model where only a short value fits: its name while its AI can answer, else why it can't; "" until the AIs
 * are read. */
export function answeringModelName(instances: readonly InstanceInfo[], selection: ModelSelection | undefined): string {
  if (!selection || (!selection.instanceId && !selection.model) || !instances.length) return "";
  const instance = instances.find((candidate) => candidate.instanceId === selection.instanceId);
  return unansweredReason(instances, selection) ?? modelName(instance, selection.model, selection.variant);
}

export function repeatedModelLabels(options: readonly ModelOption[]): Set<string> {
  const seen = new Set<string>();
  const repeated = new Set<string>();
  for (const option of options) (seen.has(option.label) ? repeated : seen).add(option.label);
  return repeated;
}

function listedModels(instance: InstanceInfo) {
  const readsSignedOut = !isCustomOnly(instance) && needsSignIn(instance);
  const signedOut = readsSignedOut && !keepsItsOwnLogin(instance);
  const own = isCustomOnly(instance) || signedOut ? [] : modelChoices(instance, instance.models.options.filter((option) => !option.custom));
  const local = partitionCustomModels(instance.models.options.filter((option) => option.custom));
  return { signedOut, readsSignedOut: readsSignedOut && !signedOut, own, all: [...own, ...local.pinned, ...local.rest] };
}

function localFrom(rows: readonly MenuModelRow[], mixed: boolean): number | null {
  if (!mixed) return null;
  const first = rows.findIndex((row) => row.option.custom);
  return first >= 0 && rows.slice(first).every((row) => row.option.custom) ? first : null;
}

function heading(instance: InstanceInfo, listed: readonly InstanceInfo[]): Pick<MenuGroup, "label" | "provider" | "account"> {
  const provider = providerName(instance);
  const family = signInFamily(instance);
  if (isFreeModel(instance)) return { label: provider, provider };
  if (instance.access === "api") return { label: `${provider} · ${t("model.simple.apiKey")}`, provider };
  const several = family !== undefined && listed.filter((other) => signInFamily(other) === family).length > 1;
  const account = several && instance.displayName !== provider ? instance.displayName : undefined;
  return { label: account ? `${provider} · ${account}` : provider, provider, ...(account ? { account } : {}) };
}

function labelBesideLogo(instance: InstanceInfo, label: string): string {
  return isFreeModel(instance) ? ownModelLabel(label) : shortModelLabel(label, providerName(instance));
}

export function modelNameBesideLogo(instance: InstanceInfo, model: string): string {
  const option = instance.models.options.find((candidate) => candidate.id === model);
  return option ? labelBesideLogo(instance, option.label) : model;
}

function modelRow(instance: InstanceInfo, all: readonly ModelChoice[], option: ModelChoice,
  selection: ModelSelection, starred: readonly string[]): MenuModelRow {
  const currentSelection = instance.instanceId === selection.instanceId ? selection : undefined;
  const star = starKey(instance.instanceId, option.nativeModel ?? option.id, option.variant);
  return {
    option,
    ...(option.nativeModel ? { model: option.nativeModel } : {}),
    ...(option.variant ? { variant: option.variant } : {}),
    label: labelBesideLogo(instance, option.label),
    ...(repeatedModelLabels(all).has(option.label) && option.provider ? { route: option.provider } : {}),
    current: currentSelection ? choiceIsSelected(option, currentSelection) : false,
    blocked: option.orgBlocked === true,
    star,
    starred: starred.includes(star),
  };
}

/** A provider the app found by itself that signs in to an account another listed one already uses (Codex on this
 * computer and the ChatGPT plan sign-in, both on one ChatGPT subscription) would list the same models twice. */
export function withoutFoundTwins(listed: readonly InstanceInfo[], keep: string): InstanceInfo[] {
  const email = (instance: InstanceInfo) => instance.snapshot.account?.email?.trim().toLowerCase() || null;
  return listed.filter((instance) => {
    const family = signInFamily(instance);
    if (!instance.found || !family || instance.instanceId === keep) return true;
    return !listed.some((other) => other !== instance && !other.found && engineReady(other) && signInFamily(other) === family &&
      (email(other) === null || email(instance) === null || email(other) === email(instance)));
  });
}

export function pickerGroups(input: PickerGroupsInput): PickerGroups {
  const { selection, probing } = input;
  const listed = withoutFoundTwins(input.listed, selection.instanceId);
  const starred = input.starred ?? [];
  const models = new Map(listed.map((instance) => [instance.instanceId, listedModels(instance)]));
  const query = input.query.trim();
  const { subscription, api, custom } = splitEngineRail(listed);
  const ordered = inAiOrder([...subscription, ...api, ...custom], input.order ?? []);

  function groupBody(instance: InstanceInfo, provider: string): MenuGroupBody | null {
    if (needsCli(instance)) return query ? null : { kind: "setUp" };
    const { signedOut, own, all } = models.get(instance.instanceId)!;
    if (all.length === 0) return query ? null : signedOut ? { kind: "signIn" } : {
      kind: "empty", loading: input.refreshing === instance.instanceId,
      ...(input.refreshFailed === instance.instanceId ? { failed: true } : {}),
      ...(instance.modelsProblem ? { problem: { kind: instance.modelsProblem, line: t(`model.simple.problem.${instance.modelsProblem}`, { name: provider }) } } : {}),
    };
    const row = (option: ModelChoice) => modelRow(instance, all, option, selection, starred);
    const mixed = own.length > 0 && own.length < all.length;
    if (isFreeModel(instance)) {
      // Free model first, then the models the CLI marks free (`-free`) by name; its paid models answer 402 without a
      // login, so they are never listed. A catalog that marks none (an older CLI) is the Free model row alone.
      const nowId = freeModelNow(instance);
      const now = all.find((option) => option.id === nowId && !option.custom);
      const auto: MenuModelRow[] = now ? [{ ...row(now), option: { ...now, label: t("model.free.name") }, label: t("model.free.name"), auto: true }] : [];
      const named = all.filter((option) => option !== now && (option.custom || isFreeModelId(option.id)));
      // the Free model row answers to its name, never to the id of the model behind it
      const rows = query
        ? [...auto.filter((one) => filterCustomModels([{ id: "", label: one.label }], query).length > 0), ...filterCustomModels(named, query).map(row)]
        : [...auto, ...named.map(row)];
      return rows.length === 0 ? null : { kind: "models", rows, localFrom: localFrom(rows, mixed), signInForOwn: false, probing: false };
    }
    if (query) {
      const rows = filterCustomModels(all, query).map(row);
      return rows.length === 0 ? null : { kind: "models", rows, localFrom: localFrom(rows, mixed), signInForOwn: false, probing: false };
    }
    const rows = [...all.filter((option) => option.id === instance.models.default), ...all.filter((option) => option.id !== instance.models.default)].map(row);
    const looking = probing.has(instance.instanceId) && own.length === all.length;
    if (rows.length === 0 && !signedOut && !looking) return null;
    return { kind: "models", rows, localFrom: localFrom(rows, mixed), signInForOwn: signedOut, probing: looking };
  }

  const built = ordered.flatMap((instance): MenuGroup[] => {
    const named = heading(instance, listed);
    const body = groupBody(instance, named.provider);
    return body ? [{ instance, ...named, ...(models.get(instance.instanceId)!.readsSignedOut ? { readsSignedOut: true as const } : {}), body }] : [];
  });
  const waits = (group: MenuGroup) => group.body.kind === "signIn" || group.body.kind === "setUp";

  const pickable = (key: string): MenuStarredRow[] => {
    for (const instance of ordered) {
      if (needsCli(instance)) continue;
      const all = models.get(instance.instanceId)!.all as ModelChoice[];
      const option = all.find((one) => starKey(instance.instanceId, one.nativeModel ?? one.id, one.variant) === key);
      if (option && !option.orgBlocked) {
        const provider = providerName(instance);
        return [{ instance, provider, row: modelRow(instance, all, option, selection, starred) }];
      }
    }
    return [];
  };

  return {
    starred: query ? [] : starred.flatMap(pickable),
    recent: query ? [] : (input.recent ?? []).filter((key) => !starred.includes(key)).flatMap(pickable).slice(0, RECENT_SHOWN),
    follow: !query && input.bot?.follows === false,
    groups: built.filter((group) => !waits(group)),
    query,
    empty: listed.length > 0 ? null : input.loading ? "loading" : "none",
    busy: input.loading || input.refreshing != null,
  };
}

export function connectCardOf(instances: readonly InstanceInfo[], instance: InstanceInfo): AiTileId | undefined {
  return aiTiles(instances, engineReady, connectsInApp).find((tile) => tile.id !== "local" && tile.candidates.includes(instance))?.id;
}
