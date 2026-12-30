import type { ReactNode } from "react";
import { cn } from "@/lib/cn";

export function PictureMark({ className, children }: { className: string; children: ReactNode }) {
  return (
    <span aria-hidden="true" className={cn("pointer-events-none absolute flex items-center justify-center rounded-full bg-[color-mix(in_srgb,var(--color-ink)_12%,var(--color-app))] text-ink ring-3 ring-(--panel-phone-page,var(--m-sheet-page,var(--color-app)))", className)}>
      {children}
    </span>
  );
}
