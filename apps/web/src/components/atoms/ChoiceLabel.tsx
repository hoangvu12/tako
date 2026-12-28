import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

const SIZES = {
  window: "gap-2 text-label touch:py-[13px]",
  card: "gap-2.5 text-body not-has-disabled:cursor-pointer has-disabled:text-ink-secondary touch:py-3",
} as const;

export function ChoiceLabel({ box, size = "window", children, className, ...label }: Omit<ComponentProps<"label">, "style"> & { box: ReactNode; size?: keyof typeof SIZES }) {
  return (
    <label {...label} className={cn("flex min-w-0 items-start text-ink", SIZES[size], className)}>
      <span className="flex h-[1lh] shrink-0 items-center">{box}</span>
      {children}
    </label>
  );
}
