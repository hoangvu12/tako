import { t } from "@/lib/i18n";
import { shortModelLabel } from "@/lib/model-friendly";
import { modelName, providerName } from "@/lib/simple-model-menu";
import { useStore, type Bot } from "@/state/store";
import { PickerPill } from "@/components/atoms/PickerPill";
import { ModelChooser } from "@/components/organisms/model-picker/ModelChooser";
import { InstanceProviderMark } from "@/components/atoms/icons/ProviderIcons";
import { BackupChooser, backupLevelName, modelKey, type Backup } from "./BackupAis";

function useShortName() {
  const { state } = useStore();
  return (pick: Backup) => {
    const instance = state.instances.find((candidate) => candidate.instanceId === pick.instanceId);
    const option = instance?.models.options.find((candidate) => candidate.id === pick.model);
    const level = backupLevelName(pick, instance);
    return `${instance && option ? shortModelLabel(option.label, providerName(instance)) : modelName(instance, pick.model)}${level ? ` · ${level}` : ""}`;
  };
}

function MarkOf({ pick }: { pick: Backup }) {
  const { state } = useStore();
  const instance = state.instances.find((candidate) => candidate.instanceId === pick.instanceId);
  return instance && <InstanceProviderMark instance={instance} size={14} />;
}

export function MainAiPill({ bot, value, onChange }: { bot: Bot; value: Backup | undefined; onChange: (next: Backup | undefined) => void }) {
  const short = useShortName();
  const follow = t("model.backup.follow", { name: bot.name });
  const text = value ? short(value) : follow;
  return (
    <ModelChooser
      bot={bot}
      current={value ?? null}
      onPick={({ instanceId }, model) => onChange({ instanceId, model })}
      ownRows={[{ id: "automatic", avatar: true, label: follow, picked: !value, onPick: () => onChange(undefined) }]}
      aiHeading={() => ({})}
      thinking={{ kind: "none" }}
      menuLabel={t("model.choose")}
    >
      {(button) => <PickerPill {...button} data-panel-action="own-main" aria-label={t("model.main.rowLabel", { value: text })} value={text} mark={value && <MarkOf pick={value} />} />}
    </ModelChooser>
  );
}

export function BackupPill({ bot, main, value, onChange, className }: {
  bot: Bot;
  main?: Backup;
  value: Backup[] | undefined;
  onChange: (next: Backup[] | undefined) => void;
  className?: string;
}) {
  const short = useShortName();
  const backs = main ?? bot.modelSelection;
  const follow = t("model.backup.follow", { name: bot.name });
  const first = value?.[0];
  const text = value === undefined ? follow : !first ? t("botPanel.backupModel.none")
    : value.length > 1 ? `${short(first)} +${value.length - 1}` : short(first);
  return (
    <BackupChooser
      bot={main ? { ...bot, modelSelection: { ...bot.modelSelection, ...main } } : bot}
      current={first ?? null}
      exclude={new Set([modelKey(backs.instanceId, backs.model)])}
      onPick={(picked) => onChange([picked, ...(value ?? []).slice(1).filter((entry) => modelKey(entry.instanceId, entry.model) !== modelKey(picked.instanceId, picked.model))])}
      ownRows={[
        { id: "automatic", avatar: true, label: follow, picked: value === undefined, onPick: () => onChange(undefined) },
        { id: "none", label: t("botPanel.backupModel.none"), picked: value?.length === 0, onPick: () => onChange([]) },
      ]}
    >
      {(button) => <PickerPill {...button} data-panel-action="own-backup" aria-label={t("model.backup.rowLabel", { value: text })} value={text} mark={first && <MarkOf pick={first} />} className={className} />}
    </BackupChooser>
  );
}
