import { useEffect, useState } from "react";

import { companionBridge } from "@/lib/companion-bridge";
import { t } from "@/lib/i18n";
import { useRoutineWake } from "@/lib/routine-sleep";
import { Card } from "@/components/molecules/RowGroup";
import { NoteRow } from "@/components/molecules/Row";
import { SwitchRow } from "@/components/molecules/ControlRows";
import type { CompanionState } from "@/components/organisms/phone-setup/companion-types";
import { sleepDeviceWord } from "@/components/organisms/routines/RoutineSleepCard";

export function KeepAwakeGroup({ phones }: { phones: boolean }) {
  const routines = window.takoDesktop?.routines;
  const companion = phones ? companionBridge() : null;
  const [wake, setWake] = useRoutineWake(routines, 30_000);
  const [phone, setPhone] = useState<CompanionState | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  useEffect(() => { void companion?.state().then(setPhone, () => {}); }, [companion]);
  const save = (change: () => Promise<void>) => {
    setBusy(true);
    setFailed(false);
    return change().catch(() => setFailed(true)).finally(() => setBusy(false));
  };
  const showsRoutines = routines && wake;
  const showsPhone = companion && phone;
  if (!showsRoutines && !showsPhone) return null;
  return (
    <Card label={t("settings.awake.title")} data-settings-block="routine-wake">
      {showsRoutines && <>
        <SwitchRow
          title={t("automations.wake")}
          hint={wake.keepAwake && wake.onBattery ? t("automations.wakeBattery") : undefined}
          checked={wake.keepAwake}
          disabled={busy}
          onChange={() => save(() => routines.keepAwake(!wake.keepAwake).then(setWake))}
        />
        <SwitchRow
          data-panel-row="routine-wake-plugged-in"
          title={t("routines.sleep.awake", { device: sleepDeviceWord() })}
          hint={wake.pluggedIn && wake.onBattery ? t("automations.wakeBattery") : t("automations.wakePluggedInHint")}
          checked={wake.pluggedIn === true}
          disabled={busy}
          onChange={() => save(() => routines.keepAwakePluggedIn(!wake.pluggedIn).then(setWake))}
        />
      </>}
      {showsPhone && <SwitchRow
        data-panel-row="phone-wake"
        title={t("remote.keepAwake")}
        hint={phone.enabled ? undefined : t("remote.keepAwakeOff")}
        checked={phone.keepAwake}
        disabled={busy || !phone.enabled}
        onChange={() => save(() => companion.keepAwake(!phone.keepAwake).then(setPhone))}
      />}
      {failed && <NoteRow tone="danger">{t("settings.ambient.failed")}</NoteRow>}
    </Card>
  );
}
