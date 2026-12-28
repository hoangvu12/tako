import { createContext, useContext, useRef, useState, type MouseEvent, type Ref } from "react";
import { Check } from "@/icons";
import { cn } from "@/lib/cn";
import { Button, type ButtonLook } from "@/components/atoms/Button";
import { ChoiceLabel } from "@/components/atoms/ChoiceLabel";
import { IconButton } from "@/components/atoms/IconButton";
import { Radio, RadioGroup } from "@/components/atoms/Radio";
import { TextArea } from "@/components/atoms/TextArea";
import { TextField } from "@/components/atoms/TextField";
import { DateField } from "@/components/molecules/DateField";
import { Dropdown } from "@/components/molecules/Dropdown";
import { TimePicker } from "@/components/molecules/TimePicker";
import { WeekdayPicker } from "@/components/molecules/WeekdayPicker";
import { t } from "@/lib/i18n";
import {
  WIDGET_LIMITS, WIDGET_WEEKDAYS, threadActionTarget, widgetFieldOptions, widgetNumber, widgetString, widgetTakesOther, type WidgetActionEntry, type WidgetField, type WidgetNode, type WidgetOther, type WidgetValues,
} from "../../../../../../packages/shared/widget";
import { CardCheckbox, CardTextField } from "./CardFields";
import { widgetDaysCaption, widgetWeekdays } from "./widget-days";
import { isWidgetDot, widgetIcon, widgetIconFilled } from "./widget-icons";

export interface WidgetForm {
  uid: string;
  values: WidgetValues;
  setValue: (name: string, value: string | boolean) => void;
  other: WidgetOther;
  chooseOther: (name: string) => void;
  setOther: (name: string, text: string) => void;
  locked: boolean;
  invalid?: string;
  errorId: string;
  fields: ReadonlyMap<string, WidgetField>;
  actions: ReadonlyMap<string, WidgetActionEntry>;
  pendingRef?: string;
  sentRef?: string;
  press: (ref: string) => void;
  imagesAllowed: boolean;
  allowImages: () => void;
  labelled: ReadonlySet<string>;
  compact: boolean;
  name: string;
  choices: ReadonlyMap<string, readonly string[]>;
}

export const WIDGET_COMPACT_BELOW = 400;

const INERT: WidgetForm = {
  uid: "widget", values: {}, setValue: () => {}, other: {}, chooseOther: () => {}, setOther: () => {}, locked: true, errorId: "widget-error", fields: new Map(), actions: new Map(),
  press: () => {}, imagesAllowed: false, allowImages: () => {}, labelled: new Set(), compact: false, name: "", choices: new Map(),
};
const WidgetFormContext = createContext<WidgetForm>(INERT);
export const WidgetFormProvider = WidgetFormContext.Provider;
export const useWidgetForm = (): WidgetForm => useContext(WidgetFormContext);

export const widgetFieldId = (form: WidgetForm, name: string): string => `${form.uid}-field-${name}`;

export function widgetCanPress(form: WidgetForm, entry: WidgetActionEntry | undefined): entry is WidgetActionEntry {
  if (!entry) return false;
  return entry.client ? form.pendingRef === undefined : !form.locked;
}

export function WidgetGlyph({ name, size = 16, className }: { name: unknown; size?: number; className?: string }) {
  if (isWidgetDot(name)) {
    return (
      <span aria-hidden="true" className={cn("flex shrink-0 items-center justify-center", className)} style={{ width: size, height: size }}>
        <span className="size-[7px] rounded-full bg-current" />
      </span>
    );
  }
  const Icon = widgetIcon(name);
  return <Icon aria-hidden="true" size={size} strokeWidth={1.8} fill={widgetIconFilled(name) ? "currentColor" : "none"} className={cn("shrink-0", className)} />;
}
const BUTTON_LOOKS: Record<string, ButtonLook> = { primary: "primary", secondary: "secondary", outline: "quiet", quiet: "quiet", danger: "danger" };

export function widgetActionUrl(entry: WidgetActionEntry | undefined): string | undefined {
  const payload = entry?.client ? entry.action.payload : undefined;
  const url = payload && typeof payload === "object" && !Array.isArray(payload) ? payload.url : undefined;
  return typeof url === "string" && /^https?:\/\//i.test(url) ? url : undefined;
}

export function widgetThreadTarget(entry: WidgetActionEntry | undefined): { botId: string; threadId: string } | undefined {
  return entry?.client ? threadActionTarget(entry.action) : undefined;
}

export function WidgetButton({ actionRef, label, look, iconStart, iconEnd, block = false, disabled = false }: {
  actionRef: string;
  label?: string;
  look: string;
  iconStart?: unknown;
  iconEnd?: unknown;
  block?: boolean;
  disabled?: boolean;
}) {
  const form = useWidgetForm();
  const entry = form.actions.get(actionRef);
  const pending = form.pendingRef === actionRef;
  const sent = form.sentRef === actionRef;
  const icon = sent ? <Check /> : iconStart ? <WidgetGlyph name={iconStart} /> : undefined;
  const press = {
    "data-widget-ref": actionRef,
    disabled: disabled || !widgetCanPress(form, entry),
    busy: pending,
    onClick: (event: MouseEvent) => {
      event.stopPropagation();
      form.press(actionRef);
    },
  };
  if (!label) {
    return <IconButton {...press} label={entry?.label ?? ""} title={widgetActionUrl(entry) ?? entry?.label} look={look === "primary" ? "primary" : "filled"} size="card">{icon ?? (iconEnd ? <WidgetGlyph name={iconEnd} /> : null)}</IconButton>;
  }
  return (
    <Button {...press} title={[label, widgetActionUrl(entry)].filter(Boolean).join("\n")} look={BUTTON_LOOKS[look] ?? "secondary"} size="card" icon={icon} className={block ? "w-full" : undefined}>
      {iconEnd
        ? <span className="flex items-center gap-1.5"><bdi className="min-w-0 truncate">{label}</bdi><WidgetGlyph name={iconEnd} /></span>
        : <bdi>{label}</bdi>}
    </Button>
  );
}
export const OTHER_OPTION = " other";

export function useWidgetField(node: WidgetNode) {
  const form = useWidgetForm();
  const name = widgetString(node, "name") ?? "";
  const invalid = form.invalid === name;
  const disabled = form.locked || node.disabled === true;
  const required = node.required === true;
  const set = (value: string | boolean) => form.setValue(name, value);
  const label = spokenName(node, form.fields.get(name)?.label, name);
  const marks = {
    id: widgetFieldId(form, name),
    disabled,
    required,
    "data-widget-field": name,
    "aria-invalid": invalid || undefined,
    "aria-describedby": invalid ? form.errorId : undefined,
  };
  return {
    form, name, disabled, invalid, set,
    clear: node.clearable === true ? () => set("") : undefined,
    choose: (value: string) => (value === OTHER_OPTION ? form.chooseOther(name) : set(value)),
    text: typeof form.values[name] === "string" ? form.values[name] as string : "",
    takesOther: widgetTakesOther(node),
    other: Object.hasOwn(form.other, name) ? form.other[name] : undefined,
    picker: { ...marks, label },
    control: { ...marks, name, "aria-label": label },
  };
}

function spokenName(node: WidgetNode, recorded: string | undefined, name: string): string {
  return recorded && recorded !== name ? recorded : widgetString(node, "ariaLabel") ?? widgetString(node, "placeholder") ?? name;
}

export function useChosenByPress() {
  const isByKey = useRef(false);
  const [isChosenByPress, setChosenByPress] = useState(false);
  return {
    isChosenByPress,
    chose: () => setChosenByPress(!isByKey.current),
    hands: { onKeyDownCapture: () => { isByKey.current = true; }, onPointerDownCapture: () => { isByKey.current = false; } },
  };
}

export function WidgetOtherInput({ ref, name, focus }: { ref?: Ref<HTMLInputElement>; name: string; focus: boolean }) {
  const form = useWidgetForm();
  const invalid = form.invalid === name;
  return (
    <TextField
      ref={ref}
      size="card"
      wrong={invalid}
      dir="auto"
      data-widget-other={name}
      autoFocus={focus && !form.locked}
      value={form.other[name] ?? ""}
      disabled={form.locked}
      maxLength={WIDGET_LIMITS.fieldValue}
      placeholder={t("question.otherPlaceholder")}
      aria-label={t("question.otherPlaceholder")}
      aria-describedby={invalid ? form.errorId : undefined}
      onValueChange={(text) => form.setOther(name, text)}
    />
  );
}

export function WidgetSelect({ node }: { node: WidgetNode }) {
  const field = useWidgetField(node);
  const ownWords = useRef<HTMLInputElement>(null);
  const [hasPicked, setPicked] = useState(false);
  const isOther = field.other !== undefined;
  const options = widgetFieldOptions(node);
  return (
    <div className="flex w-full min-w-0 flex-col gap-2">
      <Dropdown
        {...field.picker}
        look="card"
        value={isOther ? OTHER_OPTION : field.text}
        placeholder={widgetString(node, "placeholder") ?? t("widget.choose")}
        options={field.takesOther ? [...options, { value: OTHER_OPTION, label: t("question.other") }] : options}
        onValueChange={(value) => { setPicked(true); field.choose(value); }}
        onClear={field.clear}
        focusAfterPick={() => ownWords.current}
      />
      {isOther && <WidgetOtherInput ref={ownWords} name={field.name} focus={hasPicked} />}
    </div>
  );
}

export function WidgetTimePicker({ node }: { node: WidgetNode }) {
  const field = useWidgetField(node);
  return (
    <TimePicker
      {...field.picker}
      value={field.text}
      min={widgetString(node, "min")}
      max={widgetString(node, "max")}
      step={widgetNumber(node, "step")}
      placeholder={widgetString(node, "placeholder")}
      onValueChange={field.set}
      onClear={field.clear}
    />
  );
}

export function WidgetDatePicker({ node }: { node: WidgetNode }) {
  const field = useWidgetField(node);
  const { required: _required, "aria-invalid": _wrong, ...picker } = field.picker;
  return (
    <DateField
      {...picker}
      wrong={field.invalid}
      value={field.text}
      min={widgetString(node, "min")}
      max={widgetString(node, "max")}
      placeholder={widgetString(node, "placeholder")}
      onValueChange={field.set}
      onClear={field.clear}
    />
  );
}

export function WidgetDayPicker({ node, labelledBy, end }: { node: WidgetNode; labelledBy?: string; end: boolean }) {
  const field = useWidgetField(node);
  const { id, "aria-describedby": describedBy, "aria-label": label } = field.control;
  const picked = field.text.split(",").filter((day) => WIDGET_WEEKDAYS.includes(day));
  return (
    <div className={cn("flex min-w-0 flex-col gap-1.5", end ? "items-end" : "items-start")}>
      <WeekdayPicker
        id={id}
        {...(labelledBy ? { "aria-labelledby": labelledBy } : { "aria-label": label })}
        aria-describedby={describedBy}
        days={widgetWeekdays()}
        picked={picked}
        onPick={(days) => field.set(days.join(","))}
        wrong={field.invalid}
        disabled={field.disabled}
        firstDay={{ "data-widget-field": field.name }}
      />
      <span aria-live="polite" className={cn("text-small", picked.length ? "text-ink-secondary" : field.invalid ? "text-danger" : "text-ink-tertiary")}>{widgetDaysCaption(field.text)}</span>
    </div>
  );
}

export function WidgetCheckbox({ node }: { node: WidgetNode }) {
  const field = useWidgetField(node);
  return <CardCheckbox {...field.control} label={widgetString(node, "label")} checked={field.form.values[field.name] === true} wrong={field.invalid} onCheckedChange={field.set} />;
}

export function WidgetRadioGroup({ node, labelledBy }: { node: WidgetNode; labelledBy?: string }) {
  const field = useWidgetField(node);
  const { id, required, disabled, "aria-describedby": describedBy, "aria-label": label } = field.control;
  const options = widgetFieldOptions(node);
  const isOther = field.other !== undefined;
  const { isChosenByPress, chose, hands } = useChosenByPress();
  return (
    <div className={cn("flex min-w-0 flex-col gap-2 touch:-mt-3", !isOther && "touch:-mb-3")} {...hands}>
      <RadioGroup
        id={id}
        {...(labelledBy ? { "aria-labelledby": labelledBy } : { label })}
        required={required}
        wrong={field.invalid}
        aria-describedby={describedBy}
        disabled={disabled}
        value={isOther ? OTHER_OPTION : field.text || null}
        onValueChange={(value) => { chose(); field.choose(value); }}
        className={cn("flex min-w-0", node.direction === "col" ? "flex-col gap-2.5 touch:gap-0" : "flex-wrap gap-x-[18px] gap-y-2")}
      >
        {(field.takesOther ? [...options, { value: OTHER_OPTION, label: t("question.other") }] : options).map((option, index) => (
          <ChoiceLabel key={option.value} size="card" box={<Radio value={option.value} wrong={field.invalid} data-widget-field={index === 0 ? field.name : undefined} />}>
            <span dir="auto" className="min-w-0">{option.label}</span>
          </ChoiceLabel>
        ))}
      </RadioGroup>
      {isOther && <WidgetOtherInput name={field.name} focus={isChosenByPress} />}
    </div>
  );
}

export function WidgetInput({ node }: { node: WidgetNode }) {
  const field = useWidgetField(node);
  return (
    <CardTextField
      {...field.control}
      wrong={field.invalid}
      type={widgetString(node, "inputType") ?? "text"}
      value={field.text}
      maxLength={WIDGET_LIMITS.fieldValue}
      placeholder={widgetString(node, "placeholder")}
      pattern={widgetString(node, "pattern")}
      onValueChange={field.set}
    />
  );
}

export function WidgetTextarea({ node }: { node: WidgetNode }) {
  const field = useWidgetField(node);
  return (
    <TextArea
      {...field.control}
      dir="auto"
      size="card"
      wrong={field.invalid}
      rows={widgetNumber(node, "rows") ?? 3}
      grows={node.autoResize === true}
      maxRows={widgetNumber(node, "maxRows")}
      value={field.text}
      maxLength={WIDGET_LIMITS.fieldValue}
      placeholder={widgetString(node, "placeholder")}
      onValueChange={field.set}
    />
  );
}
