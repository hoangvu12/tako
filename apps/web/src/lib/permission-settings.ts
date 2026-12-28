import { t } from "@/lib/i18n";
import type { InstanceInfo } from "@/state/instance-info";
import { PERMISSION_MODES, type PermissionMode } from "../../../../packages/shared/permissions";

export const modeOptions = (): Array<{ value: PermissionMode; label: string; hint: string }> =>
  PERMISSION_MODES.map((mode) => ({ value: mode, label: t(`permissionMode.${mode}`), hint: t(`permissionMode.${mode}.hint`) }));

export const rulesRest = (mode: PermissionMode): string => mode === "full" ? t("permissionMode.rules.onlyCheckIn", { mode: t("permissionMode.full") }) : t("permissionMode.rules.onlyAuto");

export const rulesAreOff = (mode: PermissionMode, isCheckInOn: boolean): boolean => mode === "supervised" || (mode === "full" && !isCheckInOn);

const GAP = "\n";

export function wishIn(rule: string): { short: string; limit?: { sentence: string; words: string } } {
  const [, between = GAP, after = ""] = t("server.permissions.wish", { rule: GAP, words: GAP }).split(GAP);
  const at = rule.indexOf(between);
  if (at < 0) return { short: rule };
  const words = rule.slice(at + between.length);
  return { short: rule.slice(0, at), limit: { sentence: rule.slice(at).replace(/^[^\p{L}]+/u, ""), words: after && words.endsWith(after) ? words.slice(0, -after.length) : words } };
}

export const canCheckSteps = (instance: InstanceInfo): boolean => Boolean(instance.quickCheckModel);
