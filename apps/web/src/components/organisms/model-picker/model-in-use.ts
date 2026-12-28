import { t } from "@/lib/i18n";
import { keepsItsOwnLogin, needsCli, needsSignIn } from "@/lib/engine-needs";
import { isCustomOnly } from "@/lib/engine-rail";
import { isAutoFreeModel, isFreeModel, modelName, unansweredReason, variantSuffix } from "@/lib/simple-model-menu";
import type { InstanceInfo, ModelSelection } from "@/state/store";
import type { ModelVariantOption } from "../../../../../../packages/shared/runtime-events";
import type { EffortLevel } from "../../../../../../packages/shared/wire";
import { effortLabel } from "./PickerThinking";

export const variantLabel = (option: ModelVariantOption, driverKind?: string): string =>
  option.id === "default" && driverKind === "opencodeGo" ? t("model.variant.openCodeDefault") : option.label;

export const optionOf = (instance: InstanceInfo | undefined, model: string) => instance?.models.options.find((option) => option.id === model);

export function modelOfTheBot(instance: InstanceInfo | undefined, { model, variant }: ModelSelection) {
  return {
    name: modelName(instance, model, variant),
    title: !instance ? model : isAutoFreeModel(instance, model) ? t("model.free.hint")
      : `${instance.displayName} · ${optionOf(instance, model)?.label ?? model}${variantSuffix(instance, model, variant)}`,
  };
}

function whatItNeeds(active: InstanceInfo | undefined, model: string): string | undefined {
  if (!active) return undefined;
  const option = optionOf(active, model);
  if (needsCli(active)) return t("model.setupRequired");
  if (needsSignIn(active) && !keepsItsOwnLogin(active) && !isCustomOnly(active) && !option?.custom) return t("model.signInRequired");
  return option?.orgBlocked ? t("model.orgBlocked") : undefined;
}

export function modelInUse(instances: InstanceInfo[], selection: ModelSelection, levels: readonly EffortLevel[]) {
  const active = instances.find((instance) => instance.instanceId === selection.instanceId);
  const option = optionOf(active, selection.model);
  const name = modelName(active, selection.model);
  const variant = selection.variant === undefined ? undefined
    : variantLabel(option?.variants?.find((one) => one.id === selection.variant) ?? { id: selection.variant, label: selection.variant }, active?.driverKind);
  const effort = selection.effort && levels.includes(selection.effort) ? effortLabel(selection.effort) : undefined;
  const suffix = selection.variant === undefined ? "" : variantSuffix(active, selection.model, selection.variant);
  const level = suffix || (variant ?? effort ? ` · ${variant ?? effort}` : "");
  const unanswered = unansweredReason(instances, selection);
  const inFull = !active || isAutoFreeModel(active, selection.model) ? name : `${active.displayName} · ${isFreeModel(active) ? name : option?.label ?? selection.model}`;
  return {
    active,
    needs: whatItNeeds(active, selection.model),
    isAnswering: !unanswered,
    shown: unanswered ?? name,
    level: unanswered ? "" : level,
    summary: !active ? selection.model : [inFull, option?.provider, variant ?? (effort && t("model.simple.thinkingSummary", { level: effort }))].filter(Boolean).join(" · "),
  };
}
