import { useState } from "react";

import { t } from "@/lib/i18n";
import type { Routine } from "@/lib/routines";
import type { LocaleKey } from "@/locales";
import { api } from "@/state/store";
import type { RoutineAppEvent, RoutineStarts } from "../../../../../packages/shared/routines";
import { appLogo } from "../connect-apps/logos";
import { ServiceTile } from "../ServiceIcon";
import { SelectPill } from "../ui/SelectPill";
import { Row, selectCls } from "./RoutineRows";
import type { RowSaves } from "./routine-saves";

const STARTS: Record<RoutineStarts, LocaleKey> = { minute: "routines.event.starts.minute", script: "routines.event.starts.script" };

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
      {routine.starts && <Row name="starts" label={t("routines.event.starts")}>{t(STARTS[routine.starts])}</Row>}
    </>
  );
}

type Setting = NonNullable<RoutineAppEvent["shown"]>[number];
interface Choice { label: string; value: unknown }

function Setting({ routine, event, setting, saves }: { routine: Routine; event: RoutineAppEvent; setting: Setting; saves: RowSaves }) {
  const { label, value, field } = setting, row = `event-${field ?? label}`;
  const [choices, setChoices] = useState<Choice[] | null>(null);
  if (!field) return <Row name={row} label={label}><span className="min-w-0 wrap-anywhere text-end">{value}</span></Row>;
  const look = () => {
    if (choices) return;
    setChoices([]);
    api<{ choices: Choice[] }>(`/api/routines/${routine.id}/event-choices?field=${encodeURIComponent(field)}`).then((found) => setChoices(found.choices), () => setChoices(null));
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
