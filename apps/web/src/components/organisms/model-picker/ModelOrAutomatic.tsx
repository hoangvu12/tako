import type { ReactNode } from "react";

import { t } from "@/lib/i18n";
import { modelName } from "@/lib/simple-model-menu";
import { useStore, type InstanceInfo } from "@/state/store";
import { InstanceProviderMark } from "@/components/atoms/icons/ProviderIcons";
import { PickerPill } from "@/components/atoms/PickerPill";
import type { PickerButton } from "@/components/molecules/PickerFrame";
import { ModelChooser } from "./ModelChooser";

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

export function ModelOrAutomatic({ picked, isOffered, automaticHint, label, disabled, onPick, row }: {
  picked: ModelOfAccount | null;
  isOffered: (instance: InstanceInfo) => boolean;
  automaticHint: string;
  label: string;
  disabled?: boolean;
  onPick: (picked: ModelOfAccount | null) => void;
  row?: (button: PickerButton & { "aria-label": string }) => ReactNode;
}) {
  const { instance, name, account } = useModelOrAutomatic(picked);
  const says = { "aria-label": `${label}: ${name}` };
  return (
    <ModelChooser
      current={picked}
      offers={(listed) => listed.filter(isOffered).map(withoutLevels)}
      ownRows={[{ id: "automatic", label: t("botPanel.backupModel.automatic"), meta: automaticHint, picked: !picked, onPick: () => onPick(null) }]}
      onPick={({ instanceId }, model) => onPick({ instanceId, model })}
      menuLabel={label}
    >
      {(button) => row ? row({ ...button, ...says }) : (
        <PickerPill {...button} {...says} title={account ? `${account} · ${name}` : undefined} disabled={disabled} value={name} mark={instance && <InstanceProviderMark instance={instance} size={14} />} />
      )}
    </ModelChooser>
  );
}
