import type { ComponentProps, ReactNode } from "react";
import { cn } from "@/lib/cn";

export function ChoiceLabel({ box, children, className, ...label }: Omit<ComponentProps<"label">, "style"> & { box: ReactNode }) {
  return (
    <label {...label} className={cn("flex min-w-0 items-start gap-2 text-label text-ink touch:py-[13px]", className)}>
      <span className="flex h-[1lh] shrink-0 items-center">{box}</span>
      {children}
    </label>
  );
}
