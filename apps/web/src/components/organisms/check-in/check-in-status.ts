import { t } from "@/lib/i18n";
import { LOOKS_PER_DAY, type CheckInStatus, type LooksPerDay } from "../../../../../../packages/shared/check-in";

export const hasPausedItself = ({ enabled, pausedAt }: CheckInStatus): boolean => !enabled && pausedAt !== undefined;

export function statusLine(status: CheckInStatus): string {
  return hasPausedItself(status) ? t("checkIn.paused") : t(`checkIn.row.${status.enabled ? "on" : "off"}.${status.looksPerDay}`);
}

export const lookChoices = (): Array<{ value: `${LooksPerDay}`; label: string }> => LOOKS_PER_DAY.map((count) => ({ value: `${count}`, label: t(`checkIn.looks.${count}`) }));
