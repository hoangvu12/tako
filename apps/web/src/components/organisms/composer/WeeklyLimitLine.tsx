import { useEffect } from "react";
import { TextButton } from "@/components/atoms/TextButton";
import { Notice } from "@/components/molecules/Notice";
import { t } from "@/lib/i18n";
import { resetWhen } from "@/lib/spend";
import { useLimitReached } from "@/state/server-data/usage-allowance";

export function isLimitRefusal(text: string | null | undefined): boolean {
  if (!text) return false;
  const pattern = t("server.allowance.refused").split(/\{\w+\}/).map((part) => part.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&")).join("[\\s\\S]+");
  return new RegExp(`^${pattern}$`).test(text);
}

export function WeeklyLimitLine({ onSeeUsage, error, clearError }: { onSeeUsage: () => void; error?: string | null; clearError?: () => void }) {
  const limit = useLimitReached();
  const refused = Boolean(limit) && isLimitRefusal(error);
  useEffect(() => { if (refused) clearError?.(); }, [refused, clearError]);
  if (!limit) return null;
  const failed = limit.notTurnedOn && !limit.saver;
  const turnOn = { label: t("composer.limit.saver"), title: t("composer.limit.until", { when: resetWhen(limit.resetAt) }), busy: limit.isTurningOn, onClick: limit.turnSaverOn };
  return (
    <div data-weekly-limit={limit.saver ? "saver" : "waiting"} className="mb-2">
      <Notice tone={failed ? "danger" : "reached"} icon="gauge" actions={limit.saver ? [] : [turnOn]}>
        {t("composer.limit.reached")}
        {failed && ` · ${t("composer.limit.saverFailed")}`}
        {limit.saver && <>{" · "}<TextButton size="inline" className="-my-px -ms-1.5" onClick={onSeeUsage}>{t("composer.limit.saverOn")}</TextButton></>}
      </Notice>
    </div>
  );
}
