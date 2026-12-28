import type { ReactNode } from "react";

import { t } from "@/lib/i18n";
import { modelName } from "@/lib/simple-model-menu";
import { useStore, type InstanceInfo } from "@/state/store";
import { InstanceProviderMark } from "@/components/atoms/icons/ProviderIcons";
import { ModelChooser } from "./ModelChooser";
import { PICKER_PILL, PickerPillChevron } from "./PickerPill";

export interface ModelOfAccount {
  instanceId: string;
  model: string;
}

const withoutLevels = (instance: InstanceInfo): InstanceInfo => ({
  ...instance, models: { ...instance.models, options: instance.models.options.map((option) => ({ ...option, variants: undefined })) },
});

export function useModelOrAutomatic(picked: ModelOfAccount | null) {
  const { state } = useStore();
  const instance = picked ? state.instances.find((one) => one.instanceId === picked.instanceId) : undefined;
  return {
    instance,
    name: picked ? modelName(instance, picked.model) : t("botPanel.backupModel.automatic"),
    account: picked ? instance?.displayName ?? picked.instanceId : undefined,
  };
}

export function ModelOrAutomatic({ picked, isOffered, automaticHint, label, disabled, onPick, className = PICKER_PILL, children }: {
  picked: ModelOfAccount | null;
  isOffered: (instance: InstanceInfo) => boolean;
  automaticHint: string;
  label: string;
  disabled?: boolean;
  onPick: (picked: ModelOfAccount | null) => void;
  className?: string;
  children?: ReactNode;
}) {
  const { instance, name, account } = useModelOrAutomatic(picked);
  return (
    <ModelChooser
      current={picked}
      offers={(listed) => listed.filter(isOffered).map(withoutLevels)}
      ownRows={[{ id: "automatic", label: t("botPanel.backupModel.automatic"), meta: automaticHint, picked: !picked, onPick: () => onPick(null) }]}
      onPick={({ instanceId }, model) => onPick({ instanceId, model })}
      label={`${label}: ${name}`}
      title={account ? `${account} · ${name}` : undefined}
      menuLabel={label}
      disabled={disabled}
      className={className}
    >
      {children ?? (
        <>
          {instance && <InstanceProviderMark instance={instance} size={14} />}
          <span className="min-w-0 flex-1 truncate text-start">{name}</span>
          <PickerPillChevron />
        </>
      )}
    </ModelChooser>
  );
}
