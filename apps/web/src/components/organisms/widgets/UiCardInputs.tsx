import { useRef, useState, type CSSProperties, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { JsonValue } from "../../../../../../packages/shared/json";
import { uiAccessibleLabel, uiInputValue, uiString, uiTakesOwnWords, type UiComponent, type UiScope } from "../../../../../../packages/shared/ui-card";
import { WIDGET_LIMITS, WIDGET_WEEKDAYS } from "../../../../../../packages/shared/widget";
import { CheckboxRow } from "@/components/atoms/Checkbox";
import { NumberField } from "@/components/molecules/NumberField";
import { RadioGroup, RadioRow } from "@/components/atoms/Radio";
import { Slider } from "@/components/atoms/Slider";
import { TextArea } from "@/components/atoms/TextArea";
import { TextField } from "@/components/atoms/TextField";
import { DateField } from "@/components/molecules/DateField";
import { Dropdown } from "@/components/molecules/Dropdown";
import { TimePicker } from "@/components/molecules/TimePicker";
import { WeekdayPicker } from "@/components/molecules/WeekdayPicker";
import { AskChoices, AskReply, choiceLetter } from "@/components/organisms/message-cards/AskCard";
import { CARD_FIELD_SHARE, CardCaption, CardCheckbox, CardTextField, ROOM_FOR_A_TIME } from "./CardFields";
import { widgetDaysCaption, widgetWeekdays } from "./widget-days";

export interface UiInputPlace {
  uid: string;
  card: { components: UiComponent[]; dataModel?: JsonValue; done?: true };
  enter(componentId: string, scope: UiScope, value: JsonValue): void;
  pickOne?: { id: string; isSending: boolean; pick(value: string): void };
}

interface Choice {
  value: string;
  label: string;
  description?: string;
}

const OWN_WORDS = " own words";

function PickOneRows({ label, isTitle, options, picked, takesOwnWords, isLocked, at }: {
  label: string; isTitle: boolean; options: readonly Choice[]; picked?: string; takesOwnWords: boolean; isLocked: boolean; at: NonNullable<UiInputPlace["pickOne"]>;
}) {
  const [ownWords, setOwnWords] = useState("");
  const chosen = options.find((option) => option.value === picked);
  const pickLabelled = (words: string) => at.pick(options.find((option) => option.label === words)?.value ?? words);
  return (
    <>
      <div dir="auto" className={isTitle ? "min-w-0 break-words text-lead font-semibold text-ink" : "min-w-0 break-words text-body text-ink-secondary"}>{label}</div>
      <div className="-mb-2 mt-1 min-w-0">
        <AskChoices choices={options} label={label} picked={chosen ? [chosen.label] : []} sending={at.isSending ? chosen?.label ?? null : null} disabled={isLocked || (at.isSending && !chosen)} onPick={pickLabelled} />
        {takesOwnWords && !isLocked && (
          <div className="mt-px">
            <AskReply letter={choiceLetter(options.length)} label={t("question.somethingElse")} placeholder={t("question.somethingElse")} value={ownWords} onChange={setOwnWords} onSend={pickLabelled} sending={at.isSending} maxLength={WIDGET_LIMITS.fieldValue} />
          </div>
        )}
      </div>
    </>
  );
}

function ChoiceList({ id, label, options, picked, takesOwnWords, disabled, enter }: {
  id: string; label: string; options: readonly Choice[]; picked?: string; takesOwnWords: boolean; disabled: boolean; enter(value: string[]): void;
}) {
  const ownField = useRef<HTMLInputElement>(null);
  const isOffered = picked === undefined || options.some((option) => option.value === picked);
  const [isOwn, setOwn] = useState(!isOffered);
  const [ownWords, setOwnWords] = useState(isOffered ? "" : picked);
  const [hasChosen, setChosen] = useState(false);
  const listed = options.map(({ value, label: name, description }) => ({ value, label: name, ...(description ? { hint: description } : {}) }));
  return (
    <>
      <Dropdown look="card" id={id} label={label} value={isOwn ? OWN_WORDS : picked ?? ""} placeholder={t("widget.choose")}
        options={takesOwnWords ? [...listed, { value: OWN_WORDS, label: t("question.other") }] : listed} disabled={disabled}
        onValueChange={(value) => {
          setChosen(true);
          setOwn(value === OWN_WORDS);
          enter(value !== OWN_WORDS ? [value] : ownWords.trim() ? [ownWords.trim()] : []);
        }}
        focusAfterPick={() => ownField.current} />
      {isOwn && (
        <TextField ref={ownField} size="card" dir="auto" autoFocus={hasChosen && !disabled} value={ownWords} disabled={disabled} maxLength={WIDGET_LIMITS.fieldValue}
          placeholder={t("question.otherPlaceholder")} aria-label={t("question.otherPlaceholder")}
          onValueChange={(words) => {
            setOwnWords(words);
            enter(words.trim() ? [words.trim()] : []);
          }} />
      )}
    </>
  );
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
          ? [{ value: option.value, label: uiString(option.label, scope, data) || option.value, description: uiString(option.description, scope, data) || undefined }] : []);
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
      const pickOne = at.pickOne?.id === id ? at.pickOne : undefined;
      if (chips) {
        return wrap(
          <>
            {caption}
            <RadioGroup aria-labelledby={captionId} value={pickOne && !pickOne.isSending && !disabled ? null : picked[0] ?? null} disabled={disabled || pickOne?.isSending} onValueChange={(value) => (pickOne ? pickOne.pick(value) : enter([value]))} className="flex flex-wrap gap-1.5">
              {options.map((option) => <RadioRow key={option.value} value={option.value} className={CHIP}><bdi className="block truncate">{option.label}</bdi></RadioRow>)}
            </RadioGroup>
          </>,
        );
      }
      const takesOwnWords = uiTakesOwnWords(at.card, component);
      if (pickOne) {
        const isTitle = !at.card.components.some((one) => one.component === "Text");
        return wrap(<PickOneRows label={label} isTitle={isTitle} options={options} picked={picked[0]} takesOwnWords={takesOwnWords} isLocked={disabled} at={pickOne} />);
      }
      return wrap(
        <>
          {captionOf(uid)}
          <ChoiceList id={uid} label={label} options={options} picked={picked[0]} takesOwnWords={takesOwnWords} disabled={disabled} enter={enter} />
        </>,
      );
    }
    case "DayPicker": {
      const picked = Array.isArray(current) ? WIDGET_WEEKDAYS.filter((day) => current.includes(day)) : [];
      return wrap(
        <>
          {caption}
          <WeekdayPicker aria-labelledby={captionId} days={widgetWeekdays()} picked={picked} disabled={disabled} onPick={(days) => enter(WIDGET_WEEKDAYS.filter((day) => days.includes(day)))} />
          <span aria-live="polite" className={cn("text-small", picked.length ? "text-ink-secondary" : "text-ink-tertiary")}>{widgetDaysCaption(picked.join(","))}</span>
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
