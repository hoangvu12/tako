import { t } from "@/lib/i18n";
import type { InstanceInfo } from "@/state/instance-info";
import { PERMISSION_MODES, type PermissionMode } from "../../../../packages/shared/permissions";

export const modeOptions = (): Array<{ value: PermissionMode; label: string; hint: string }> =>
  PERMISSION_MODES.map((mode) => ({ value: mode, label: t(`permissionMode.${mode}`), hint: t(`permissionMode.${mode}.hint`) }));

export const rulesRest = (mode: PermissionMode): string => mode === "full" ? t("permissionMode.rules.onlyCheckIn", { mode: t("permissionMode.full") }) : t("permissionMode.rules.onlyAuto");

export const canCheckSteps = (instance: InstanceInfo): boolean => Boolean(instance.quickCheckModel);
