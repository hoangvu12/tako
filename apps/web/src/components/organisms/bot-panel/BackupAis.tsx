import { useRef } from "react";
import { ChevronDown, ChevronUp, LifeBuoy, Plus } from "@/icons";

import { automaticBackupList } from "@/lib/automatic-backups";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { shortModelLabel } from "@/lib/model-friendly";
import { modelName, providerName } from "@/lib/simple-model-menu";
import { useStore, type Bot, type InstanceInfo } from "@/state/store";
import { ModelChooser, type ModelChooserProps } from "@/components/organisms/model-picker/ModelChooser";
import { effortLabel, type PickerThinking } from "@/components/organisms/model-picker/PickerThinking";
import { effortLevelsFor, variantChoices } from "@/components/organisms/model-picker/model-picker-reasoning";
import { variantLabel } from "@/components/organisms/model-picker/ModelPicker";
import { InstanceProviderMark } from "@/components/atoms/icons/ProviderIcons";
import { buttonCls, Card, ColRow, RowIcon, RowText, TrashButton } from "@/components/molecules/rows";

export type Backup = NonNullable<Bot["fallback"]>[number];

/** As many as the server keeps for one bot. */
export const MAX_BACKUPS = 5;

/** One model of one account: a bot's backups may share an account, never a model. */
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

const MOVE_BUTTON = "flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full text-ink/[0.56] hover:bg-ink/[0.06] hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-focus disabled:pointer-events-none disabled:opacity-0";

/** A bot's backups in the order they are tried. Set to Automatic it shows the order the server uses; moving, changing or
 * removing one saves that list as the bot's own. */
export function BackupAis({ bot, onChange }: { bot: Bot; onChange: (fallback: Backup[]) => void }) {
  const { state } = useStore();
  const automatic = bot.fallback === undefined;
  const chain = bot.fallback ?? automaticBackupList(bot, state.instances, MAX_BACKUPS);
  const move = (index: number, by: -1 | 1) => {
    const next = [...chain];
    [next[index], next[index + by]] = [next[index + by]!, next[index]!];
    onChange(next);
  };
  const addRef = useRef<HTMLButtonElement>(null);
  const others = (except: number | null) => new Set([bot.modelSelection, ...chain.filter((_, index) => index !== except)]
    .map((entry) => modelKey(entry.instanceId, entry.model)));
  const describe = (entry: Backup) => {
    const instance = state.instances.find((candidate) => candidate.instanceId === entry.instanceId);
    const option = instance?.models.options.find((candidate) => candidate.id === entry.model);
    const name = modelName(instance, entry.model);
    return { instance, name, short: instance && option ? shortModelLabel(option.label, providerName(instance)) : name, level: backupLevelName(entry, instance) };
  };

  return (
    <Card anchor="backups">
      <ColRow data-panel-row="backups">
        <div className="flex items-center gap-2.5">
          <RowIcon icon={LifeBuoy} />
          <RowText title={t("botPanel.backups.title")} />
        </div>
        <p className="-mt-1 pl-[38px] text-[13px] leading-[1.35] text-ink-secondary">{t("botPanel.backups.hint", { name: bot.name })}</p>
        {automatic && chain.length > 0 && <p data-backups-automatic="" className="pl-[38px] text-[12px] leading-[1.35] text-ink-tertiary">{t("botPanel.backups.automaticOrder")}</p>}
        {chain.length > 0 && (
          <ol aria-label={t("botPanel.backups.title")} className="flex flex-col gap-1 pl-[38px]">
            {chain.map((entry, index) => {
              const { instance, name, short, level } = describe(entry);
              return (
                <li key={index} data-backup={entry.instanceId} className="flex min-w-0 items-center gap-1.5">
                  <span className="w-3 shrink-0 text-[12px] tabular-nums text-ink-tertiary" aria-hidden="true">{index + 1}</span>
                  <BackupChooser
                    bot={bot}
                    current={entry}
                    exclude={others(index)}
                    onPick={(picked) => onChange(chain.map((candidate, at) => (at === index ? picked : candidate)))}
                    label={t("botPanel.backups.row", { position: index + 1, model: name })}
                    title={instance ? `${instance.displayName} · ${name}` : name}
                    data-panel-action="backup-change"
                    className="group flex h-8 min-w-0 flex-1 items-center gap-2 rounded-[9px] bg-ink/[0.04] pl-2.5 pr-2 text-left text-[13px] text-ink hover:bg-ink/[0.07] aria-expanded:bg-ink/[0.08]"
                  >
                    {instance
                      ? <InstanceProviderMark instance={instance} size={14} subtle />
                      : <span className="size-3.5 shrink-0 rounded-full bg-ink/[0.08]" aria-hidden="true" />}
                    <span className="min-w-0 flex-1 truncate">{short}{level && <span data-model-level="" className="text-ink-secondary"> · {level}</span>}</span>
                    {!instance && <span className="shrink-0 text-[12px] text-warning">{t("botPanel.ui.modelSimpleUnavailable")}</span>}
                    <ChevronDown size={12} strokeWidth={2} aria-hidden="true" className="shrink-0 text-ink-tertiary group-hover:text-ink-secondary" />
                  </BackupChooser>
                  {chain.length > 1 && (
                    <span className="flex shrink-0 items-center">
                      <button type="button" data-panel-action="backup-up" disabled={index === 0} aria-label={t("botPanel.backups.moveUp", { model: name })}
                        title={t("botPanel.backups.moveUp", { model: name })} onClick={() => move(index, -1)} className={MOVE_BUTTON}>
                        <ChevronUp size={14} aria-hidden="true" />
                      </button>
                      <button type="button" data-panel-action="backup-down" disabled={index === chain.length - 1} aria-label={t("botPanel.backups.moveDown", { model: name })}
                        title={t("botPanel.backups.moveDown", { model: name })} onClick={() => move(index, 1)} className={MOVE_BUTTON}>
                        <ChevronDown size={14} aria-hidden="true" />
                      </button>
                    </span>
                  )}
                  <TrashButton
                    data-panel-action="backup-remove"
                    label={t("botPanel.backups.remove", { model: name })}
                    onClick={() => {
                      onChange(chain.filter((_, at) => at !== index));
                      addRef.current?.focus({ preventScroll: true });
                    }}
                  />
                </li>
              );
            })}
          </ol>
        )}
        {chain.length < MAX_BACKUPS && (
          <div className="pl-[38px]">
            <BackupChooser
              bot={bot}
              current={null}
              exclude={others(null)}
              onPick={(picked) => onChange([...chain, picked])}
              label={t("botPanel.ui.modelFallbackAdd")}
              buttonRef={addRef}
              data-panel-action="backup-add"
              className={cn(buttonCls, "aria-expanded:bg-raised-hover")}
            >
              <Plus size={14} aria-hidden="true" />
              {t("botPanel.ui.modelFallbackAdd")}
            </BackupChooser>
          </div>
        )}
      </ColRow>
    </Card>
  );
}
