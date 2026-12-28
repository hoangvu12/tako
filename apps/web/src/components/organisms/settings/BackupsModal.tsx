import { useRef } from "react";

import { automaticBackupList } from "@/lib/automatic-backups";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { shortModelLabel } from "@/lib/model-friendly";
import { modelName, providerName } from "@/lib/simple-model-menu";
import { phoneApp } from "@/lib/store-app";
import { useStore, type Bot } from "@/state/store";
import { Icon } from "@/components/atoms/icons/Icon";
import { InstanceProviderMark } from "@/components/atoms/icons/ProviderIcons";
import type { useBotSettingsDerived } from "@/components/organisms/bot-panel/useBotSettingsDerived";
import { Card, NavRow, NoteRow, rowCls, RowMark, SheetPane } from "@/components/molecules/ListRows";
import { IconButton } from "@/components/atoms/IconButton";
import { BackupChooser, MAX_BACKUPS, modelKey, type Backup } from "@/components/organisms/bot-panel/BackupAis";
import { LimitModeCard } from "@/components/organisms/bot-panel/SettingsPage";

const addRowCls = cn(rowCls, "w-full cursor-pointer text-left outline-none hover:bg-ink/[0.035] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus aria-expanded:bg-ink/[0.035] disabled:cursor-default");
const nameCls = "min-w-0 flex-1 truncate text-[13px] leading-[18px] tracking-[0.015em] text-ink";
const providerCls = "min-w-0 max-w-[45%] shrink-0 truncate text-[13px] leading-[18px] tracking-[0.015em] text-ink-secondary";

export function BackupsModal({ bot, derived }: {
  bot: Bot;
  derived: ReturnType<typeof useBotSettingsDerived>;
  onClose: () => void;
}) {
  const { state } = useStore();
  const automatic = bot.fallback === undefined;
  const chain = bot.fallback ?? automaticBackupList(bot, state.instances, MAX_BACKUPS);
  const addRef = useRef<HTMLButtonElement>(null);
  const onChange = (fallback: Backup[]) => derived.patch({ fallback });
  const others = (except: number | null) => new Set([bot.modelSelection, ...chain.filter((_, index) => index !== except)]
    .map((entry) => modelKey(entry.instanceId, entry.model)));
  const describe = (entry: Backup) => {
    const instance = state.instances.find((candidate) => candidate.instanceId === entry.instanceId);
    const option = instance?.models.options.find((candidate) => candidate.id === entry.model);
    const name = modelName(instance, entry.model);
    return { instance, name, short: instance && option ? shortModelLabel(option.label, providerName(instance)) : name };
  };
  const move = (from: number, to: number) => {
    if (to < 0 || to >= chain.length) return;
    const next = [...chain];
    const [entry] = next.splice(from, 1);
    next.splice(to, 0, entry!);
    onChange(next);
  };
  const main = describe(bot.modelSelection);

  const mark = (instance: ReturnType<typeof describe>["instance"]) => (
    <RowMark>{instance ? <InstanceProviderMark instance={instance} size={16} /> : <span className="size-4 shrink-0 rounded-full bg-ink/8" />}</RowMark>
  );

  return (
    <SheetPane data-panel-modal="backups" title={t("botPanel.backups.title")}>
      <Card label={t("botPanel.sheet.mainAi")} data-sheet-group="main">
        <div data-backup-main title={t("botPanel.backups.hint", { name: bot.name })} className={rowCls}>
          {mark(main.instance)}
          <span data-row-title="" className={nameCls}>{main.short}</span>
          {main.instance && <span data-panel-value="" className={providerCls}>{main.instance.displayName}</span>}
        </div>
      </Card>

      <Card
        label={t("botPanel.sheet.backups")}
        data-sheet-group="backups"
        footnote={automatic && chain.length > 0 ? t("botPanel.backups.automaticOrder")
          : chain.length >= MAX_BACKUPS ? t("sheet.rows.backupsFull") : t("botPanel.sheet.backupsHint")}
      >
        {chain.length === 0 && <NoteRow>{t("botPanel.sheet.noBackups")}</NoteRow>}
        {chain.length > 0 && (
          <ol aria-label={t("botPanel.backups.title")} className="m-0 flex list-none flex-col p-0">
            {chain.map((entry, index) => {
              const { instance, name, short } = describe(entry);
              return (
                <li key={modelKey(entry.instanceId, entry.model)} data-backup={entry.instanceId} className={cn(rowCls, "relative has-[>button:first-child:hover]:bg-ink/[0.035] has-[>button[aria-expanded=true]]:bg-ink/[0.035]")}>
                  <BackupChooser
                    bot={bot}
                    current={entry}
                    exclude={others(index)}
                    onPick={(picked) => onChange(chain.map((candidate, at) => (at === index ? picked : candidate)))}
                    label={t("botPanel.backups.row", { position: index + 1, model: name })}
                    title={instance ? `${instance.displayName}: ${name}` : name}
                    data-panel-action="backup-change"
                    className="flex min-w-0 flex-1 cursor-pointer items-center gap-x-[var(--row-gap,8px)] text-left outline-none after:absolute after:inset-0 after:rounded-[inherit] after:content-[''] focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-focus disabled:cursor-default"
                  >
                    {mark(instance)}
                    <span data-row-title="" className={nameCls}>{short}</span>
                    {instance
                      ? <span data-panel-value="" className={providerCls}>{instance.displayName}</span>
                      : <span className="shrink-0 text-[12px] text-warning">{t("botPanel.ui.modelSimpleUnavailable")}</span>}
                  </BackupChooser>
                  <span className="relative flex shrink-0 items-center">
                    {chain.length > 1 && (
                      <>
                        <IconButton size="row" square data-modal-action="backup-up" label={t("botPanel.backups.moveUp", { model: name })} disabled={index === 0} onClick={() => move(index, index - 1)}><Icon name="arrow-up" size={14} /></IconButton>
                        <IconButton size="row" square data-modal-action="backup-down" label={t("botPanel.backups.moveDown", { model: name })} disabled={index === chain.length - 1} onClick={() => move(index, index + 1)}><Icon name="arrow-down" size={14} /></IconButton>
                      </>
                    )}
                    <IconButton
                      size="row"
                      square
                      data-modal-action="backup-remove"
                      label={t("botPanel.backups.remove", { model: name })}
                      onClick={() => {
                        onChange(chain.filter((_, at) => at !== index));
                        addRef.current?.focus({ preventScroll: true });
                      }}
                    >
                      <Icon name="trash" size={14} />
                    </IconButton>
                  </span>
                  <span aria-hidden="true" className="-me-0.5 flex shrink-0 text-ink-tertiary"><Icon name={phoneApp() ? "chevron-right" : "chevron-down-small"} size={14} /></span>
                </li>
              );
            })}
          </ol>
        )}
        {chain.length < MAX_BACKUPS && (
          <BackupChooser
            bot={bot}
            current={null}
            exclude={others(null)}
            onPick={(picked) => onChange([...chain, picked])}
            label={t("botPanel.ui.modelFallbackAdd")}
            buttonRef={addRef}
            data-panel-action="backup-add"
            className={addRowCls}
          >
            <span data-row-title="" className={nameCls}>{t("botPanel.ui.modelFallbackAdd")}</span>
            <span aria-hidden="true" className="-me-0.5 flex shrink-0 text-ink-tertiary"><Icon name={phoneApp() ? "chevron-right" : "chevron-down-small"} size={14} /></span>
          </BackupChooser>
        )}
        {!automatic && (
          <NavRow drill={false} data-sheet-row="backups-automatic" title={t("botPanel.backups.useAutomatic")} onClick={() => derived.patch({ fallback: null })} />
        )}
      </Card>

      <LimitModeCard bot={bot} derived={derived} />
    </SheetPane>
  );
}
