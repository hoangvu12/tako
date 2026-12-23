import { useId, useRef, useState, type FormEvent } from "react";

import { t } from "@/lib/i18n";
import type { AppField } from "../../../../../packages/shared/connected-apps";
import { Select } from "../Select";
import { Switch } from "../SettingsPrimitives";

export type FieldValues = Record<string, string | boolean>;

export function fieldValues(fields: readonly AppField[], typed: FieldValues): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const field of fields) {
    const value = typed[field.name];
    if (field.kind === "yes-no") { values[field.name] = value === true; continue; }
    const text = typeof value === "string" ? (field.kind === "secret" ? value : value.trim()) : "";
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
        return url ? <a key={index} className="ca-link" href={url} target="_blank" rel="noopener noreferrer">{named?.[1] ?? url}</a> : part;
      })}
    </>
  );
}

export function AppFieldsForm({ fields, submitLabel, busyLabel, busy, problem, onSubmit, onCancel }: {
  fields: readonly AppField[];
  submitLabel: string;
  busyLabel: string;
  busy: boolean;
  problem?: string | null;
  onSubmit: (values: Record<string, unknown>) => void;
  onCancel?: () => void;
}) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const [typed, setTyped] = useState<FieldValues>({});
  const [checked, setChecked] = useState(false);
  const problems = checked ? fieldProblems(fields, typed) : {};
  const set = (name: string, value: string | boolean) => setTyped((now) => ({ ...now, [name]: value }));

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    const found = fieldProblems(fields, typed);
    setChecked(true);
    const first = fields.find((field) => found[field.name]);
    if (first) { form.current?.querySelector<HTMLElement>(`[name="${CSS.escape(first.name)}"]`)?.focus(); return; }
    onSubmit(fieldValues(fields, typed));
  };

  return (
    <form ref={form} className="ca-fields" noValidate data-app-fields="" onSubmit={submit}>
      {fields.map((field) => {
        const input = `${id}-${field.name}`;
        const wrong = problems[field.name];
        const described = [field.help ? `${input}-help` : "", wrong ? `${input}-problem` : ""].filter(Boolean).join(" ") || undefined;
        const common = { id: input, name: field.name, "aria-describedby": described, "aria-invalid": wrong ? true : undefined, "aria-required": field.required || undefined };
        const text = String(typed[field.name] ?? "");
        if (field.kind === "yes-no") {
          return (
            <div key={field.name} className="ca-field-switch">
              <span>{field.label}{field.help && <small id={`${input}-help`}><HelpText text={field.help} /></small>}</span>
              <Switch checked={typed[field.name] === true} aria-label={field.label} aria-describedby={described} onClick={() => set(field.name, typed[field.name] !== true)} />
            </div>
          );
        }
        return (
          <div key={field.name} className="ca-kit-field">
            <label htmlFor={input}>{field.required ? field.label : t("connectApps.field.optional", { field: field.label })}</label>
            {field.kind === "choice" ? (
              <Select {...common} size="sm" value={text} onChange={(event) => set(field.name, event.target.value)}>
                <option value="">{t("connectApps.field.choose")}</option>
                {(field.choices ?? []).map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
              </Select>
            ) : field.kind === "long-text" ? (
              <textarea {...common} className="ca-kit-input" rows={4} spellCheck={false} value={text} onChange={(event) => set(field.name, event.target.value)} />
            ) : (
              <input {...common} type={field.kind === "secret" ? "password" : "text"} inputMode={field.kind === "number" ? "decimal" : undefined}
                autoComplete="off" autoCapitalize="none" spellCheck={false} value={text} onChange={(event) => set(field.name, event.target.value)} />
            )}
            {field.help && <small id={`${input}-help`}><HelpText text={field.help} /></small>}
            {wrong && <small id={`${input}-problem`} data-tone="danger">{wrong}</small>}
          </div>
        );
      })}
      <p role="alert" className="ca-field-problem">{problem}</p>
      <div className="ca-connect-row">
        <button type="submit" className="ca-primary" disabled={busy} aria-busy={busy || undefined}><span>{busy ? busyLabel : submitLabel}</span></button>
        {onCancel && <button type="button" className="ca-link ca-cancel" data-cancel="" onClick={onCancel}>{t("common.cancel")}</button>}
      </div>
    </form>
  );
}
