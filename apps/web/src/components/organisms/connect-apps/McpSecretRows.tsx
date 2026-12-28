import { useId, type ClipboardEvent } from "react";
import { Plus, X } from "@/icons";

import { t } from "@/lib/i18n";
import type { PastedGap } from "@/lib/mcp-paste";

import { IconButton } from "@/components/atoms/IconButton";
import { PasswordField } from "@/components/atoms/PasswordField";
import { TextField } from "@/components/atoms/TextField";
import { Button } from "@/components/atoms/Button";
import { secretRow, type SecretRow } from "./mcp-draft";

export function gapHint(gap: PastedGap): string {
  return t(gap.kind === "variable" ? "mcp.paste.variable" : "mcp.paste.placeholder", { name: gap.names.join(", ") });
}

export function McpSecretRows({ kind, rows, onChange, valuesOf, placeholder }: {
  kind: "header" | "env";
  rows: SecretRow[];
  onChange: (rows: SecretRow[]) => void;
  valuesOf?: "gaps" | "named";
  placeholder?: string;
}) {
  const place = useId();
  const update = (id: number, patch: Partial<SecretRow>) => onChange(rows.map((row) => row.id === id ? { ...row, ...patch } : row));
  const separator = kind === "header" ? ":" : "=";
  const pasteName = (row: SecretRow, event: ClipboardEvent<HTMLInputElement>) => {
    const text = event.clipboardData.getData("text");
    const at = text.indexOf(separator);
    if (at <= 0) return;
    event.preventDefault();
    update(row.id, { name: text.slice(0, at).trim(), value: text.slice(at + 1).trim() });
  };
  const valueField = (row: SecretRow) => (
    <PasswordField id={`${place}-${row.id}`} aria-label={row.name.trim() || t("mcp.row.value")} value={row.value} autoComplete="new-password" showLabel={t("automations.address.revealSecret")}
      placeholder={placeholder ?? (row.saved ? t("mcp.oauth.secretSaved") : t("mcp.row.value"))} onValueChange={(value) => update(row.id, { value })} />
  );
  return (
    <div className="space-y-2">
      {rows.filter((row) => valuesOf === "gaps" ? row.gap : valuesOf === "named" ? row.name.trim() : true).map((row) => (
        <div key={row.id}>
          {valuesOf ? (
            <>
              <label htmlFor={`${place}-${row.id}`} className="mb-1 block px-2.5 drawer:px-(--field-x,16px) text-small text-ink-secondary">{row.name}</label>
              {valueField(row)}
            </>
          ) : (
            <div className="flex items-center gap-2">
              <TextField aria-label={t(kind === "header" ? "mcp.row.headerName" : "mcp.row.envName")} value={row.name} spellCheck={false} autoComplete="off"
                placeholder={kind === "header" ? "Authorization" : "API_KEY"} onValueChange={(name) => update(row.id, { name })}
                onPaste={(event) => pasteName(row, event)} className="max-w-[42%]" />
              {valueField(row)}
              <IconButton size="row" label={t("mcp.row.remove", { name: row.name.trim() || t("mcp.row.value") })}
                onClick={() => onChange(rows.length > 1 ? rows.filter((other) => other.id !== row.id) : [secretRow()])}><X size={14} /></IconButton>
            </div>
          )}
          {row.gap && !row.value.trim() && <p className="m-0 mt-1 px-2.5 drawer:px-(--field-x,16px) text-small text-warning">{gapHint(row.gap)}</p>}
        </div>
      ))}
      {!valuesOf && (
        <Button look="quiet" size="row" icon={<Plus />} onClick={() => onChange([...rows, secretRow()])}>{t("mcp.row.add")}</Button>
      )}
    </div>
  );
}
