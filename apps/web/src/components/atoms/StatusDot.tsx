import { cn } from "@/lib/cn";

const TONES = {
  off: "bg-ink-tertiary",
  accent: "bg-accent-border",
  success: "bg-success",
  warning: "bg-warning",
  danger: "bg-danger",
} as const;

export function StatusDot({ tone, size = "small", label, className }: {
  tone: keyof typeof TONES;
  size?: "small" | "large";
  label?: string;
  className?: string;
}) {
  return (
    <span
      role={label ? "img" : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      className={cn("inline-block shrink-0 rounded-full forced-colors:border", size === "small" ? "size-1.5" : "size-2", TONES[tone], className)}
    />
  );
}
