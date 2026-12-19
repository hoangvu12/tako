import { AlarmClock } from "../icons";
import { t } from "@/lib/i18n";
import { sleepDevice, type RoutineSleep } from "@/lib/routine-sleep";
import { NoticeCard } from "./NoticeCard";

export const sleepDeviceWord = () => t(`vpsLink.device.${sleepDevice(typeof window === "undefined" ? undefined : window.duskDesktop?.platform)}`);

/** This computer's sleep is costing its routines: keep it awake while plugged in. Shown once, in the corner, never over
 * a chat. */
export function RoutineSleepCard({ sleep, onKeepAwake, onDismiss }: { sleep: RoutineSleep; onKeepAwake: () => void; onDismiss: () => void }) {
  const device = sleepDeviceWord();
  return <NoticeCard titleId="routine-sleep-title" notice="routine-sleep" icon={AlarmClock}
    title={t("routines.sleep.title", { device })} onDismiss={onDismiss}>
    <p className="mt-2 text-[13px] leading-relaxed text-ink-secondary">
      {sleep.reason === "missed" ? t("routines.sleep.bodyMissed", { count: sleep.count }) : t("routines.sleep.bodySlept")}
    </p>
    <div className="mt-3 flex flex-col items-stretch gap-2">
      <button type="button" data-routine-sleep-awake="" className="ui-button min-h-9 px-3 py-1.5 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus" onClick={onKeepAwake}>{t("routines.sleep.awake", { device })}</button>
    </div>
  </NoticeCard>;
}
