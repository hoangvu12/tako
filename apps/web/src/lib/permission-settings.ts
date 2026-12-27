import { t } from "@/lib/i18n";
import type { InstanceInfo } from "@/state/instance-info";
import { PERMISSION_MODES, type CheckingModelChoice, type PermissionMode } from "../../../../packages/shared/permissions";

export const AUTOMATIC = "automatic";

export interface CheckingModelOption {
  value: string;
  label: string;
  account: string;
  choice: CheckingModelChoice;
}

export const modeOptions = (): Array<{ value: PermissionMode; label: string; hint: string }> =>
  PERMISSION_MODES.map((mode) => ({ value: mode, label: t(`permissionMode.${mode}`), hint: t(`permissionMode.${mode}.hint`) }));

const valueOf = ({ instanceId, model }: CheckingModelChoice) => JSON.stringify([instanceId, model]);

export const checkingModelValue = (choice: CheckingModelChoice | null | undefined): string => (choice ? valueOf(choice) : AUTOMATIC);

export function checkingModelOptions(instances: readonly InstanceInfo[], saved: CheckingModelChoice | null | undefined): CheckingModelOption[] {
  const offered = instances
    .filter((instance) => instance.snapshot.state === "available" && instance.quickCheckModel)
    .flatMap((instance) => [...new Set([instance.quickCheckModel!, instance.models.default])].filter(Boolean).map((model): CheckingModelOption => ({
      value: valueOf({ instanceId: instance.instanceId, model }),
      label: instance.models.options.find((option) => option.id === model)?.label ?? model,
      account: instance.displayName,
      choice: { instanceId: instance.instanceId, model },
    })));
  if (!saved || offered.some((option) => option.value === valueOf(saved))) return offered;
  const account = instances.find((instance) => instance.instanceId === saved.instanceId);
  return [...offered, {
    value: valueOf(saved),
    label: account?.models.options.find((option) => option.id === saved.model)?.label ?? saved.model,
    account: account?.displayName ?? saved.instanceId,
    choice: saved,
  }];
}
