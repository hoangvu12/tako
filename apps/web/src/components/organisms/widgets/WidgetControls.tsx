import { createContext, useContext, useState, type MouseEvent, type Ref } from "react";
import { Calendar, Check, ChevronsUpDown, X } from "@/icons";
import { cn } from "@/lib/cn";
import { Button, type ButtonLook } from "@/components/atoms/Button";
import { Checkbox } from "@/components/atoms/Checkbox";
import { FIELD_WORDS, fieldBox, fieldSize } from "@/components/atoms/field-look";
import { IconButton } from "@/components/atoms/IconButton";
import { Radio, RadioGroup } from "@/components/atoms/Radio";
import { TextArea } from "@/components/atoms/TextArea";
import { TextField } from "@/components/atoms/TextField";
import { t } from "@/lib/i18n";
import {
  WIDGET_LIMITS, threadActionTarget, widgetFieldOptions, widgetNumber, widgetString, widgetTakesOther, type WidgetActionEntry, type WidgetField, type WidgetNode, type WidgetOther, type WidgetValues,
} from "../../../../../../packages/shared/widget";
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
export const widgetPickerLook = (bare: boolean, wrong: boolean): string => cn(
  "disabled:cursor-default disabled:opacity-50",
  bare
    ? cn("h-9 min-w-0 max-w-full cursor-pointer rounded-field text-body font-medium text-ink not-forced-colors:outline-none ready:hover:bg-fill touch:h-11", wrong && "bg-danger-wash")
    : cn("block", FIELD_WORDS, fieldBox({ wrong }), fieldSize("card")),
);

export function WidgetClear({ label, onClear }: { label: string; onClear: () => void }) {
  return <IconButton label={t("widget.clear", { label })} size="row" onClick={onClear}><X size={14} /></IconButton>;
}

export function useWidgetField(node: WidgetNode) {
  const form = useWidgetForm();
  const name = widgetString(node, "name") ?? "";
  const invalid = form.invalid === name;
  const disabled = form.locked || node.disabled === true;
  const required = node.required === true;
  return {
    form, name, disabled, invalid,
    set: (value: string | boolean) => form.setValue(name, value),
    text: typeof form.values[name] === "string" ? form.values[name] as string : "",
    takesOther: widgetTakesOther(node),
    other: Object.hasOwn(form.other, name) ? form.other[name] : undefined,
    chooseOther: () => form.chooseOther(name),
    control: {
      id: widgetFieldId(form, name),
      name,
      disabled,
      required,
      "data-widget-field": name,
      "aria-invalid": invalid || undefined,
      "aria-describedby": invalid ? form.errorId : undefined,
      "aria-label": spokenName(node, form.fields.get(name)?.label, name),
    },
  };
}

function spokenName(node: WidgetNode, recorded: string | undefined, name: string): string {
  return recorded && recorded !== name ? recorded : widgetString(node, "ariaLabel") ?? widgetString(node, "placeholder") ?? name;
}

const OTHER_OPTION = " other";

export function WidgetSelect({ node, bare }: { node: WidgetNode; bare: boolean }) {
  const field = useWidgetField(node);
  const open = node.clearable === true;
  const choosingOther = field.other !== undefined;
  const select = (
    <span className={cn("relative min-w-0 items-center", bare ? "inline-flex" : "flex w-full")}>
      <select
        {...field.control}
        value={choosingOther ? OTHER_OPTION : field.text}
        onChange={(event) => (event.target.value === OTHER_OPTION ? field.chooseOther() : field.set(event.target.value))}
        className={cn(widgetPickerLook(bare, field.invalid), "appearance-none", bare ? "ps-2 pe-7 text-end [field-sizing:content]" : "pe-9", !field.text && !choosingOther && "text-ink-tertiary")}
      >
        <option value="" disabled={!open} hidden={!open}>{widgetString(node, "placeholder") ?? t("widget.choose")}</option>
        {widgetFieldOptions(node).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        {field.takesOther && <option value={OTHER_OPTION}>{t("question.other")}</option>}
      </select>
      <ChevronsUpDown aria-hidden="true" size={14} className={cn("pointer-events-none absolute text-ink-tertiary", bare ? "end-2" : "end-3")} />
    </span>
  );
  if (!field.takesOther) return select;
  return (
    <span className={cn("min-w-0 flex-col gap-2", bare ? "inline-flex items-end" : "flex w-full")}>
      {select}
      {choosingOther && <WidgetOtherInput name={field.name} disabled={field.disabled} focus />}
    </span>
  );
}

export function WidgetOtherInput({ name, disabled, focus, ref }: { name: string; disabled: boolean; focus: boolean; ref?: Ref<HTMLInputElement> }) {
  const form = useWidgetForm();
  const invalid = form.invalid === name;
  return (
    <TextField
      ref={ref}
      size="card"
      wrong={invalid}
      dir="auto"
      data-widget-other={name}
      autoFocus={focus && !disabled}
      value={form.other[name] ?? ""}
      disabled={disabled}
      maxLength={WIDGET_LIMITS.fieldValue}
      placeholder={t("question.otherPlaceholder")}
      aria-label={t("question.otherPlaceholder")}
      aria-describedby={invalid ? form.errorId : undefined}
      onValueChange={(text) => form.setOther(name, text)}
    />
  );
}

const DATE_INDICATOR =
  "[&::-webkit-calendar-picker-indicator]:absolute [&::-webkit-calendar-picker-indicator]:inset-0 [&::-webkit-calendar-picker-indicator]:size-full [&::-webkit-calendar-picker-indicator]:cursor-pointer [&::-webkit-calendar-picker-indicator]:opacity-0";

export function WidgetDatePicker({ node, bare }: { node: WidgetNode; bare: boolean }) {
  const field = useWidgetField(node);
  const placeholder = !field.text ? widgetString(node, "placeholder") : undefined;
  return (
    <span className={cn("min-w-0 items-center gap-1", bare ? "inline-flex" : "flex w-full")}>
      <span className={cn("relative flex min-w-0 items-center", !bare && "flex-1")}>
        <Calendar aria-hidden="true" size={14} className={cn("pointer-events-none absolute z-[1] text-ink-secondary", bare ? "start-2" : "start-3")} />
        <input
          {...field.control}
          type="date"
          value={field.text}
          min={widgetString(node, "min")}
          max={widgetString(node, "max")}
          onChange={(event) => field.set(event.target.value)}
          className={cn(
            widgetPickerLook(bare, field.invalid), "peer relative tabular-nums [color-scheme:var(--code-color-scheme)]", bare ? "ps-7 pe-2" : "ps-8", DATE_INDICATOR,
            placeholder && "text-transparent focus:text-ink",
          )}
        />
        {placeholder && (
          <span aria-hidden="true" className={cn("pointer-events-none absolute truncate text-body text-ink-tertiary peer-focus:hidden phone-typing:text-base", bare ? "start-7 end-2" : "start-8 end-3")}>
            {placeholder}
          </span>
        )}
      </span>
      {node.clearable === true && field.text && !field.disabled && (
        <WidgetClear label={field.control["aria-label"]} onClear={() => field.set("")} />
      )}
    </span>
  );
}

export function WidgetCheckbox({ node }: { node: WidgetNode }) {
  const field = useWidgetField(node);
  const checked = field.form.values[field.name] === true;
  const label = widgetString(node, "label");
  return (
    <label className={cn("flex min-h-11 min-w-0 items-center gap-3 text-body", field.disabled ? "text-ink-secondary" : "cursor-pointer text-ink")}>
      <Checkbox {...field.control} checked={checked} wrong={field.invalid} onCheckedChange={field.set} />
      {label && <span dir="auto" className="min-w-0 flex-1">{label}</span>}
    </label>
  );
}

export function WidgetRadioGroup({ node, labelledBy }: { node: WidgetNode; labelledBy?: string }) {
  const field = useWidgetField(node);
  const { id, required, disabled, "aria-describedby": describedBy, "aria-label": ariaLabel } = field.control;
  const options = widgetFieldOptions(node);
  const choosingOther = field.other !== undefined;
  const group = (
    <RadioGroup
      id={id}
      {...(labelledBy ? { "aria-labelledby": labelledBy } : { label: ariaLabel })}
      required={required}
      wrong={field.invalid}
      aria-describedby={describedBy}
      disabled={disabled}
      value={choosingOther ? OTHER_OPTION : field.text || null}
      onValueChange={(value) => (value === OTHER_OPTION ? field.chooseOther() : field.set(value))}
      className={cn("flex min-w-0", node.direction === "col" ? "flex-col gap-2.5" : "flex-wrap gap-x-[18px] gap-y-2")}
    >
      {(field.takesOther ? [...options, { value: OTHER_OPTION, label: t("question.other") }] : options).map((option, index) => (
        <label key={option.value} className={cn("inline-flex min-w-0 items-center gap-2 text-body touch:min-h-11", disabled ? "text-ink-secondary" : "cursor-pointer text-ink")}>
          <Radio value={option.value} wrong={field.invalid} data-widget-field={index === 0 ? field.name : undefined} />
          <span dir="auto" className="min-w-0">{option.label}</span>
        </label>
      ))}
    </RadioGroup>
  );
  if (!field.takesOther) return group;
  return (
    <div className="flex min-w-0 flex-col gap-2">
      {group}
      {choosingOther && <WidgetOtherInput name={field.name} disabled={field.disabled} focus />}
    </div>
  );
}

export function WidgetInput({ node, bare }: { node: WidgetNode; bare: boolean }) {
  const field = useWidgetField(node);
  const [illTyped, setIllTyped] = useState(false);
  return (
    <TextField
      {...field.control}
      size="card"
      wrong={field.invalid || illTyped}
      type={widgetString(node, "inputType") ?? "text"}
      dir="auto"
      value={field.text}
      maxLength={WIDGET_LIMITS.fieldValue}
      placeholder={widgetString(node, "placeholder")}
      pattern={widgetString(node, "pattern")}
      onValueChange={field.set}
      onBlur={({ currentTarget: { validity } }) => setIllTyped(!validity.valid && !validity.valueMissing)}
      className={bare ? "w-44 max-w-[60%]" : undefined}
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
