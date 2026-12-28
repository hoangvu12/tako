import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { shortModelLabel } from "@/lib/model-friendly";
import { modelName, providerName } from "@/lib/simple-model-menu";
import { useStore, type Bot } from "@/state/store";
import { Icon } from "@/components/atoms/icons/Icon";
import { ModelChooser } from "@/components/organisms/model-picker/ModelChooser";
import { InstanceProviderMark } from "@/components/atoms/icons/ProviderIcons";
import { BackupChooser, backupLevelName, modelKey, type Backup } from "./BackupAis";

const PILL = cn(
  "group inline-flex h-6 min-w-0 max-w-[240px] shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-ink/6 bg-transparent py-0.5 pl-1.5 pr-1 text-[13px] leading-[18px] tracking-[-0.08px] text-ink",
  "transition-[color,background-color] duration-100 ease-[ease] hover:bg-ink/6 aria-expanded:bg-ink/6",
  "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-focus",
  "disabled:cursor-default disabled:opacity-50 disabled:hover:bg-transparent",
);

function useShortName() {
  const { state } = useStore();
  return (pick: Backup) => {
    const instance = state.instances.find((candidate) => candidate.instanceId === pick.instanceId);
    const option = instance?.models.options.find((candidate) => candidate.id === pick.model);
    const level = backupLevelName(pick, instance);
    return `${instance && option ? shortModelLabel(option.label, providerName(instance)) : modelName(instance, pick.model)}${level ? ` · ${level}` : ""}`;
  };
}

function PillFace({ text, pick }: { text: string; pick?: Backup }) {
  const { state } = useStore();
  const instance = pick && state.instances.find((candidate) => candidate.instanceId === pick.instanceId);
  return (
    <>
      {instance && <InstanceProviderMark instance={instance} size={14} className="me-0.5" />}
      <span className="min-w-0 truncate">{text}</span>
      <Icon name="chevron-down-small" size={10} className="shrink-0 text-ink/[0.66]" />
    </>
  );
}

export function MainAiPill({ bot, value, onChange, disabled, className }: {
  bot: Bot;
  value: Backup | undefined;
  onChange: (next: Backup | undefined) => void;
  disabled?: boolean;
  className?: string;
}) {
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
      label={t("model.main.rowLabel", { value: text })}
      menuLabel={t("model.choose")}
      disabled={disabled}
      data-panel-action="own-main"
      className={cn(PILL, className)}
    >
      <PillFace text={text} pick={value} />
    </ModelChooser>
  );
}

export function BackupPill({ bot, main, value, onChange, disabled, className }: {
  bot: Bot;
  main?: Backup;
  value: Backup[] | undefined;
  onChange: (next: Backup[] | undefined) => void;
  disabled?: boolean;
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
      label={t("model.backup.rowLabel", { value: text })}
      disabled={disabled}
      data-panel-action="own-backup"
      className={cn(PILL, className)}
    >
      <PillFace text={text} pick={first} />
    </BackupChooser>
  );
}
