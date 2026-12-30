import { AlarmClock } from "@/icons";
import { t } from "@/lib/i18n";
import { sleepDevice, type RoutineSleep } from "@/lib/routine-sleep";
import { Button } from "@/components/atoms/Button";
import { NoticeCard } from "@/components/molecules/NoticeCard";
import { Problem } from "@/components/molecules/Problem";

export const sleepDeviceWord = () => t(`vpsLink.device.${sleepDevice(typeof window === "undefined" ? undefined : window.takoDesktop?.platform)}`);

export function RoutineSleepCard({ sleep, saving, failed, onKeepAwake, onDismiss }: { sleep: RoutineSleep; saving: boolean; failed: boolean; onKeepAwake: () => void; onDismiss: () => void }) {
  const device = sleepDeviceWord();
  return <NoticeCard titleId="routine-sleep-title" notice="routine-sleep" icon={AlarmClock}
    title={t("routines.sleep.title", { device })} onDismiss={onDismiss}>
    <p className="mt-2 text-label leading-relaxed text-ink-secondary">
      {sleep.reason === "missed" ? t("routines.sleep.bodyMissed", { count: sleep.count }) : t("routines.sleep.bodySlept")}
    </p>
    <div className="mt-3 flex flex-col items-stretch gap-2">
      <Button data-routine-sleep-awake="" busy={saving} onClick={onKeepAwake}>{t("routines.sleep.awake", { device })}</Button>
      {failed && <Problem at="inline">{t("settings.ambient.failed")}</Problem>}
    </div>
  </NoticeCard>;
}
