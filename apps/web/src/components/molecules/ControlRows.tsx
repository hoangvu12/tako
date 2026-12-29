import { useId, type ReactNode } from "react";
import type { GlyphIcon } from "@/icons";
import { cn } from "@/lib/cn";
import { Icon } from "@/components/atoms/icons/Icon";
import { Pressable } from "@/components/atoms/Pressable";
import { RadioRow } from "@/components/atoms/Radio";
import { Switch } from "@/components/atoms/Switch";
import { Dropdown, type DropdownOption } from "./Dropdown";
import { HintOrError, rowCls, RowText, RowMark, RowIcon } from "./Row";

export function SwitchRow({ title, hint, error, icon, leading, checked, onChange, disabled, label, tooltip, extra, wholeRow = false, "data-advanced-switch": advancedSwitch, ...rest }: {
  title: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  icon?: GlyphIcon;
  leading?: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void | Promise<unknown>;
  disabled?: boolean;
  label?: string;
  tooltip?: string;
  extra?: ReactNode;
  wholeRow?: boolean;
  "data-advanced-switch"?: string;
  "data-panel-row"?: string;
  "data-sheet-row"?: string;
}) {
  const hintId = useId();
  const Row = wholeRow ? "label" : "div";
  return (
    <Row {...rest} className={cn(rowCls, wholeRow && "cursor-pointer")}>
      {icon && <RowIcon icon={icon} />}
      {leading && <RowMark>{leading}</RowMark>}
      <RowText title={title} hint={error ? <HintOrError hint={hint} error={error} /> : hint} hintId={hintId} />
      {extra}
      <Switch
        data-advanced-switch={advancedSwitch}
        aria-describedby={hint || error ? hintId : undefined}
        checked={checked}
        disabled={disabled}
        title={tooltip}
        aria-label={label ?? (typeof title === "string" ? title : undefined)}
        onCheckedChange={onChange}
      />
    </Row>
  );
}

export function SelectRow<V extends string>({ title, hint, error, leading, value, options, onChange, disabled, label, tooltip, wholeValue = false, ...rest }: {
  title: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  leading?: ReactNode;
  value: V;
  wholeValue?: boolean;
  options: readonly DropdownOption<V>[];
  onChange: (value: V) => void;
  disabled?: boolean;
  label?: string;
  tooltip?: string;
  "data-panel-row"?: string;
  "data-panel-select"?: string;
  "data-sheet-row"?: string;
}) {
  return (
    <div
      data-panel-row={rest["data-panel-row"]}
      data-sheet-row={rest["data-sheet-row"]}
      data-select-row=""
      className={cn(
        rowCls,
        "relative",
        "has-[[role=combobox]:focus-visible]:outline-2 has-[[role=combobox]:focus-visible]:-outline-offset-2 has-[[role=combobox]:focus-visible]:outline-focus has-[[role=combobox]:disabled]:opacity-45",
      )}
    >
      {leading && <RowMark>{leading}</RowMark>}
      <RowText title={title} hint={error ? <HintOrError hint={hint} error={error} /> : hint} />
      <Dropdown
        look="bare"
        data-panel-select={rest["data-panel-select"]}
        label={label ?? (typeof title === "string" ? title : "")}
        title={tooltip}
        value={value}
        options={options}
        disabled={disabled}
        onValueChange={onChange}
        className={cn("text-ink-secondary focus-visible:outline-none after:absolute after:inset-0 after:rounded-lg after:content-['']", wholeValue ? "shrink-0" : "max-w-[50%]")}
      />
    </div>
  );
}

export function CheckRow({ title, hint, leading, checked, onClick, disabled, role = "checkbox", ...rest }: {
  title: ReactNode;
  hint?: ReactNode;
  leading?: ReactNode;
  checked: boolean;
  onClick: () => void;
  disabled?: boolean;
  role?: "checkbox" | "radio";
  tabIndex?: number;
  "data-panel-choice"?: string;
  "data-sheet-row"?: string;
  "data-bot-id"?: string;
  "aria-label"?: string;
}) {
  return (
    <Pressable
      look="row"
      {...rest}
      role={role}
      aria-checked={checked}
      disabled={disabled}
      onClick={onClick}
      className={rowCls}
    >
      {leading}
      <RowText title={title} hint={hint} />
      <span className="flex w-3 shrink-0 justify-end text-ink max-sm:w-5">{checked && <Icon name="check" size={12} className="max-sm:size-5" />}</span>
    </Pressable>
  );
}

export function ChoiceRow({ value, title, hint, onClick, ...rest }: { value: string; title: ReactNode; hint?: ReactNode; onClick?: () => void; "data-panel-choice"?: string }) {
  return (
    <RadioRow {...rest} value={value} onClick={onClick} className={cn(rowCls, "group/choice w-full ready:hover:bg-ink/[0.035] ready:active:bg-ink/[0.05]")}>
      <RowText title={title} hint={hint} />
      <span className="invisible flex w-3 shrink-0 justify-end text-ink group-data-checked/choice:visible max-sm:w-5"><Icon name="check" size={12} className="max-sm:size-5" /></span>
    </RadioRow>
  );
}
