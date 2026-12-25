import type { ComponentProps } from "react";
import { ChevronDown } from "../icons";
import { cn } from "@/lib/cn";

const VARIANTS = {
  field: "rounded-[10px] border border-transparent bg-ink/[0.08] text-ink",
  quiet: "rounded-md bg-ink/[0.05] text-ink outline-none hover:bg-ink/[0.08] focus-visible:ring-[1.5px] focus-visible:ring-focus",
} as const;

const SIZES = {
  md: { select: "h-8 pl-[9px] pr-8 text-[13px]", chevron: "right-2" },
  sm: { select: "py-1.5 pl-2.5 pr-8 text-[13px]", chevron: "right-1.5" },
} as const;

export function Select({
  className,
  variant = "field",
  size = "md",
  ...props
}: Omit<ComponentProps<"select">, "size"> & { variant?: keyof typeof VARIANTS; size?: keyof typeof SIZES }) {
  return (
    <div className={cn("relative inline-flex min-w-0", className)}>
      {/* The platform draws the open list (white by default) while the options inherit the skin's ink, so they get the menu colour. */}
      <select
        data-field={variant === "field" && size !== "sm" ? "" : undefined}
        {...props}
        className={cn(
          "peer w-full min-w-0 cursor-pointer appearance-none truncate [color-scheme:var(--code-color-scheme)] [&_option]:bg-menu [&_option]:text-ink disabled:cursor-default disabled:opacity-50",
          VARIANTS[variant],
          SIZES[size].select,
        )}
      />
      <ChevronDown
        size={14}
        aria-hidden
        className={cn(
          "pointer-events-none absolute top-1/2 -translate-y-1/2 text-ink-secondary peer-disabled:opacity-50",
          SIZES[size].chevron,
        )}
      />
    </div>
  );
}
