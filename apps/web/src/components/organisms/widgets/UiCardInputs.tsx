import { useEffect, useState, type CSSProperties, type ReactNode } from "react";
import { Minus, Plus } from "@/icons";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { JsonValue } from "../../../../../../packages/shared/json";
import { uiAccessibleLabel, uiInputValue, uiString, type UiComponent, type UiScope } from "../../../../../../packages/shared/ui-card";
import type { WidgetNode, WidgetValues } from "../../../../../../packages/shared/widget";
import { BareField } from "@/components/atoms/BareField";
import { CheckboxRow } from "@/components/atoms/Checkbox";
import { fieldBox } from "@/components/atoms/field-look";
import { IconButton } from "@/components/atoms/IconButton";
import { RadioGroup, RadioRow } from "@/components/atoms/Radio";
import { Slider } from "@/components/atoms/Slider";
import {
  WidgetCheckbox, WidgetDatePicker, WidgetFormProvider, widgetFieldId, type WidgetForm,
} from "./WidgetControls";
import { WIDGET_CAPTION, WIDGET_FIELD_SHARE, WidgetFieldView } from "./WidgetFields";
import { WidgetTimePicker } from "./WidgetTimePicker";

export interface UiInputPlace {
  uid: string;
  card: { components: UiComponent[]; dataModel?: JsonValue; done?: true };
  enter(componentId: string, scope: UiScope, value: JsonValue): void;
}

const COLUMN = { axis: "col", gap: 8 } as const;

function form(uid: string, locked: boolean, values: WidgetValues, set: (name: string, value: string | boolean) => void, labels: Record<string, string>): WidgetForm {
  return {
    uid, values, setValue: set, other: {}, chooseOther: () => {}, setOther: () => {}, locked, errorId: `${uid}-error`,
    fields: new Map(Object.entries(labels).map(([name, label]) => [name, { name, type: "Input", label, node: { type: "Input", id: name } }])),
    actions: new Map(), press: () => {}, imagesAllowed: false, allowImages: () => {}, labelled: new Set(), compact: false, name: "", choices: new Map(),
  };
}

const fieldName = (id: string, scope: UiScope) => `${id}${scope.path}`.replace(/[^\w-]/g, "-");

const DATE = /^\d{4}-\d{2}-\d{2}/;
const TIME = /(?:^|T)(\d{2}:\d{2})$/;

function dateTimeParts(value: string) {
  return { date: DATE.exec(value)?.[0] ?? "", time: TIME.exec(value)?.[1] ?? "" };
}

const CHIP = cn(
  "relative inline-flex h-8 max-w-full items-center rounded-full bg-fill px-3 text-label text-ink-secondary ready:hover:bg-fill-hover ready:hover:text-ink",
  "data-checked:[--focus-tint:var(--color-focus-on-primary)] data-checked:bg-primary data-checked:text-primary-ink data-checked:ready:hover:bg-primary-hover data-checked:ready:hover:text-primary-ink",
  "touch:h-9 touch:px-3.5 max-sm:text-lead touch:before:absolute touch:before:inset-x-0 touch:before:-inset-y-1 touch:before:content-['']",
);
const amount = (value: number) => value.toLocaleString(undefined, { maximumFractionDigits: 2 });

function Caption({ id, htmlFor, children }: { id?: string; htmlFor?: string; children: ReactNode }) {
  return htmlFor
    ? <label id={id} htmlFor={htmlFor} dir="auto" className={WIDGET_CAPTION}>{children}</label>
    : <div id={id} dir="auto" className={WIDGET_CAPTION}>{children}</div>;
}

function NumberStepper({ id, label, value, min, max, step, disabled, set }: {
  id: string; label: string; value: number; min?: number; max?: number; step: number; disabled: boolean; set: (value: number) => void;
}) {
  const [typed, setTyped] = useState(String(value));
  useEffect(() => setTyped(String(value)), [value]);
  const fits = (next: number) => Number.isFinite(next) && !(min !== undefined && next < min) && !(max !== undefined && next > max);
  const by = (delta: number) => {
    const next = Math.round((value + delta) * 1e6) / 1e6;
    if (fits(next)) set(next);
  };
  return (
    <div role="group" aria-label={label} className={cn("inline-flex h-10 shrink-0 items-center gap-0.5 self-start px-1.5 touch:h-11", fieldBox({}), "w-auto", disabled && "opacity-50")}>
      <IconButton label={t("uiCard.fewer")} size="row" disabled={disabled || !fits(value - step)} onClick={() => by(-step)}><Minus size={14} /></IconButton>
      <BareField
        id={id}
        inputMode="decimal"
        aria-label={label}
        disabled={disabled}
        value={typed}
        onValueChange={(text) => {
          setTyped(text);
          const next = Number(text);
          if (text.trim() && fits(next)) set(next);
        }}
        onBlur={() => setTyped(String(value))}
        onKeyDown={(event) => {
          if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
          event.preventDefault();
          by(event.key === "ArrowUp" ? step : -step);
        }}
        className="h-7 w-9 rounded-square text-center text-body font-medium tabular-nums touch:h-11 touch:w-11"
      />
      <IconButton label={t("uiCard.more")} size="row" disabled={disabled || !fits(value + step)} onClick={() => by(step)}><Plus size={14} /></IconButton>
    </div>
  );
}

export function UiCardInput({ component, scope, at, style }: { component: UiComponent; scope: UiScope; at: UiInputPlace; style?: CSSProperties }): ReactNode {
  const { id } = component;
  const data = at.card.dataModel;
  const name = fieldName(id, scope);
  const uid = `${at.uid}-${name}`;
  const locked = at.card.done === true;
  const label = uiString(component.label, scope, data) || undefined;
  const spoken = label ?? uiAccessibleLabel(component) ?? "";
  const current = uiInputValue(at.card, component, scope);
  const enter = (value: JsonValue) => at.enter(id, scope, value);
  const wrap = (children: ReactNode, className = "flex min-w-0 flex-col gap-1.5") => (
    <div data-ui-component={id} style={style} className={className}>{children}</div>
  );
  const text = typeof current === "string" ? current : "";

  switch (component.component) {
    case "TextField": {
      const long = component.variant === "longText";
      const node: WidgetNode = {
        type: long ? "Textarea" : "Input", id, name, label: spoken, placeholder: uiString(component.placeholder, scope, data) || undefined,
        ...(component.variant === "number" ? { inputType: "number" } : {}),
      };
      return wrap(
        <WidgetFormProvider value={form(uid, locked, { [name]: text }, (_, value) => enter(String(value)), { [name]: spoken })}>
          <WidgetFieldView node={node} where={COLUMN} />
        </WidgetFormProvider>,
        "min-w-0",
      );
    }
    case "CheckBox":
      return wrap(
        <WidgetFormProvider value={form(uid, locked, { [name]: current === true }, (_, value) => enter(value === true), { [name]: spoken })}>
          <WidgetCheckbox node={{ type: "Checkbox", id, name, label: spoken }} />
        </WidgetFormProvider>,
        "min-w-0",
      );
    case "ChoicePicker": {
      const many = component.variant === "multipleSelection";
      const options = (Array.isArray(component.options) ? component.options : []).flatMap((option) =>
        option && typeof option === "object" && !Array.isArray(option) && typeof option.value === "string"
          ? [{ value: option.value, label: uiString(option.label, scope, data) || option.value }] : []);
      const picked = Array.isArray(current) ? current.filter((one): one is string => typeof one === "string") : [];
      const pick = (value: string, on: boolean) => enter(many ? options.map((option) => option.value).filter((one) => (one === value ? on : picked.includes(one))) : on ? [value] : []);
      if (component.displayStyle === "chips") {
        return wrap(
          <fieldset disabled={locked} className="m-0 min-w-0 border-0 p-0">
            <legend id={`${uid}-label`} dir="auto" className={cn(WIDGET_CAPTION, "mb-1.5 p-0")}>{spoken}</legend>
            {many ? (
              <div className="flex flex-wrap gap-1.5">
                {options.map((option) => (
                  <CheckboxRow key={option.value} value={option.value} checked={picked.includes(option.value)} disabled={locked} onCheckedChange={(on) => pick(option.value, on)} className={CHIP}>
                    <bdi className="block truncate">{option.label}</bdi>
                  </CheckboxRow>
                ))}
              </div>
            ) : (
              <RadioGroup aria-labelledby={`${uid}-label`} value={picked[0] ?? null} disabled={locked} onValueChange={(value) => pick(value, true)} className="flex flex-wrap gap-1.5">
                {options.map((option) => <RadioRow key={option.value} value={option.value} className={CHIP}><bdi className="block truncate">{option.label}</bdi></RadioRow>)}
              </RadioGroup>
            )}
          </fieldset>,
          "min-w-0",
        );
      }
      if (!many) {
        return wrap(
          <WidgetFormProvider value={form(uid, locked, { [name]: picked[0] ?? "" }, (_, value) => pick(String(value), true), { [name]: spoken })}>
            <WidgetFieldView node={{ type: "Select", id, name, label: spoken, options }} where={COLUMN} />
          </WidgetFormProvider>,
          "min-w-0",
        );
      }
      const values = Object.fromEntries(options.map((option) => [option.value, picked.includes(option.value)]));
      return wrap(
        <div role="group" aria-labelledby={`${uid}-label`} className="flex min-w-0 flex-col">
          <Caption id={`${uid}-label`}>{spoken}</Caption>
          <WidgetFormProvider value={form(uid, locked, values, (value, on) => pick(value, on === true), Object.fromEntries(options.map((option) => [option.value, option.label])))}>
            {options.map((option) => <WidgetCheckbox key={option.value} node={{ type: "Checkbox", id: option.value, name: option.value, label: option.label }} />)}
          </WidgetFormProvider>
        </div>,
        "min-w-0",
      );
    }
    case "Slider": {
      const min = typeof component.min === "number" ? component.min : 0;
      const max = typeof component.max === "number" ? component.max : min + 1;
      const value = typeof current === "number" ? current : min;
      const steps = typeof component.steps === "number" ? component.steps : 100;
      return wrap(
        <>
          <div className="flex min-w-0 items-baseline gap-2">
            <Caption>{spoken}</Caption>
            <output className="ms-auto text-label tabular-nums text-ink-secondary">{amount(value)}</output>
          </div>
          <Slider label={spoken} valueText={amount} min={min} max={max} step={(max - min) / steps} value={value} disabled={locked} onValueChange={enter} className="my-1" />
        </>,
        "flex min-w-0 flex-col gap-1",
      );
    }
    case "NumberStepper": {
      const min = typeof component.min === "number" ? component.min : undefined;
      const value = typeof current === "number" ? current : min ?? 0;
      return wrap(
        <>
          <span dir="auto" className="min-w-0 text-[14px] leading-5 text-ink-secondary" aria-hidden="true">{spoken}</span>
          <span className="flex-1" />
          <NumberStepper id={uid} label={spoken} value={value} min={min} max={typeof component.max === "number" ? component.max : undefined}
            step={typeof component.step === "number" ? component.step : 1} disabled={locked} set={enter} />
        </>,
        "flex min-w-0 items-center gap-2",
      );
    }
    case "DateTimeInput": {
      const parts = dateTimeParts(text);
      const join = (date: string, time: string) => enter(date && time ? `${date}T${time}` : date || time);
      const bound = (field: "min" | "max") => uiString(component[field], scope, data);
      const both = component.enableDate === true && component.enableTime === true;
      const values = { [`${name}-date`]: parts.date, [`${name}-time`]: parts.time };
      const set = (field: string, value: string | boolean) => (field.endsWith("-date") ? join(String(value), parts.time) : join(parts.date, String(value)));
      const date = component.enableDate === true && (
        <div className="flex min-w-0 flex-col" style={{ flex: WIDGET_FIELD_SHARE }}>
          <WidgetDatePicker node={{ type: "DatePicker", id, name: `${name}-date`, min: DATE.exec(bound("min"))?.[0], max: DATE.exec(bound("max"))?.[0] }} bare={false} />
        </div>
      );
      const time = component.enableTime === true && (
        <div className="flex min-w-0 flex-col" style={{ flex: WIDGET_FIELD_SHARE }}>
          <WidgetTimePicker node={{ type: "TimePicker", id, name: `${name}-time`, min: /^\d{2}:\d{2}$/.test(bound("min")) ? bound("min") : undefined, max: /^\d{2}:\d{2}$/.test(bound("max")) ? bound("max") : undefined }} bare={false} />
        </div>
      );
      const labels = both ? { [`${name}-date`]: t("uiCard.date", { label: spoken }), [`${name}-time`]: t("uiCard.time", { label: spoken }) } : { [`${name}-date`]: spoken, [`${name}-time`]: spoken };
      const fields = form(uid, locked, values, set, labels);
      return wrap(
        <WidgetFormProvider value={fields}>
          <Caption id={`${uid}-label`} htmlFor={both ? undefined : widgetFieldId(fields, component.enableDate === true ? `${name}-date` : `${name}-time`)}>{spoken}</Caption>
          <div role={both ? "group" : undefined} aria-labelledby={both ? `${uid}-label` : undefined} className="flex min-w-0 flex-wrap gap-2">{date}{time}</div>
        </WidgetFormProvider>,
      );
    }
    default:
      return null;
  }
}
