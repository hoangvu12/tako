import { useId, useState, type FormEvent, type ReactNode } from "react";

import { t } from "@/lib/i18n";
import type { AppField } from "../../../../../../packages/shared/connected-apps";
import { PasswordField } from "@/components/atoms/PasswordField";
import { TextArea } from "@/components/atoms/TextArea";
import { TextLink } from "@/components/atoms/TextButton";
import { TextField } from "@/components/atoms/TextField";
import { Dropdown } from "@/components/molecules/Dropdown";
import { SwitchRow } from "@/components/molecules/ControlRows";
import { Fields, FormField, RowForm, SubmitRow, type FormFieldControl } from "./form-parts";

export type FieldValues = Record<string, unknown>;

export function fieldValues(fields: readonly AppField[], typed: FieldValues): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const field of fields) {
    const value = typed[field.name];
    if (field.kind === "yes-no") { values[field.name] = value === true; continue; }
    const written = String(value ?? "");
    const text = field.kind === "secret" ? written : written.trim();
    if (!text) continue;
    values[field.name] = field.kind === "number" ? Number(text) : text;
  }
  return values;
}

export function fieldProblems(fields: readonly AppField[], typed: FieldValues): Record<string, string> {
  const problems: Record<string, string> = {};
  for (const field of fields) {
    if (field.kind === "yes-no") continue;
    const text = String(typed[field.name] ?? "").trim();
    if (!text) { if (field.required) problems[field.name] = t("connectApps.field.required", { field: field.label }); }
    else if (field.kind === "number" && !Number.isFinite(Number(text))) problems[field.name] = t("connectApps.field.number", { field: field.label });
  }
  return problems;
}

export function HelpText({ text }: { text: string }) {
  const plain = text.replace(/<br\s*\/?>/g, "\n").replace(/^(?:#{1,6}[ \t]+|```.*$|-{3,}[ \t]*$)/gm, "").replace(/\*\*|`/g, "").replace(/\n\s*\n\s*/g, "\n\n").trim();
  const parts = plain.split(/(\[[^\]]+\]\(https:\/\/[^)\s]+\)|https:\/\/[^\s)]+[^\s).,])/g);
  return (
    <>
      {parts.map((part, index) => {
        const named = /^\[([^\]]+)\]\((https:\/\/[^)\s]+)\)$/.exec(part);
        const url = named?.[2] ?? (part.startsWith("https://") ? part : null);
        return url ? <TextLink key={index} href={url} target="_blank" rel="noopener noreferrer">{named?.[1] ?? url}</TextLink> : part;
      })}
    </>
  );
}

function linesOf(fields: readonly AppField[]): [AppField, AppField?][] {
  const port = fields.some((field) => field.name === "host") ? fields.find((field) => field.name === "port") : undefined;
  return fields.filter((field) => field !== port).map((field) => field.name === "host" && port ? [field, port] : [field]);
}

function FieldInput({ field, value, onChange, control: { wrong, ...given } }: { field: AppField; value: string; onChange: (value: string) => void; control: FormFieldControl }) {
  const common = { ...given, name: field.name, required: field.required, value, onValueChange: onChange };
  if (field.kind === "choice") return <Dropdown {...common} aria-invalid={wrong || undefined} look="field" options={[{ value: "", label: t("connectApps.field.choose") }, ...(field.choices ?? [])]} />;
  if (field.kind === "long-text") return <TextArea {...common} wrong={wrong} rows={4} spellCheck={false} />;
  if (field.kind === "secret") return <PasswordField {...common} wrong={wrong} autoComplete="off" showLabel={t("automations.address.revealSecret")} />;
  return <TextField {...common} wrong={wrong} autoComplete="off" autoCapitalize="none" spellCheck={false} inputMode={field.kind === "number" ? "decimal" : undefined} />;
}

export function AppFieldsForm({ fields, start, top, busyLabel, busy, problem, onSubmit, onCancel }: {
  fields: readonly AppField[];
  start?: FieldValues;
  top?: ReactNode;
  busyLabel: string;
  busy: boolean;
  problem?: string | null;
  onSubmit: (values: Record<string, unknown>) => void;
  onCancel?: () => void;
}) {
  const id = useId();
  const [typed, setTyped] = useState<FieldValues>(start ?? {});
  const [checked, setChecked] = useState(false);
  const lines = linesOf(fields.filter((field) => field.kind !== "yes-no"));
  const problems = checked ? fieldProblems(fields, typed) : {};
  const set = (name: string, value: string | boolean) => setTyped((now) => ({ ...now, [name]: value }));

  const submit = (event: FormEvent<HTMLFormElement>) => {
    if (busy) return;
    const found = fieldProblems(fields, typed);
    setChecked(true);
    const first = lines.flat().find((field) => field && found[field.name]);
    if (first) { event.currentTarget.querySelector<HTMLElement>(`[name="${CSS.escape(first.name)}"]`)?.focus(); return; }
    onSubmit(fieldValues(fields, typed));
  };

  const typedField = (field: AppField, required = field.required) => (
    <FormField key={field.name} id={`${id}-${field.name}`} label={required ? field.label : t("connectApps.field.optional", { field: field.label })} help={field.help && <HelpText text={field.help} />} problem={problems[field.name]}>
      {(control) => <FieldInput field={field} value={String(typed[field.name] ?? "")} onChange={(value) => set(field.name, value)} control={control} />}
    </FormField>
  );

  return (
    <RowForm noValidate data-app-fields="" onSubmit={submit}>
      {top}
      <Fields>
        {lines.map(([field, port]) => port
          ? <div key={field.name} className="grid grid-cols-[minmax(0,1fr)_120px] gap-2.5">{typedField(field)}{typedField(port, true)}</div>
          : typedField(field))}
      </Fields>
      {fields.filter((field) => field.kind === "yes-no").map((field) => (
        <SwitchRow key={field.name} title={field.label} hint={field.help && <HelpText text={field.help} />} checked={typed[field.name] === true} onChange={(on) => set(field.name, on)} />
      ))}
      <SubmitRow problem={problem} busy={busy} busyHint={busyLabel} label={t("connectors.action.connect")} onCancel={onCancel} />
    </RowForm>
  );
}
