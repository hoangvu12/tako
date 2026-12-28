import { useState } from "react";

import { openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import type { Routine } from "@/lib/routines";
import type { LocaleKey } from "@/locales";
import { turnOnInstantEvents } from "@/state/server-data/instant-events";
import { useEventChoices } from "@/state/server-data/routines";
import type { RoutineAppEvent, RoutineStarts } from "../../../../../../packages/shared/routines";
import { appLogo } from "@/components/organisms/connect-apps/logos";
import { ServiceTile } from "@/components/atoms/icons/ServiceIcon";
import { SelectPill } from "@/components/atoms/SelectPill";
import { pillCls, Row, selectCls } from "@/components/molecules/RoutineRows";
import type { RowSaves } from "./routine-saves";

const STARTS: Record<RoutineStarts, LocaleKey> = {
  now: "routines.event.starts.now", minute: "routines.event.starts.minute", "minute-or-now": "routines.event.starts.minute", waits: "routines.event.starts.waits",
};

export function EventLabel({ event }: { event: RoutineAppEvent }) {
  const logo = appLogo(event.app);
  return (
    <span className="flex min-w-0 items-center gap-2">
      <ServiceTile size={18} card={{ label: event.app, image: logo?.src, padded: logo?.padded }} />
      <span className="min-w-0 truncate">{event.says}</span>
    </span>
  );
}

export function EventRows({ routine, event, saves }: { routine: Routine; event: RoutineAppEvent; saves: RowSaves }) {
  return (
    <>
      {event.shown?.map((setting) => <Setting key={setting.label} routine={routine} event={event} setting={setting} saves={saves} />)}
      {event.filter && <Row name="event-filter" label={t("routines.event.filter")}><span className="min-w-0 wrap-anywhere text-end">{event.filter}</span></Row>}
      {routine.starts && <Starts starts={routine.starts} saves={saves} />}
    </>
  );
}

function Starts({ starts, saves }: { starts: RoutineStarts; saves: RowSaves }) {
  const [allowAt, setAllowAt] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const makeInstant = async () => {
    setBusy(true);
    await saves.run("starts", async () => setAllowAt((await turnOnInstantEvents()).allowAt));
    setBusy(false);
  };
  return (
    <Row name="starts" label={t("routines.event.starts")} error={saves.errors.starts} hint={allowAt && starts !== "now" ? t("settings.instant.allow") : undefined}>
      {t(STARTS[starts])}
      {starts !== "now" && allowAt ? <button type="button" className={pillCls} onClick={() => void openExternalLink(allowAt)}>{t("settings.instant.openTailscale")}</button>
        : (starts === "minute-or-now" || starts === "waits") && <button type="button" className={pillCls} disabled={busy} onClick={() => void makeInstant()}>{t("routines.event.makeInstant")}</button>}
    </Row>
  );
}

type Setting = NonNullable<RoutineAppEvent["shown"]>[number];

function Setting({ routine, event, setting, saves }: { routine: Routine; event: RoutineAppEvent; setting: Setting; saves: RowSaves }) {
  const { label, value, field } = setting, row = `event-${field ?? label}`;
  const [isLooking, setIsLooking] = useState(false);
  const { value: choices, failed, askAgain } = useEventChoices(isLooking && field ? { routineId: routine.id, field, event } : null);
  if (!field) return <Row name={row} label={label}><span className="min-w-0 wrap-anywhere text-end">{value}</span></Row>;
  const look = () => {
    setIsLooking(true);
    if (failed) void askAgain();
  };
  const pick = (next: string) => {
    const choice = choices?.find((one) => one.label === next);
    if (!choice) return;
    void saves.routine(row, routine.id, { probe: { ...routine.probe!, event: { ...event, input: { ...event.input, [field]: choice.value },
      shown: event.shown!.map((one) => (one === setting ? { ...one, value: choice.label } : one)) } } });
  };
  return (
    <Row name={row} label={label} error={saves.errors[row]}>
      <span className="contents" onPointerEnter={look} onFocus={look}>
        <SelectPill aria-label={label} value={value} className={selectCls} onChange={pick}
          options={[...new Set([value, ...(choices ?? []).map((one) => one.label)])].map((one) => ({ value: one, label: one }))} />
      </span>
    </Row>
  );
}
