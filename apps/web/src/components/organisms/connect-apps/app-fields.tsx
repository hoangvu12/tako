import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";

import { t } from "@/lib/i18n";
import type { AppField } from "../../../../../../packages/shared/connected-apps";
import { PasswordField } from "@/components/atoms/PasswordField";
import { TextArea } from "@/components/atoms/TextArea";
import { TextLink } from "@/components/atoms/TextButton";
import { TextField } from "@/components/atoms/TextField";
import { Dropdown } from "@/components/molecules/Dropdown";
import { Switch } from "@/components/atoms/Switch";
import { ActionRow, FormField, SubmitRow } from "./detail-kit";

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

function inOrder(fields: readonly AppField[]): AppField[] {
  const port = fields.some((field) => field.name === "host") ? fields.find((field) => field.name === "port") : undefined;
  const typed = fields.filter((field) => field.kind !== "yes-no" && field !== port).flatMap((field) => field.name === "host" && port ? [field, port] : [field]);
  return [...typed, ...fields.filter((field) => field.kind === "yes-no")];
}

export function AppFieldsForm({ fields: asked, start, top, busyLabel, busy, problem, onSubmit, onCancel }: {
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
  const form = useRef<HTMLFormElement>(null);
  const [typed, setTyped] = useState<FieldValues>(start ?? {});
  const [checked, setChecked] = useState(false);
  const fields = inOrder(asked);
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
    <form ref={form} noValidate data-app-fields="" onSubmit={submit}>
      {top}
      <div className="ca-form">
        {fields.filter((field) => field.kind !== "yes-no").map((field, index, all) => {
          const text = String(typed[field.name] ?? "");
          const change = (value: string) => set(field.name, value);
          const narrow = field.name === "port" && all[index - 1]?.name === "host";
          return (
            <FormField key={field.name} id={`${id}-${field.name}`} narrow={narrow} label={field.required || narrow ? field.label : t("connectApps.field.optional", { field: field.label })}
              help={field.help && <HelpText text={field.help} />} problem={problems[field.name]}>
              {({ wrong, ...given }) => {
                const common = { ...given, name: field.name, required: field.required };
                if (field.kind === "choice") {
                  return (
                    <Dropdown {...common} aria-invalid={wrong || undefined} look="field" value={text} onValueChange={change}
                      options={[{ value: "", label: t("connectApps.field.choose") }, ...(field.choices ?? [])]} />
                  );
                }
                if (field.kind === "long-text") return <TextArea {...common} wrong={wrong} rows={4} spellCheck={false} value={text} onValueChange={change} />;
                if (field.kind === "secret") return <PasswordField {...common} wrong={wrong} autoComplete="off" showLabel={t("automations.address.revealSecret")} value={text} onValueChange={change} />;
                return <TextField {...common} wrong={wrong} autoComplete="off" autoCapitalize="none" spellCheck={false} inputMode={field.kind === "number" ? "decimal" : undefined} value={text} onValueChange={change} />;
              }}
            </FormField>
          );
        })}
      </div>
      {fields.filter((field) => field.kind === "yes-no").map((field) => (
        <ActionRow key={field.name} name={field.label} hint={field.help && <span id={`${id}-${field.name}-help`}><HelpText text={field.help} /></span>}>
          <Switch checked={typed[field.name] === true} aria-label={field.label} aria-describedby={field.help ? `${id}-${field.name}-help` : undefined} onCheckedChange={(on) => set(field.name, on)} />
        </ActionRow>
      ))}
      <SubmitRow problem={problem} busy={busy} busyHint={busyLabel} label={t("connectors.action.connect")} onCancel={onCancel} />
    </form>
  );
}
