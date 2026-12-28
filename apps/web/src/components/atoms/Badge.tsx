import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

const TONES = {
  plain: "bg-fill text-ink-secondary",
  accent: "bg-accent/12 text-accent-text",
  success: "bg-success/12 text-success",
  warning: "bg-warning/12 text-warning",
  danger: "bg-danger-wash text-danger",
} as const;

export function Badge({ tone = "plain", children, className }: {
  tone?: keyof typeof TONES;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span className={cn("inline-flex h-5 max-w-full shrink-0 items-center rounded-square px-1.5 text-note font-medium forced-colors:border", TONES[tone], className)}>
      <span className="truncate">{children}</span>
    </span>
  );
}
