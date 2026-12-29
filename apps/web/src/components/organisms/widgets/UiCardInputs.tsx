import type { CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { JsonValue } from "../../../../../../packages/shared/json";
import { uiAccessibleLabel, uiInputValue, uiString, type UiComponent, type UiScope } from "../../../../../../packages/shared/ui-card";
import { WIDGET_LIMITS } from "../../../../../../packages/shared/widget";
import { CheckboxRow } from "@/components/atoms/Checkbox";
import { NumberField } from "@/components/molecules/NumberField";
import { RadioGroup, RadioRow } from "@/components/atoms/Radio";
import { Slider } from "@/components/atoms/Slider";
import { TextArea } from "@/components/atoms/TextArea";
import { DateField } from "@/components/molecules/DateField";
import { Dropdown } from "@/components/molecules/Dropdown";
import { TimePicker } from "@/components/molecules/TimePicker";
import { CARD_FIELD_SHARE, CardCaption, CardCheckbox, CardTextField, ROOM_FOR_A_TIME } from "./CardFields";

export interface UiInputPlace {
  uid: string;
  card: { components: UiComponent[]; dataModel?: JsonValue; done?: true };
  enter(componentId: string, scope: UiScope, value: JsonValue): void;
}

const fieldName = (id: string, scope: UiScope) => `${id}${scope.path}`.replace(/[^\w-]/gu, (letter) => `-${letter.codePointAt(0)!.toString(36)}-`);

const DATE = /^\d{4}-\d{2}-\d{2}/;
const TIME = /(?:^|T)(\d{2}:\d{2})$/;
const dateIn = (value: string) => DATE.exec(value)?.[0];
const timeIn = (value: string) => TIME.exec(value)?.[1];

const CHIP = cn(
  "relative inline-flex h-8 max-w-full items-center rounded-full bg-fill px-3 text-label text-ink-secondary ready:hover:bg-fill-hover ready:hover:text-ink",
  "data-checked:[--focus-tint:var(--color-focus-on-primary)] data-checked:bg-primary data-checked:text-primary-ink data-checked:ready:hover:bg-primary-hover data-checked:ready:hover:text-primary-ink",
  "touch:h-9 touch:px-3.5 max-sm:text-lead touch:before:absolute touch:before:inset-x-0 touch:before:-inset-y-1 touch:before:content-['']",
);
const DATE_OR_TIME = { flex: CARD_FIELD_SHARE, minWidth: ROOM_FOR_A_TIME };
const amount = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 });

export function UiCardInput({ component, scope, at, style }: { component: UiComponent; scope: UiScope; at: UiInputPlace; style?: CSSProperties }): ReactNode {
  const { id } = component;
  const data = at.card.dataModel;
  const uid = `${at.uid}-${fieldName(id, scope)}`;
  const captionId = `${uid}-label`;
  const disabled = at.card.done === true;
  const words = (field: string) => uiString(component[field], scope, data);
  const number = (field: string) => typeof component[field] === "number" ? component[field] : undefined;
  const label = words("label") || uiAccessibleLabel(component) || "";
  const current = uiInputValue(at.card, component, scope);
  const text = typeof current === "string" ? current : "";
  const enter = (value: JsonValue) => at.enter(id, scope, value);
  const wrap = (children: ReactNode, className = "flex min-w-0 flex-col gap-1.5", place = style) => (
    <div data-ui-component={id} style={place} className={className}>{children}</div>
  );
  const caption = <CardCaption id={captionId}>{label}</CardCaption>;
  const captionOf = (htmlFor: string) => <CardCaption htmlFor={htmlFor}>{label}</CardCaption>;

  switch (component.component) {
    case "TextField": {
      const field = { id: uid, "aria-label": label, value: text, disabled, maxLength: WIDGET_LIMITS.fieldValue, placeholder: words("placeholder") || undefined, onValueChange: enter };
      return wrap(
        <>
          {captionOf(uid)}
          {component.variant === "longText"
            ? <TextArea {...field} size="card" dir="auto" rows={3} />
            : <CardTextField {...field} type={component.variant === "number" ? "number" : "text"} />}
        </>,
      );
    }
    case "CheckBox":
      return wrap(<CardCheckbox label={label} checked={current === true} disabled={disabled} onCheckedChange={enter} />, "min-w-0");
    case "ChoicePicker": {
      const many = component.variant === "multipleSelection";
      const options = (Array.isArray(component.options) ? component.options : []).flatMap((option) =>
        option && typeof option === "object" && !Array.isArray(option) && typeof option.value === "string"
          ? [{ value: option.value, label: uiString(option.label, scope, data) || option.value }] : []);
      const picked = Array.isArray(current) ? current.filter((one): one is string => typeof one === "string") : [];
      const tick = (value: string, on: boolean) => enter(options.map((option) => option.value).filter((one) => (one === value ? on : picked.includes(one))));
      const chips = component.displayStyle === "chips";
      if (many) {
        return wrap(
          <>
            {caption}
            <div role="group" aria-labelledby={captionId} className={chips ? "flex flex-wrap gap-1.5" : "flex min-w-0 flex-col"}>
              {options.map(({ value, label: name }) => {
                const box = { checked: picked.includes(value), disabled, onCheckedChange: (on: boolean) => tick(value, on) };
                return chips
                  ? <CheckboxRow key={value} {...box} className={CHIP}><bdi className="block truncate">{name}</bdi></CheckboxRow>
                  : <CardCheckbox key={value} {...box} label={name} />;
              })}
            </div>
          </>,
          chips ? undefined : "flex min-w-0 flex-col",
        );
      }
      if (chips) {
        return wrap(
          <>
            {caption}
            <RadioGroup aria-labelledby={captionId} value={picked[0] ?? null} disabled={disabled} onValueChange={(value) => enter([value])} className="flex flex-wrap gap-1.5">
              {options.map((option) => <RadioRow key={option.value} value={option.value} className={CHIP}><bdi className="block truncate">{option.label}</bdi></RadioRow>)}
            </RadioGroup>
          </>,
        );
      }
      return wrap(
        <>
          {captionOf(uid)}
          <Dropdown look="card" id={uid} label={label} value={picked[0] ?? ""} placeholder={t("widget.choose")} options={options} disabled={disabled} onValueChange={(value) => enter([value])} />
        </>,
      );
    }
    case "Slider": {
      const min = number("min") ?? 0;
      const max = number("max") ?? min + 1;
      const value = typeof current === "number" ? current : min;
      return wrap(
        <>
          <div className="flex min-w-0 items-baseline gap-2">
            {caption}
            <output className="ms-auto text-label tabular-nums text-ink-secondary">{amount(value)}</output>
          </div>
          <Slider label={label} valueText={amount} min={min} max={max} step={(max - min) / (number("steps") ?? 100)} value={value} disabled={disabled} onValueChange={enter} className="my-1" />
        </>,
        "flex min-w-0 flex-col gap-1",
      );
    }
    case "NumberStepper": {
      const min = number("min");
      return wrap(
        <>
          <span dir="auto" className="min-w-0 flex-1 text-body text-ink-secondary" aria-hidden="true">{label}</span>
          <NumberField label={label} value={typeof current === "number" ? current : min ?? 0} min={min} max={number("max")} step={number("step")} disabled={disabled} onValueChange={enter} />
        </>,
        "flex min-w-0 items-center gap-2",
      );
    }
    case "DateTimeInput": {
      const [date, time] = [dateIn(text) ?? "", timeIn(text) ?? ""];
      const [min, max] = [words("min"), words("max")];
      const both = component.enableDate === true && component.enableTime === true;
      const join = (onDate: string, atTime: string) => enter(onDate && atTime ? `${onDate}T${atTime}` : onDate || atTime);
      return wrap(
        <>
          {both ? caption : captionOf(uid)}
          <div role={both ? "group" : undefined} aria-labelledby={both ? captionId : undefined} className="flex min-w-0 flex-wrap gap-2">
            {component.enableDate === true && (
              <div style={DATE_OR_TIME}>
                <DateField id={both ? undefined : uid} label={both ? t("uiCard.date", { label }) : label} value={date} min={dateIn(min)} max={dateIn(max)} disabled={disabled} onValueChange={(next) => join(next, time)} />
              </div>
            )}
            {component.enableTime === true && (
              <div style={DATE_OR_TIME}>
                <TimePicker id={both ? undefined : uid} label={both ? t("uiCard.time", { label }) : label} value={time} min={min} max={max} disabled={disabled} onValueChange={(next) => join(date, next)} />
              </div>
            )}
          </div>
        </>,
        undefined,
        style && { ...style, minWidth: ROOM_FOR_A_TIME },
      );
    }
    default:
      return null;
  }
}
