import { t } from "@/lib/i18n";
import { useStore, type Bot, type InstanceInfo } from "@/state/store";
import { ModelChooser, type ModelChooserProps } from "@/components/organisms/model-picker/ModelChooser";
import { effortLabel, type PickerThinking } from "@/components/organisms/model-picker/PickerThinking";
import { effortLevelsFor, variantChoices } from "@/components/organisms/model-picker/model-picker-reasoning";
import { variantLabel } from "@/components/organisms/model-picker/ModelPicker";

export type Backup = NonNullable<Bot["fallback"]>[number];

export const MAX_BACKUPS = 5;

export const modelKey = (instanceId: string, model: string) => `${instanceId}\u0000${model}`;

export function backupLevelName(backup: Backup, instance: InstanceInfo | undefined): string | undefined {
  if (backup.variant !== undefined) {
    const option = instance?.models.options.find((candidate) => candidate.id === backup.model)?.variants?.find((candidate) => candidate.id === backup.variant);
    return option ? variantLabel(option, instance?.driverKind) : backup.variant;
  }
  return backup.effort && effortLevelsFor(instance, backup.model)?.includes(backup.effort) ? effortLabel(backup.effort) : undefined;
}

export function BackupChooser({ bot, current, exclude, ownRows, onPick, ...button }: Pick<ModelChooserProps, "ownRows" | "label" | "title" | "buttonRef" | "className" | "children" | "disabled" | "data-panel-action"> & {
  bot: Bot;
  current: Backup | null;
  exclude: ReadonlySet<string>;
  onPick: (backup: Backup) => void;
}) {
  const { state } = useStore();
  const levelOf = current ? state.instances.find((candidate) => candidate.instanceId === current.instanceId) : undefined;
  const levels = current ? effortLevelsFor(levelOf, current.model) ?? [] : [];
  const variants = levelOf && current ? variantChoices(state, current, undefined) : null;
  const model = current && { instanceId: current.instanceId, model: current.model };
  const thinking: PickerThinking = model && variants ? {
    kind: "variants", current: current.variant, onPick: (variant) => onPick(variant === undefined ? model : { ...model, variant }),
    options: variants.options.map((option) => ({ id: option.id, label: variantLabel(option, variants.instance.driverKind) })),
  } : model && levelOf && levels.length > 0 ? {
    kind: "levels", levels, current: current.effort && levels.includes(current.effort) ? current.effort : undefined,
    onPick: (effort) => onPick(effort ? { ...model, effort } : model),
  } : { kind: "none" };
  return (
    <ModelChooser
      {...button}
      bot={bot}
      current={current}
      offers={(listed) => listed.flatMap((instance) => {
        const options = instance.models.options.filter((option) => !exclude.has(modelKey(instance.instanceId, option.id)));
        if (options.length === instance.models.options.length) return [instance];
        return options.length ? [{ ...instance, models: { ...instance.models, options } }] : [];
      })}
      ownRows={ownRows}
      aiHeading={(group) => (group.instance.instanceId === bot.modelSelection.instanceId ? { note: t("botPanel.backups.sameAccount") } : {})}
      thinking={thinking}
      menuLabel={t("botPanel.backups.choose")}
      onPick={(instance, picked) => {
        const keptLevel = current?.effort && current.instanceId === instance.instanceId && effortLevelsFor(instance, picked)?.includes(current.effort);
        onPick({ instanceId: instance.instanceId, model: picked, ...(keptLevel ? { effort: current.effort } : {}) });
      }}
    />
  );
}

