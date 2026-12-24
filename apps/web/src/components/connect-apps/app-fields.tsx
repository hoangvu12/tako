import { useId, useRef, useState, type FormEvent, type ReactNode } from "react";

import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import type { AppField } from "../../../../../packages/shared/connected-apps";
import { Select } from "../Select";
import { Switch } from "../SettingsPrimitives";
import { ActionRow, FormField, SubmitRow } from "./detail-kit";

export type FieldValues = Record<string, string | boolean>;

interface FormWords { labels: Record<string, LocaleKey>; placeholders?: Record<string, LocaleKey>; start?: FieldValues; hint?: LocaleKey }

const MAIL_LABELS: FormWords["labels"] = {
  host: "connectApps.mail.server", port: "email.port", username: "connectApps.mail.user", email: "connectApps.mail.user", password: "connectApps.mail.password",
  tls: "connectApps.mail.tls", TLS: "connectApps.mail.requireTls", validateCertificates: "connectApps.mail.certificate",
};
/** The mail apps ask in the words Tako's own Email uses, and IMAP starts on the port and encryption nearly every host has. */
const MAIL_FORMS: Partial<Record<string, FormWords>> = {
  imap: { labels: MAIL_LABELS, placeholders: { password: "connectApps.mail.passwordHint" }, start: { port: "993", tls: true, validateCertificates: true }, hint: "connectApps.mail.checked" },
  smtp: { labels: MAIL_LABELS, placeholders: { password: "connectApps.mail.passwordHint" }, hint: "connectApps.mail.checked" },
};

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

/** The app's fields in the order they are drawn: a port sits beside its host, switches come last. */
function inOrder(fields: readonly AppField[]): AppField[] {
  const port = fields.some((field) => field.name === "host") ? fields.find((field) => field.name === "port") : undefined;
  const typed = fields.filter((field) => field.kind !== "yes-no" && field !== port).flatMap((field) => field.name === "host" && port ? [field, port] : [field]);
  return [...typed, ...fields.filter((field) => field.kind === "yes-no")];
}

export function AppFieldsForm({ app, fields: asked, top, busyLabel, busy, problem, onSubmit, onCancel }: {
  app: string;
  fields: readonly AppField[];
  top?: ReactNode;
  busyLabel: string;
  busy: boolean;
  problem?: string | null;
  onSubmit: (values: Record<string, unknown>) => void;
  onCancel?: () => void;
}) {
  const id = useId();
  const form = useRef<HTMLFormElement>(null);
  const words = MAIL_FORMS[app];
  const [typed, setTyped] = useState<FieldValues>(() => words?.start ?? {});
  const [checked, setChecked] = useState(false);
  const fields = inOrder(asked).map((field) => words?.labels[field.name] ? { ...field, label: t(words.labels[field.name]!), help: undefined } : field);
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
          const common = { name: field.name, "aria-required": field.required || undefined };
          const placeholder = words?.placeholders?.[field.name];
          const narrow = field.name === "port" && all[index - 1]?.name === "host";
          return (
            <FormField key={field.name} {...common} id={`${id}-${field.name}`} narrow={narrow} label={field.required || narrow ? field.label : t("connectApps.field.optional", { field: field.label })}
              help={field.help && <HelpText text={field.help} />} problem={problems[field.name]}
              type={field.kind === "secret" ? "password" : "text"} inputMode={field.kind === "number" ? "decimal" : undefined}
              placeholder={placeholder && t(placeholder)} value={text} onChange={(event) => set(field.name, event.target.value)}>
              {field.kind === "choice" ? (given) => (
                <Select {...common} {...given} value={text} onChange={(event) => set(field.name, event.target.value)}>
                  <option value="">{t("connectApps.field.choose")}</option>
                  {(field.choices ?? []).map((choice) => <option key={choice.value} value={choice.value}>{choice.label}</option>)}
                </Select>
              ) : field.kind === "long-text" ? (given) => (
                <textarea {...common} {...given} className="ca-input" rows={4} spellCheck={false} value={text} onChange={(event) => set(field.name, event.target.value)} />
              ) : undefined}
            </FormField>
          );
        })}
      </div>
      {fields.filter((field) => field.kind === "yes-no").map((field) => (
        <ActionRow key={field.name} name={field.label} hint={field.help && <span id={`${id}-${field.name}-help`}><HelpText text={field.help} /></span>}>
          <Switch checked={typed[field.name] === true} aria-label={field.label} aria-describedby={field.help ? `${id}-${field.name}-help` : undefined} onClick={() => set(field.name, typed[field.name] !== true)} />
        </ActionRow>
      ))}
      <SubmitRow hint={words?.hint && t(words.hint)} problem={problem} busy={busy} busyHint={busyLabel} label={t("connectors.action.connect")} onCancel={onCancel} />
    </form>
  );
}
