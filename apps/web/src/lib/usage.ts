import type { TaskUsage } from "@/state/store";
import { t } from "./i18n";

type TokenUsage = Pick<TaskUsage, "input" | "output"> & Partial<TaskUsage>;

export function hasFiniteCost(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

export function formatTokens(n: number): string {
  if (!hasFiniteCost(n)) return "0";
  if (n < 1000) return String(n);
  if (n < 999_500) return `${trim(n / 1000)}k`;
  return `${trim(n / 1_000_000)}M`;
}
const trim = (x: number) => (x >= 100 ? Math.round(x).toString() : x.toFixed(1).replace(/\.0$/, ""));

export function formatTaskTokens(total: number): string | null {
  if (!Number.isFinite(total) || total < 1) return null;
  const n = Math.trunc(total);
  if (n < 1000) return n === 1 ? "1 token" : `${n} tokens`;
  const kTenths = Math.round(n / 100);
  if (kTenths < 10_000) return `${formatTenths(kTenths)}k`;
  return `${formatTenths(Math.round(n / 100_000))}M`;
}

const formatTenths = (value: number) => {
  const fraction = value % 10;
  return fraction === 0 ? `${value / 10}` : `${(value - fraction) / 10}.${fraction}`;
};

export function formatUsd(usd: number): string {
  if (!hasFiniteCost(usd)) return "";
  if (usd === 0) return "$0";
  if (usd < 0.001) return "<$0.001";
  if (usd < 0.01) return `$${usd.toFixed(3)}`;
  return `$${usd.toFixed(2)}`;
}

/** Clamped to `input`: some providers report cache reads outside their input figure. */
export function cachedInput(u: TokenUsage): number {
  return hasFiniteCost(u.cachedInput) ? Math.min(Math.max(0, u.cachedInput), u.input) : 0;
}

export function usageDetail(u: TokenUsage): string {
  const input = cachedKnown(u)
    ? `${t("chat.usage.uncachedInput", { tokens: formatTokens(uncachedInput(u)) })} · ${t("chat.usage.cachedInput", { tokens: formatTokens(cachedInput(u)) })}`
    : t("chat.usage.totalInput", { tokens: formatTokens(u.input) });
  return `${input} · ${t("chat.usage.output", { tokens: formatTokens(u.output) })}`;
}

export function uncachedInput(u: TokenUsage): number {
  return Math.max(0, u.input - cachedInput(u));
}

export function freshTokens(u: TaskUsage): number {
  return uncachedInput(u) + u.output;
}

export function headlineTokens(u: TaskUsage): number {
  return cachedKnown(u) ? freshTokens(u) : u.input + u.output;
}

export function cachedKnown(u: Pick<TaskUsage, "cachedInput">): boolean {
  return hasFiniteCost(u.cachedInput);
}

export type ContextTone = "quiet" | "warning" | "danger";

export function contextShare(context: TaskUsage["context"]): { tokens?: number; window?: number; fraction?: number; tone: ContextTone } {
  const tokens = context && hasFiniteCost(context.tokens) && context.tokens > 0 ? context.tokens : undefined;
  const window = context && hasFiniteCost(context.window) && context.window > 0 ? context.window : undefined;
  const fraction = tokens !== undefined && window !== undefined ? Math.min(1, tokens / window) : undefined;
  return { tokens, window, fraction, tone: fraction === undefined || fraction < 0.75 ? "quiet" : fraction < 0.9 ? "warning" : "danger" };
}

export function lastTurnDetail(u: TaskUsage): string | null {
  const last = u.lastTurn;
  if (!last || !hasFiniteCost(last.input)) return null;
  return t("chat.usage.lastTurnSplit", { detail: usageDetail(last) });
}

export function usageChip(u: TaskUsage): string {
  if (u.turns === 0 && u.input + u.output === 0) return "";
  if (hasFiniteCost(u.costUsd)) return formatUsd(u.costUsd);
  if (cachedKnown(u)) return t("chat.usage.uncachedShort", { tokens: formatTokens(uncachedInput(u)) });
  return t("chat.usage.inputShort", { tokens: formatTokens(u.input) });
}

export function costCaption(billing: "metered" | "subscription" | undefined): string {
  if (billing === "subscription") return t("chat.usage.captionSubscription");
  if (billing === "metered") return t("chat.usage.captionMetered");
  return t("chat.usage.captionEngine");
}
