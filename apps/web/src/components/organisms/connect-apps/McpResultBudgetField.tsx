import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { TextField } from "@/components/atoms/TextField";
import { FIELD_LABEL } from "@/components/atoms/field-look";
import type { LocaleKey } from "@/locales";

export interface McpMessage {
  key: LocaleKey;
  params?: Record<string, string | number>;
}

export interface McpResultBudgetListing {
  resultBudget?: number;
}

export interface McpResultBudgetDraft {
  resultBudget: string;
}

export const MAX_MCP_RESULT_BUDGET = 2_000_000;

export function parseMcpResultBudget(value: string): { ok: true; value: number | undefined } | { ok: false; error: McpMessage } {
  const trimmed = value.trim();
  const grouped = /^\d{1,3}([\s,._  '])\d{3}(?:\1\d{3})*$/.test(trimmed);
  const digits = grouped ? trimmed.replace(/\D/g, "") : trimmed;
  if (!digits) return { ok: true, value: undefined };
  if (!/^\d+$/.test(digits) || Number(digits) > MAX_MCP_RESULT_BUDGET) return { ok: false, error: { key: "mcp.err.resultBudget" } };
  return { ok: true, value: Number(digits) };
}

export function resultBudgetDraft(server: McpResultBudgetListing): string {
  return server.resultBudget === undefined ? "" : String(server.resultBudget);
}

export function withResultBudget<E extends { ok: false; error: McpMessage }>(
  value: string,
  build: () => { ok: true; body: Record<string, unknown> } | E,
): { ok: true; body: Record<string, unknown> } | E | { ok: false; error: McpMessage } {
  const budget = parseMcpResultBudget(value);
  if (!budget.ok) return budget;
  const built = build();
  if (!built.ok || budget.value === undefined) return built;
  return { ok: true, body: { ...built.body, resultBudget: budget.value } };
}

export function McpResultBudgetField({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return (
    <label className="block">
      <span className={cn(FIELD_LABEL, "block")}>{t("mcp.field.resultBudget")}</span>
      <TextField value={value} onValueChange={onChange} inputMode="numeric" placeholder="8000" className="mt-1" />
      <span className="mt-1 block px-2.5 drawer:px-(--field-x,16px) text-small text-ink-secondary">{t("mcp.resultBudgetHint")}</span>
    </label>
  );
}
